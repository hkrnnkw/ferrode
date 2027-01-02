// 構文木の形。parser.ts が作り、build.ts・stages.ts・resolve.ts などが読む。

import type { Operator } from '../dsp/protocol.ts';

/** ソースの中の範囲 */
export interface At {
  from: number;
  to: number;
}
/** 休符や、その繰り返しには位置がない */
type Somewhere = Partial<At>;

/* ---------- パターン ---------- */

/** 並びの中の 1 つと、その重み */
export interface Item {
  node: Node;
  w: number;
}
export type Seq = { k: 'seq'; items: Item[] } & At;
export type Stack = { k: 'stack'; items: Seq[] } & At;
export type Word = { k: 'word'; v: string } & At;
/** word は、書いてあった名前 */
export type Signal = { k: 'signal'; v: string; word: string; args: number[] } & At;
export type Node =
  | ({ k: 'rest' } & Somewhere)
  | ({ k: 'hit' | 'num' | 'note'; v: number } & At)
  | Word
  | Signal
  | Seq
  | Stack
  | ({ k: 'group' | 'alt' | 'pick'; body: Seq | Stack } & At)
  | ({ k: 'fast' | 'slow'; node: Node; arg: Node } & Somewhere)
  | ({ k: 'prob'; node: Node; x: number } & Somewhere)
  | ({ k: 'euclid'; node: Node; args: Node[] } & Somewhere);
/** a..b。並びの中で、数に展開される */
export type Range = { k: 'range'; list: number[] } & At;

/* ---------- 変換の連なり ---------- */

export type Chain = { k: 'chain'; stages: Stage[] } & Somewhere;
export type OtherPart = { k: 'part'; head: Seq | Stack; stages: Stage[] } & Somewhere;
export type Arg = Node | Chain | OtherPart;

/** 名前=値 */
export interface Named extends At {
  name: string;
  node: Node;
  /** 値の始まり */
  at: number;
}
/** 「| 名前 引数」。args の形は、parser.ts の STAGES にある読み方で決まる */
export interface Stage extends At {
  /** 変換とパラメータは、names.ts にある、構文木の中での名前 */
  name: string;
  /** 書いてあった名前 */
  word: string;
  nameTo: number;
  args: Arg[];
  named: Named[];
}

/* ---------- 音色の式 ---------- */

export type RawCall = { op: 'call'; v: string; args: RawExpr[] } & At;
export type RawBind = { name: string; expr: RawExpr } & At;
/** 名前をまだ解決していない式 */
export type RawExpr =
  | { op: 'num'; v: number }
  | ({ op: 'name'; v: string } & At)
  | RawCall
  | { op: 'let'; binds: RawBind[]; body: RawExpr }
  | { op: Operator; args: RawExpr[] };

export interface Param extends At {
  name: string;
  /** synth と fx では必ずある */
  value: number | undefined;
}

/* ---------- 文 ---------- */

/** 定義の種類 */
export type Kind = 'synth' | 'fn' | 'fx';

interface Titled extends At {
  name: string;
  nameFrom: number;
}
export interface TrackSt extends Titled {
  type: 'track';
  mute: boolean;
  solo: boolean;
  head: Seq | Stack;
  headTo: number;
  stages: Stage[];
}
export interface DefSt extends Titled {
  type: Kind;
  nameTo: number;
  params: Param[];
  body: RawExpr;
}
/** 取り込んだ名前 1 つ。from と to は import の行の中の位置 */
export interface Given extends At {
  kind: Kind;
  name: string;
  path: string;
}
export interface Spot extends At {
  v: string;
}
export interface ImportSt extends At {
  type: 'import';
  /** null なら、中の定義すべて */
  names: Spot[] | null;
  path: string;
  pathFrom: number;
  pathTo: number;
  /** 取り込んだ名前と、読んだファイル。define が返す文にだけある */
  readonly gives?: readonly Given[];
  readonly paths?: readonly string[];
}
export interface SceneSt extends Titled {
  type: 'scene';
  nameTo: number;
  items: (Spot & { neg: boolean })[];
}
export interface SongSt extends At {
  type: 'song';
  body: Seq;
}
/** 設定の値。den は 7/8 の 8 */
export interface Setting extends At {
  v: number | string;
  den?: number;
}
export interface SetSt extends At {
  type: 'set';
  key: string;
  args: Setting[];
}
export type Statement = TrackSt | DefSt | ImportSt | SceneSt | SongSt | SetSt;
/** 種類が type の文 */
export type StatementOf<T extends Statement['type']> = T extends Kind
  ? DefSt & { type: T }
  : Extract<Statement, { type: T }>;
export const filterByType = <T extends Statement['type']>(list: Statement[], type: T): StatementOf<T>[] =>
  list.filter((s): s is StatementOf<T> => s.type === type);
