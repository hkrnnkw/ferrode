// 試聴。AI の案や円の位置で変わる音を、曲の文字は変えずに鳴らす。

import type { Program } from '../src/lang/program.ts';
import { type Where, placeTake, splice } from './ask.ts';

const GAP = 40; // 引いている間は、少し間を置いて最後の形だけを鳴らす(ミリ秒)

interface Hooks {
  /** 反映した文字 */
  getApplied: () => string;
  /** いまの Program */
  getProgram: () => Program;
  /** その文字を鳴らす */
  perform: (text: string) => void;
}

export class Audition {
  private readonly hooks: Hooks;
  private timer = 0;
  /** まだ鳴らしていない、いちばん新しい頼み */
  private latest: { code: string | null; name: string | null; where: Where } | null = null;
  /** 試聴を始める前の Program */
  base: Program | null = null;
  /** 試聴で鳴らしている文字 */
  text: string | null = null;
  constructor(hooks: Hooks) {
    this.hooks = hooks;
  }

  /** トラック name を code に替えて鳴らす。code が null なら元に戻す */
  hear(code: string | null, name: string | null = null, where: Where = {}): void {
    this.latest = { code, name, where };
    if (!this.timer) this.step();
  }
  private step(): void {
    const { getApplied, getProgram, perform } = this.hooks;
    this.timer = 0;
    if (!this.latest) return;
    const { code, name, where } = this.latest;
    this.latest = null;
    this.text = null;
    if (code !== null && name !== null) {
      this.base ??= getProgram();
      this.text = splice(getApplied(), placeTake(getApplied(), { name, code }, where));
      perform(this.text);
    } else if (this.base) {
      this.base = null;
      perform(getApplied());
    }
    this.timer = window.setTimeout(() => this.step(), GAP);
  }

  /** 曲の側が program に変わっても、試聴を続ける。鳴らすのは呼んだ側なので、その文字を返す */
  carry(program: Program, { name, code, where }: { name: string; code: string; where: Where }): string {
    const src = this.hooks.getApplied();
    this.latest = null;
    this.base = program;
    return (this.text = splice(src, placeTake(src, { name, code }, where)));
  }
  /** 曲の側が変わったので、試聴を終える */
  end(): void {
    this.base = this.text = null;
  }
  /** 案を採用した。まだ鳴らしていない分も捨てる */
  drop(): void {
    this.latest = null;
    this.end();
  }
}
