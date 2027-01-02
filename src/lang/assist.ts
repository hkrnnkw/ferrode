// エディタの手助けの入口。下調べ(analyze)、言葉の説明(describe)、入力の候補(complete)

export { type Analysis, analyze, listContents, look } from './analyze.ts';
export { complete } from './complete.ts';
export { describe, findOrigin } from './describe.ts';
