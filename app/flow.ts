// 「書く・反映する・鳴らす」の流れ。いまの Program を持ち、書いた文字を曲にして、演奏を切り替える。
// 画面のどこに何を映すかは知らない。変わったことを Hooks で伝える。

import type { Fraction } from '../src/core/fraction.ts';
import { analyze } from '../src/lang/assist.ts';
import { Program } from '../src/lang/program.ts';
import type { Loop } from '../src/runtime/transport.ts';
import { splice } from './ask.ts';
import { getMessage } from './claude.ts';
import type { Diagnosis } from './diagnosis.ts';
import { type Editor, listChanges } from './editor.ts';
import type { Change } from './files.ts';
import type { Glow } from './glow.ts';
import type { Player } from './player.ts';
import type { Work } from './work.ts';

/** 切り替える時。次の小節からか、すぐに */
export type When = 'bar' | 'now';

interface Parts {
  editor: Pick<Editor, 'read' | 'undo' | 'mark'>;
  work: Pick<Work, 'study' | 'take' | 'waiting' | 'applied' | 'appliedFiles'>;
  player: Pick<Player, 'playing' | 'programs' | 'open' | 'start' | 'stop' | 'swap'>;
  glow: Glow;
  diagnosis: Pick<Diagnosis, 'cancel' | 'report'>;
}
interface Hooks {
  /** 譜面に曲を映す */
  showProgram: (program: Program) => void;
  /** 曲の側が変わったので、試聴を終える。手で書いた下書きを続けて鳴らすなら、それを入れた文字を返す */
  rebase: () => string | null;
  /** 反映待ちの印を付け直す。redraw なら、ファイルの一覧も必ず書き直す */
  showDue: (redraw?: boolean) => void;
  /** main の文字を、画面の操作で書き換える */
  rewrite: (...change: Change) => void;
  /** 演奏が始まった・止まった */
  onPlayingChange: (on: boolean) => void;
  getLoop: () => Loop | null;
  /** stay なら、次の知らせまで残す */
  say: (text: string, stay?: boolean) => void;
}

export class Flow {
  private readonly parts: Parts;
  private readonly hooks: Hooks;
  /** いまの Program。止まっていても、譜面はこれを映す。最初の反映までは空 */
  program = new Program();
  /** 音声の準備を待っている再生。待っていなければ null */
  private opening: symbol | null = null;
  constructor(parts: Parts, hooks: Hooks) {
    this.parts = parts;
    this.hooks = hooks;
  }

  /* ---------- 反映 ---------- */

  /** いま書いてある文字を反映する */
  evaluate(when: When = 'bar', quiet = false): void {
    const { work, glow, diagnosis } = this.parts;
    const made = work.study();
    diagnosis.cancel();
    work.take(made);
    this.hooks.showDue(true);
    this.program = made.program;
    glow.watch(this.program);
    this.carry(this.hooks.rebase());
    this.hooks.showProgram(this.program);
    const at = this.swap(when);
    diagnosis.report(made.errors, made.warnings, quiet ? '' : this.formatTiming(when, at));
  }
  /** 試聴を続けるなら、text をいまの Program にする */
  private carry(text: string | null): void {
    if (text === null) return;
    const { editor, work, glow } = this.parts;
    this.program = analyze(text, this.program, work.appliedFiles).program;
    glow.watch(this.program, listChanges(text, editor.read('main')));
  }
  /** いつ鳴るかの知らせ。at は切り替わる小節で、止まっていれば null */
  private formatTiming(when: When, at: Fraction | null): string {
    if (at === null) return '';
    return when === 'now' ? 'Applied' : `Applies from bar ${at.valueOf() + 1}`;
  }
  /** 演奏を、いまの Program へ切り替える。戻り値は切り替わる小節 */
  private swap(when: When): Fraction | null {
    const { player, glow } = this.parts;
    const at = player.swap(this.program, when);
    glow.keep([this.program, ...player.programs]);
    return at;
  }

  /** エディタの文字とは別の text を、すぐに鳴らす。光らせる場所は、エディタの文字との違いから割り出す */
  perform(text: string): void {
    const { editor, work, glow } = this.parts;
    this.program = analyze(text, this.program, work.appliedFiles).program;
    glow.watch(this.program, listChanges(text, editor.read('main')));
    this.hooks.showProgram(this.program);
    this.swap('now');
  }

  /**
   * 画面の操作による書き換え。op(文字) は [from, to, 文字] か、当てはまらなければ null。
   * まだ反映していない書きかけがあれば、それはそのまま待たせて、この操作の分だけを鳴らす
   */
  amend(op: (src: string) => Change | null | undefined): void {
    const { editor, work } = this.parts;
    const { waiting } = work;
    const e = op(editor.read('main'));
    const a = waiting ? op(work.applied) : null;
    if (!e) return;
    this.hooks.rewrite(...e);
    if (!waiting) {
      this.evaluate('now');
      return;
    }
    if (a) work.applied = splice(work.applied, a);
    this.program = analyze(work.applied, this.program, work.appliedFiles).program;
    this.perform(this.hooks.rebase() ?? work.applied);
    this.hooks.showDue();
    this.hooks.say('Applied. Your other edits still wait for Apply');
  }
  /** 入力欄の外で Ctrl+Z を押したときも、画面の操作による書き換えを一つ戻して鳴らす */
  undo(): void {
    if (this.parts.editor.undo('main')) this.evaluate('now');
  }

  /* ---------- 演奏 ---------- */

  /** 鳴っていれば止める。text を渡すと、エディタの文字の代わりにそれを鳴らす(試聴) */
  async play(text: string | null = null): Promise<void> {
    const { editor, work, player, glow, diagnosis } = this.parts;
    if (player.playing) {
      this.stop();
      return;
    }
    // 鳴らすのは、押したときの文字。準備を待つ間に打った文字は、ふだんどおり Apply を待つ
    const made = text === null ? work.study() : analyze(text, this.program, work.appliedFiles);
    this.program = made.program;
    glow.watch(this.program, text === null ? [] : listChanges(text, editor.read('main')));
    if (text === null) {
      work.take(made);
      this.hooks.showDue();
      this.carry(this.hooks.rebase());
      diagnosis.report(made.errors, made.warnings, '');
    }
    glow.keep([this.program]);
    this.hooks.showProgram(this.program);
    // 準備は終わらないこともあるので、もう一度押されたら頼み直す。始めるのは、先に終わった一つだけ
    const mine = (this.opening ??= Symbol());
    try {
      await player.open();
    } catch (e) {
      if (this.opening !== mine) return;
      this.opening = null;
      this.hooks.say(`Could not start audio: ${getMessage(e)}`, true);
      return;
    }
    if (this.opening !== mine) return;
    this.opening = null;
    player.start(this.program, this.hooks.getLoop()); // 待つ間に反映していれば、program はもう新しいもの
    this.hooks.onPlayingChange(true);
  }
  private stop(): void {
    this.parts.player.stop();
    this.handleStop();
  }
  /** 音声エンジンが止まって、演奏も止まった */
  handleDeath(): void {
    this.handleStop();
    this.hooks.say('The sound stopped because of an internal error. Press Play to start again', true);
  }
  private handleStop(): void {
    this.hooks.onPlayingChange(false);
    this.parts.editor.mark('active', []);
  }
}
