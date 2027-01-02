/** 音が多すぎるか、動く値が細かすぎて、小節を休みにしたときの知らせ */
export const formatFullNotice = (track: string): string =>
  `${track} has bars with too many notes or values to play, so it is silent there`;
/** エンジンが発散した音や fx を止めたときの知らせ */
export const formatBrokenNotice = (track: string, fx?: string): string =>
  fx
    ? `fx "${fx}" on ${track} blew up and was removed. Multiply self by something smaller than 1`
    : `The sound of ${track} blew up and was stopped. Multiply self by something smaller than 1`;
