// 開発者かどうかを、Cloudflare Access のログインの印(JWT)で確かめる。
//
// 印は、ログインした人のブラウザが Cookie で送る。だれでも開けるページでは Access が中身を確かめないので、ここで署名まで見る

/** 確かめるのに要る設定。どちらも秘密ではない */
export interface Gate {
  /** Access のチームのアドレス。https://<チーム>.cloudflareaccess.com */
  ACCESS_TEAM?: string;
  /** Access のアプリケーションの Audience(AUD)タグ */
  ACCESS_AUD?: string;
}

interface Claims {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
}
type Key = JsonWebKey & { kid?: string };

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const decodeBytes = (s: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const decodeJson = (s: string): unknown => JSON.parse(new TextDecoder().decode(decodeBytes(s)));

/** Access を通った頼みには見出しにも付く。通らない所では Cookie だけ */
const getPass = (r: Request): string | undefined =>
  r.headers.get('cf-access-jwt-assertion') ??
  /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(r.headers.get('cookie') ?? '')?.[1];

async function isGenuine(pass: string, team: string, aud: string): Promise<boolean> {
  const [head, body, sign, ...rest] = pass.split('.');
  if (!sign || rest.length) return false;
  const { alg, kid } = decodeJson(head) as { alg?: unknown; kid?: unknown };
  const { iss, aud: to, exp, nbf } = decodeJson(body) as Claims;
  const now = Date.now() / 1000;
  // 鍵を取りに行く前に、中身だけで分かるものを断る
  if (alg !== 'RS256' || typeof kid !== 'string' || iss !== team) return false;
  if (!(Array.isArray(to) ? to : [to]).includes(aud)) return false;
  if (typeof exp !== 'number' || exp <= now || (typeof nbf === 'number' && nbf > now)) return false;
  // 鍵は時々替わるので、そのつど取りに行く
  const r = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`Access certs: ${r.status}`);
  const { keys } = (await r.json()) as { keys: Key[] };
  const jwk = keys.find(k => k.kid === kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey('jwk', jwk, RSA, false, ['verify']);
  return crypto.subtle.verify(RSA.name, key, decodeBytes(sign), new TextEncoder().encode(`${head}.${body}`));
}

/** ログインした開発者か。設定がないか、確かめられなければ、ふつうの人として扱う */
export async function isKnown(r: Request, { ACCESS_TEAM, ACCESS_AUD }: Gate): Promise<boolean> {
  const pass = getPass(r);
  if (!pass || !ACCESS_TEAM || !ACCESS_AUD) return false;
  try {
    return await isGenuine(pass, ACCESS_TEAM.replace(/\/+$/, ''), ACCESS_AUD);
  } catch (e) {
    console.error(e);
    return false;
  }
}
