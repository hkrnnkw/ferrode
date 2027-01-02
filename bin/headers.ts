// ページに付ける HTTP の見出し。手元のサーバーと、公開用の一式(dist/_headers)で同じものを使う

import { createHash } from 'node:crypto';

/**
 * 読み込めるものを、ページ自身のファイルに限る。よそのスクリプトが紛れ込んでも動かず、ほかのサイトの枠の中にも開けない。
 * page は index.html の文字。中に直に書いたスクリプトは、その中身のものだけを許す
 */
export function buildHeaders(page: string): Record<string, string> {
  const inline = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
  );
  const policy = {
    'default-src': ["'none'"],
    'script-src': ["'self'", ...inline],
    'style-src': ["'self'"],
    'font-src': ["'self'"],
    'img-src': ["'self'"],
    // AI の提供元は、使う人が決める。app/service.ts と同じく、https か、この端末の中だけ
    'connect-src': ["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*'],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
  };
  return {
    'content-security-policy': Object.entries(policy)
      .map(([k, v]) => [k, ...v].join(' '))
      .join('; '),
    'x-content-type-options': 'nosniff',
  };
}
