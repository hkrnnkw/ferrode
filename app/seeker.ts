// 正規表現で探す Worker。書き方によっては総当たりが終わらないので、画面を巻き込まないように分け、外から打ち切れるようにする。

import { type Query, seek } from './seek.ts';

addEventListener('message', (e: MessageEvent<{ src: string; query: Query }>) =>
  postMessage(seek(e.data.src, e.data.query)),
);
postMessage('ready');
