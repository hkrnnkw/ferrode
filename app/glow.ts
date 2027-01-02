// 鳴っている音の、コードの中での場所を光らせる。曲を反映した後に文字が変わっても、今の文字に合わせて追う。

import type { Program } from '../src/lang/program.ts';
import type { Shown } from '../src/runtime/transport.ts';
import { type Edit, type Editor, type Span, follow } from './editor.ts';

export class Glow {
  private readonly editor: Pick<Editor, 'path' | 'mark'>;
  /** Program ごとの、反映後に入力された変更 */
  private readonly edits = new Map<Program, Edit[]>();
  private lit = ''; // いま光らせている範囲
  constructor(editor: Pick<Editor, 'path' | 'mark'>) {
    this.editor = editor;
  }

  /** program の文字を追い始める。edits は、その文字から今の文字までの違い */
  watch(program: Program, edits: Edit[] = []): void {
    this.edits.set(program, edits);
  }
  /** main に入力された変更 */
  recordEdits(edits: Edit[]): void {
    for (const list of this.edits.values()) list.push(...edits);
  }
  /** もう鳴らない Program の分を捨てる */
  keep(live: Program[]): void {
    for (const p of this.edits.keys()) if (!live.includes(p)) this.edits.delete(p);
  }

  show(notes: Shown[]): void {
    const ranges = notes.flatMap(n =>
      n.loc.map(l => follow(l, this.edits.get(n.program) ?? [])).filter((r): r is Span => !!r),
    );
    const key = ranges.join(';');
    if (this.editor.path !== 'main' || key === this.lit) return;
    this.lit = key;
    this.editor.mark('active', ranges);
  }
  /** 付けた印が、よそで消えた。次は同じ場所でも付け直す */
  forget(): void {
    this.lit = '';
  }
}
