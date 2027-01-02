// メニューの AI の欄。利用者の API キーとモデルを預かり、本当に使えると確かめてから、AI の機能を出す。
//
// キーは、頼まれたときだけブラウザに保存する。頼まれなければ、このページの中で覚えるだけで、どこにも書かない。
// sessionStorage は使わない。タブを閉じた後も、中身がディスクに残る

import { $, el } from './dom.ts';
import { ICONS } from './icons.ts';
import { type Choice, type Listed, choices } from './models.ts';
import { Nest } from './nest.ts';
import { type Link, SERVICES, faultOf, models, ownerOf, probe, strayOf } from './service.ts';
import { recall, remember, forget } from './storage.ts';
import { tr } from './say.ts';

const KEY = 'ferrode.ai';
const SLOW = 60_000; // これだけ待っても答え始めなければ、あきらめる
/** 保存する形。on は、使えると確かめたもの。キーを保存しないときは、key を空にし、on も外しておく */
interface Kept extends Link {
  on: boolean;
}

function load(): Kept | null {
  try {
    const v = JSON.parse(recall(KEY) ?? 'null') as Partial<Kept> | null;
    const { service, base, key, model, on } = v ?? {};
    if (typeof service !== 'string' || !Object.hasOwn(SERVICES, service)) return null;
    if (typeof base !== 'string' || typeof key !== 'string' || typeof model !== 'string') return null;
    return { service, base, key, model, on: on === true };
  } catch {
    return null;
  }
}

export class Connect {
  /** 使えるつなぎ先が変わった。null は、使えない */
  private readonly changed: (link: Link | null) => void;
  private link: Kept | null = load();
  /** いま欄で選んでいる相手。変わったときに、前のものと比べる */
  private place = '';
  /** 最後に始めた問い合わせ。次を始めたら、前のものは捨てる */
  private listing = new AbortController();
  private trying: AbortController | null = null;

  private readonly head = el('button', '', el('b', '', 'AI'));
  private readonly state = el('span');
  private readonly service = el('button', 'choice');
  private readonly base = el('input');
  private readonly key = el('input');
  /** キーを保存するか */
  private readonly stay = el('input');
  private readonly model = el('input');
  private readonly services = new Nest(Object.assign(this.service, { id: 'service' }), 'Service', () => {
    this.move();
    this.touched();
  });
  private readonly nest = new Nest(Object.assign(this.model, { id: 'model' }), 'List of models', () => this.touched());
  private readonly go = el('button', 'go-ai', 'Connect');
  private readonly off = el('button', 'off', 'Disconnect');
  private readonly told = el('output');
  private readonly where = el('label', '', 'Address', this.base);
  private readonly form = el(
    'form',
    '',
    el('label', '', 'Service', this.service),
    this.services.root,
    this.where,
    el('label', '', 'API key', this.key),
    el('label', 'stay', this.stay, 'Remember key'),
    el('label', '', 'Model', this.model, this.nest.arrow),
    this.nest.root,
    el('div', 'do', this.go, this.off),
    this.told,
  );

  constructor(box: HTMLElement, changed: (link: Link | null) => void) {
    this.changed = changed;
    this.head.insertAdjacentHTML('afterbegin', ICONS.spark);
    this.head.append(this.state);
    this.head.type = this.off.type = 'button';
    this.head.onclick = () => this.unfold(!!this.form.hidden);
    Object.assign(this.service, { type: 'button', ariaLabel: 'Service' });
    this.services.offer(Object.entries(SERVICES).map(([id, { name }]) => ({ id, label: name, kids: [] })));
    Object.assign(this.key, { type: 'password', autocomplete: 'off' });
    this.stay.type = 'checkbox';
    this.stay.title = 'Save the key in this browser, so that you need not enter it next time';
    Object.assign(this.model, { ariaLabel: 'Model', required: true }); // 見出しの中に矢印も入るので、名前を分けておく
    Object.assign(this.base, { autocomplete: 'off', placeholder: 'https://…/v1' });
    this.base.title = 'A server that speaks the same way as OpenAI';
    for (const i of [this.base, this.key, this.model]) i.spellcheck = false;
    this.base.onchange = () => this.move();
    this.key.onchange = () => void this.list();
    this.form.oninput = e => e.target !== this.stay && this.touched();
    this.stay.onchange = () => this.settle();
    addEventListener('storage', e => (e.key === KEY || e.key === null) && this.follow());
    this.form.onsubmit = e => {
      e.preventDefault();
      void this.connect();
    };
    this.go.onclick = e => {
      // 押す欄は、ブラウザが空かどうかを確かめてくれない
      if (this.service.value) return;
      e.preventDefault();
      this.service.focus();
      this.tell('Choose a service', 'bad');
    };
    this.off.onclick = () => this.forget();
    this.fill();
    this.unfold(false);
    box.append(this.head, this.form);
    this.publish();
  }

  /** メニューを開き、設定する所まで案内する */
  open(): void {
    if (!$('menu').matches(':popover-open')) $('menu').showPopover();
    this.unfold(true);
    (this.link ? this.key : this.service).focus();
  }
  /** 使っている途中で、キーが通らなくなった。書いたものは残す */
  lost(): void {
    if (!this.link) return;
    const off = { ...this.link, on: false };
    // ほかのタブで消したキーを、書き戻さない
    if (load()?.key === off.key) this.keep(off);
    else this.take(off);
  }

  private get written(): Link {
    const [service, base, key, model] = [this.service, this.base, this.key, this.model].map(i => i.value.trim());
    return { service, base: service === 'other' ? base : '', key, model };
  }
  private fill(): void {
    const { service = '', base = '', key = '', model = '' } = this.link ?? {};
    Object.assign(this.service, { value: service });
    Object.assign(this.base, { value: base });
    Object.assign(this.key, { value: key });
    this.stay.checked = !!load()?.key;
    Object.assign(this.model, { value: model });
    this.arrange();
    this.place = this.at;
    this.hint();
  }
  private get at(): string {
    const { service, base } = this.written;
    return service === 'other' ? (URL.parse(base)?.origin ?? '') : service;
  }
  /** 提供元やアドレスを変えた。前の相手のキーを、ほかへ送ってしまわないように消す。今度の相手のキーなら残す */
  private move(): void {
    const { place } = this;
    this.place = this.at;
    this.arrange();
    if (place && place !== this.at) {
      this.model.value = '';
      if (ownerOf(this.key.value.trim()) !== this.service.value) this.key.value = '';
    }
    void this.list();
  }
  private arrange(): void {
    this.service.textContent = SERVICES[this.service.value]?.name ?? 'Choose';
    this.where.hidden = this.service.value !== 'other';
    this.base.required = !this.where.hidden;
    this.key.required = this.where.hidden; // 手元のサーバーには、キーの要らないものが多い
  }
  private unfold(on: boolean): void {
    this.form.hidden = !on;
    this.head.setAttribute('aria-expanded', String(on));
    if (on && this.nest.empty) void this.list();
  }
  private tell(text: string, kind = ''): void {
    this.told.className = kind;
    this.told.dataset.say = text;
    this.told.textContent = tr(text);
  }
  /** いつもの説明。キーが選んだ提供元と食い違っている間は、そのことを知らせ続ける */
  private hint(): void {
    const stray = strayOf(this.written);
    if (stray) return this.tell(stray.message, 'bad');
    this.tell(
      this.stay.checked
        ? 'The key stays in this browser. The key and the tune are sent only to the service you choose'
        : 'The key stays only until you close or reload this tab. The key and the tune are sent only to the service you choose',
    );
  }

  /** モデルの候補を並べる。候補が出る前でも、出なくても、名前はいつでも書ける */
  private async list(): Promise<void> {
    this.listing.abort();
    const ctl = (this.listing = new AbortController());
    const l = this.written;
    const show = (about: string, list: Choice[] = []) => {
      this.model.placeholder = about;
      this.nest.offer(list);
    };
    // 相手を選ぶまでは、キーをどこにも送らない
    if (!l.service) return show('Choose a service to see the list');
    if (l.service === 'other' && !l.base) return show('Type a name');
    if ((!l.key || strayOf(l)) && !SERVICES[l.service].open) return show('Enter the key to see the list');
    show('Getting the list');
    try {
      const found = choices(l.service, await this.ask(l, ctl.signal));
      if (ctl.signal.aborted) return;
      show(found.length ? 'Choose or type a name' : 'Type a name', found);
    } catch (e) {
      if (ctl.signal.aborted) return;
      show('Type a name');
      // 一覧を出さないサーバーもある。もう書いてあれば、候補は要らない
      if (l.service === 'other' || this.written.model) return;
      const { code, message } = faultOf(e);
      this.tell(code === 'rejected' ? message : 'Could not get the list. You can still type a name', 'bad');
    }
  }

  /** キーなしで見られるかもしれない一覧には、キーを付けずに頼む。だめなら、もうつないだことのある相手にだけ付ける */
  private async ask(l: Link, signal: AbortSignal): Promise<Listed[]> {
    if (!SERVICES[l.service].open) return models(l, signal);
    return models({ ...l, key: '' }, signal).catch((e: unknown) => {
      const { link } = this;
      const met = link?.service === l.service && link.base === l.base && link.key === l.key;
      if (!met || !l.key) throw e;
      return models(l, signal);
    });
  }

  private async connect(): Promise<void> {
    if (this.trying) return;
    const ctl = (this.trying = new AbortController());
    const l = this.written;
    this.go.disabled = true;
    this.tell('Checking the key and the model');
    try {
      await probe(l, AbortSignal.any([ctl.signal, AbortSignal.timeout(SLOW)]));
      if (ctl.signal.aborted) return;
      this.tell(this.keep({ ...l, on: true }) ? 'Connected' : 'Connected, but this browser cannot save the key');
      if (this.nest.empty) void this.list(); // つないだ後なら、見られるものもある
    } catch (e) {
      if (!ctl.signal.aborted) this.tell(faultOf(e).message, 'bad');
    } finally {
      if (this.trying === ctl) this.trying = null;
      this.go.disabled = !!this.trying;
    }
  }
  /** 書き換えたら、前に書いたもので確かめた結果は要らない */
  private touched(): void {
    this.halt();
    this.hint();
  }
  /** 確かめるのをやめる */
  private halt(): void {
    this.trying?.abort();
    this.trying = null;
    this.go.disabled = false;
  }
  private forget(): void {
    forget(KEY);
    this.take(null);
  }
  /** 保存せずに、つなぎ先を替える */
  private take(link: Kept | null): void {
    this.halt();
    this.listing.abort();
    this.link = link;
    this.nest.offer([]);
    this.fill();
    if (!this.form.hidden) void this.list();
    this.publish();
  }
  /** 戻り値は、頼まれたとおりに保存できたか */
  private keep(link: Kept): boolean {
    this.link = link;
    this.publish();
    return this.save(link);
  }
  private save(link: Kept): boolean {
    // キーがなければ、隠すものもない
    if (this.stay.checked || !link.key) {
      const saved = remember(KEY, JSON.stringify(link));
      if (!saved) this.stay.checked = false;
      return saved;
    }
    // 次に選び直さずに済むよう、キーのほかは残す。書けなければ、前に保存したキーごと消す
    if (!remember(KEY, JSON.stringify({ ...link, key: '', on: false }))) forget(KEY);
    return true;
  }
  /** キーを保存するかどうかを変えた。つないだ後なら、すぐに保存するか消す */
  private settle(): void {
    const saved = !this.link || this.save(this.link);
    if (!this.trying) this.hint();
    if (!saved) this.tell('This browser cannot save the key', 'bad');
  }
  /** ほかのタブが、保存してあるものを変えた */
  private follow(): void {
    const { link, stay } = this;
    const now = load();
    if (!now) {
      if (link) this.take(null); // ほかのタブで外したキーを、使い続けない
      return;
    }
    if (link?.key) {
      if (!stay.checked) return; // このタブだけのキーで使っている間は、ほかのタブに合わせない
      if (!now.key) {
        stay.checked = false; // 保存をやめただけなら、このタブでは閉じるまで使える
        if (!this.trying) this.hint();
        return;
      }
    }
    if (JSON.stringify(now) !== JSON.stringify(link)) this.take(now);
  }
  private publish(): void {
    const { link } = this;
    this.off.hidden = !link?.on && !link?.key;
    const text = link?.on
      ? `${SERVICES[link.service].name}: ${link.model}`
      : 'Off. Connect with your own API key and model to get takes';
    this.state.dataset.say = text;
    this.state.textContent = tr(text);
    this.changed(link?.on ? link : null);
  }
}
