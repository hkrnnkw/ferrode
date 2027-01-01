// 音声エンジンとの受け渡し。エンジンが外から受け取るものは、ここにある型のデータだけ。
// 関数を含まないので、そのまま AudioWorklet へ送れる。

import type { PartName } from './parts.ts';

/** + - * / < > */
export type Operator = 'add' | 'sub' | 'mul' | 'div' | 'lt' | 'gt';

/** 名前がすべて解決された式 */
export type Expr =
  | { op: 'num'; v: number }
  | { op: 'var'; v: string }
  | { op: 'let'; binds: { name: string; expr: Expr }[]; body: Expr }
  | UserCall
  | { op: PartName | Operator; args: Expr[] };

/** synth・fn・fx の本体。feeds は self を使うかどうか */
export interface Body {
  feeds: boolean;
  body: Expr;
}
/** 自分で書いた関数の呼び出し。中身も持つ */
export interface UserCall extends Body {
  op: 'user';
  name: string;
  params: string[];
  args: Expr[];
}

/** 音色か fx の定義。id は中身から決まる */
export interface Def {
  name: string;
  id: string;
  params: { name: string; value: number }[];
  body: Body;
  broken?: undefined;
}

/** 音の長さにわたる値。途中で動くなら、等間隔の値の列 */
export type Curve = number | number[];

/** 音を 1 つ鳴らす */
export interface NoteMsg {
  /** 何フレーム目か */
  at: number;
  cfg?: undefined;
  auto?: undefined;
  /** 秒 */
  dur: number;
  track: string;
  /** 音色の id */
  synth: string;
  freq: number;
  vel: number;
  p: Record<string, Curve | undefined>;
}
/** 途中で動く値。slot は fx の名前、'level'、または 'send:送り先'。name は引数の名前で、混ぜる量なら null */
export interface Auto {
  slot: string;
  name: string | null;
  v: number;
}
export interface AutoMsg {
  at: number;
  cfg?: undefined;
  auto: Auto;
  track: string;
}
/** 設定の差し替え */
export interface ConfigMsg {
  at: number;
  cfg: Config;
  auto?: undefined;
}
export type EngineEvent = NoteMsg | AutoMsg | ConfigMsg;

export interface Message {
  defs?: Def[];
  events?: EngineEvent[];
  stop?: boolean;
}

export interface FxSpec {
  /** 書き換えても同じ fx だと分かるための名前 */
  key: string;
  def: Def;
  mix: number;
  params: Record<string, number>;
}
export interface ChannelSpec {
  name: string;
  to: string | null;
  hush: boolean;
  level: number;
  sends: { to: string; amount: number }[];
  fx: FxSpec[];
}
/** by のトラックが鳴るたびに、depth だけ沈め、time 秒で戻す */
export interface DuckSpec {
  by: string;
  depth: number;
  time: number;
}
export interface Config {
  echoTime: number;
  echoFeedback: number;
  room: number;
  master: number;
  ducks: Record<string, DuckSpec>;
  channels: ChannelSpec[];
  /** 1 小節と 1 拍の秒数 */
  bar: number;
  beat: number;
  /** 曲の中の小節の位置 */
  pos: number;
}

/** 発散した音を止めたときの知らせ。fx はその名前で、音色なら undefined */
export type OnBroken = (track: string, fx?: string) => void;
