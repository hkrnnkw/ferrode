// 試聴。Claude の案や円の位置で変わる音を、曲の文字は変えずに鳴らす。

import { placeTake, splice } from './ask.ts';

const GAP = 40; // 引いている間は、少し間を置いて最後の形だけを鳴らす(ミリ秒)

export class Audition {
  /** applied() は反映した文字、program() はいまの Program、perform(文字) はその文字を鳴らす */
  constructor({ applied, program, perform }) {
    Object.assign(this, { applied, program, perform, timer: 0, latest: null });
    this.base = null; // 試聴を始める前の Program
    this.text = null; // 試聴で鳴らしている文字
  }

  /** トラック name を code に替えて鳴らす。code が null なら元に戻す */
  hear(code, name, where) {
    this.latest = { code, name, where };
    if (!this.timer) this.step();
  }
  step() {
    this.timer = 0;
    if (!this.latest) return;
    const { code, name, where } = this.latest;
    this.latest = null;
    this.text = null;
    if (code !== null) {
      this.base ??= this.program();
      this.text = splice(this.applied(), placeTake(this.applied(), { name, code }, where));
      this.perform(this.text);
    } else if (this.base) {
      this.base = null;
      this.perform(this.applied());
    }
    this.timer = setTimeout(() => this.step(), GAP);
  }

  /** 曲の側が変わったので、試聴を終える */
  end() {
    this.base = this.text = null;
  }
  /** 案を採用した。まだ鳴らしていない分も捨てる */
  drop() {
    this.latest = null;
    this.end();
  }
}
