// メニューの AI の欄。利用者の API キーとモデルを預かり、本当に使えると確かめてから、AI の機能を出す。

import { $, el } from './dom.ts';
import { ICONS } from './icons.ts';
import { type Choice, type Choices, choices } from './models.ts';
import { Fault, type Link, SERVICES, faultOf, models, probe } from './service.ts';
import { recall, remember, forget } from './storage.ts';
import { tr } from './say.ts';

const KEY = 'ferrode.ai';
const SLOW = 60_000; // これだけ待っても答え始めなければ、あきらめる
const LATE = 15_000; // モデルの一覧を待つ長さ
const WRITE = '*'; // 一覧にないモデルの名前を書く、という選び方
/** 保存する形。on は、使えると確かめたもの */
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
  /** 最後に始めた、モデルの一覧の問い合わせ。次を始めたら、前のものは捨てる */
  private listing: { at: string; stop: AbortController; done: Promise<void> } | null = null;
  private trying: AbortController | null = null;

  private readonly head = el('button', '', el('b', '', 'AI'));
  private readonly state = el('span');
  private readonly service = el('select');
  private readonly base = el('input');
  private readonly key = el('input');
  /** モデルは一覧から選ぶ。一覧が取れないときと、自分のサーバーのときは、name に書く。出ているのは、いつも片方だけ */
  private readonly pick = el('select');
  private readonly name = el('input');
  private readonly names = el('datalist');
  private readonly go = el('button', 'go-ai', 'Connect');
  private readonly off = el('button', 'off', 'Disconnect');
  private readonly told = el('output');
  private readonly where = el('label', '', 'Address', this.base);
  private readonly form = el(
    'form',
    '',
    el('label', '', 'Service', this.service),
    this.where,
    el('label', '', 'API key', this.key),
    el('label', '', 'Model', this.pick, this.name),
    this.names,
    el('div', 'do', this.go, this.off),
    this.told,
  );

  constructor(box: HTMLElement, changed: (link: Link | null) => void) {
    this.changed = changed;
    this.head.insertAdjacentHTML('afterbegin', ICONS.spark);
    this.head.append(this.state);
    this.head.type = this.off.type = 'button';
    this.head.onclick = () => this.unfold(!!this.form.hidden);
    this.service.append(new Option('Choose', ''));
    for (const [id, { name }] of Object.entries(SERVICES)) this.service.append(new Option(name, id));
    Object.assign(this.key, { type: 'password', autocomplete: 'off' });
    this.service.required = true;
    Object.assign(this.name, { autocomplete: 'off', required: true });
    this.pick.required = true;
    Object.assign(this.base, { autocomplete: 'off', placeholder: 'https://…/v1' });
    this.base.title = 'A server that speaks the same way as OpenAI';
    for (const i of [this.base, this.key, this.name]) i.spellcheck = false;
    this.names.id = 'models';
    this.name.setAttribute('list', this.names.id);
    this.name.ariaLabel = 'Model'; // 見出しは、先に並ぶ pick の名前になる
    this.service.onchange = this.base.onchange = () => this.move();
    this.key.onchange = () => void this.list();
    this.key.addEventListener('paste', () => setTimeout(() => void this.list())); // 貼れば、それで全部
    this.pick.onchange = () => {
      if (this.pick.value !== WRITE) return;
      this.write('');
      this.name.focus();
    };
    this.name.onblur = () => {
      // 何も書かずに離れたら、一覧へ戻る。名前を調べに別の窓へ移っただけなら、そのまま待つ
      if (this.name.value.trim() || this.service.value === 'other' || document.activeElement === this.name) return;
      this.listing = null;
      this.wait('');
      void this.list();
    };
    this.form.oninput = () => {
      // 書き換えたら、前に書いたもので確かめた結果は要らない
      this.halt();
      this.hint();
    };
    addEventListener('storage', e => {
      // ほかのタブで外したキーを、使い続けない
      if ((e.key === KEY || e.key === null) && JSON.stringify(load()) !== JSON.stringify(this.link)) this.take(load());
    });
    this.form.onsubmit = e => {
      e.preventDefault();
      void this.connect();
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
    const model = this.pick.hidden ? this.name : this.pick;
    const [service, base, key, name] = [this.service, this.base, this.key, model].map(i => i.value.trim());
    return { service, base: service === 'other' ? base : '', key, model: name };
  }
  private fill(): void {
    const { service = '', base = '', key = '', model = '' } = this.link ?? {};
    Object.assign(this.service, { value: service });
    Object.assign(this.base, { value: base });
    Object.assign(this.key, { value: key });
    this.arrange();
    this.wait(model);
    this.place = this.at;
    this.hint();
  }
  private get at(): string {
    const { service, base } = this.written;
    return service === 'other' ? (URL.parse(base)?.origin ?? '') : service;
  }
  /** 提供元やアドレスを変えた。前の相手のキーを、ほかへ送ってしまわないように消す */
  private move(): void {
    const { place } = this;
    this.place = this.at;
    this.arrange();
    if (place && place !== this.at) {
      this.key.value = '';
      this.wait('');
    }
    void this.list();
  }
  private arrange(): void {
    this.where.hidden = this.service.value !== 'other';
    this.base.required = !this.where.hidden;
    this.key.required = this.where.hidden; // 手元のサーバーには、キーの要らないものが多い
  }
  private unfold(on: boolean): void {
    this.form.hidden = !on;
    this.head.setAttribute('aria-expanded', String(on));
    if (on) void this.list();
  }
  private tell(text: string, kind = ''): void {
    this.told.className = kind;
    this.told.dataset.say = text;
    this.told.textContent = tr(text);
  }
  private hint(): void {
    this.tell('The key stays in this browser. The key and the tune are sent only to the service you choose');
  }

  /** 名前を書く欄にする */
  private write(model: string): void {
    this.byHand(true);
    this.name.value = model;
    this.name.placeholder = this.service.value === 'openrouter' ? 'maker/model' : 'model-name';
  }
  private byHand(on: boolean): void {
    this.name.hidden = this.name.disabled = !on;
    this.pick.hidden = this.pick.disabled = on;
  }
  /** 一覧がまだないときの形。選べないわけを、欄の中に出す */
  private wait(model: string, why = this.service.value ? 'Enter the API key first' : 'Choose a service first'): void {
    if (this.service.value === 'other') return this.write(model);
    this.byHand(false);
    this.pick.disabled = true;
    const option = new Option(model || tr(why), model);
    if (!model) option.dataset.say = why;
    this.pick.replaceChildren(option);
  }
  /** 一覧から選ぶ形にする。まだ選んでいなければ、お勧めを選んでおく */
  private offer({ best, groups }: Choices, model: string): void {
    const options = (list: Choice[]) => list.map(c => new Option(c.name, c.id));
    const group = (label: string, list: Choice[]) => Object.assign(el('optgroup', '', ...options(list)), { label });
    this.byHand(false);
    this.pick.replaceChildren(
      ...(best ? [group('Recommended', [best])] : []),
      ...groups.map(([maker, list]) => group(maker || 'All', list)),
      group('Not listed', [{ id: WRITE, name: 'Type a name' }]),
    );
    const want = model || best?.id || '';
    // お勧めがないときと、前に選んだものが一覧にないときは、それを先頭に出す
    if (![...this.pick.options].some(o => o.value === want)) this.pick.prepend(new Option(want || 'Choose', want));
    this.pick.value = want;
  }

  /** 選べるモデルを並べる。相手もキーも前と同じなら、前に取ったものを使う */
  private list(): Promise<void> {
    const { service, base, key } = this.written;
    const at = JSON.stringify([service, base, key]);
    if (this.listing?.at === at) return this.listing.done;
    this.listing?.stop.abort();
    this.listing = null;
    this.names.replaceChildren();
    // 相手を選ぶまでは、キーをどこにも送らない
    if (!service || (service === 'other' ? !base : !key)) {
      if (!this.pick.hidden) this.wait(this.written.model);
      return Promise.resolve();
    }
    const stop = new AbortController();
    this.listing = { at, stop, done: this.gather(this.written, stop.signal) };
    return this.listing.done;
  }
  private async gather(l: Link, stop: AbortSignal): Promise<void> {
    const own = l.service === 'other';
    this.wait(l.model, 'Getting the models');
    try {
      const all = await models(l, AbortSignal.any([stop, AbortSignal.timeout(LATE)]));
      if (stop.aborted) return;
      this.names.replaceChildren(...all.map(m => new Option(m.id, m.id)));
      const found = choices(l.service, all);
      if (found.groups.length) this.offer(found, l.model);
      else if (!own) throw new Fault('failed');
    } catch (e) {
      if (stop.aborted) return;
      this.listing = null; // 次に開いたら、もう一度試す
      if (own) return; // 一覧を出さないサーバーもある
      this.write(l.model);
      const { code, message } = faultOf(e);
      this.tell(
        ['rejected', 'unreachable'].includes(code)
          ? message
          : 'Could not get the models. Type the name that the service uses',
        'bad',
      );
    }
  }

  private async connect(): Promise<void> {
    if (this.trying) return;
    const ctl = (this.trying = new AbortController());
    this.go.disabled = true;
    this.tell('Checking the key and the model');
    try {
      if (!this.pick.hidden) await this.list(); // キーを入れてすぐ押したら、お勧めが決まるのを待つ
      if (ctl.signal.aborted) return;
      const l = this.written;
      if (!l.model) {
        if (!this.pick.hidden) this.tell('Choose a model', 'bad'); // 一覧が取れなかったときは、もう知らせてある
        return;
      }
      await probe(l, AbortSignal.any([ctl.signal, AbortSignal.timeout(SLOW)]));
      if (ctl.signal.aborted) return;
      this.tell(this.keep({ ...l, on: true }) ? 'Connected' : 'Connected, but this browser cannot save the key');
    } catch (e) {
      if (!ctl.signal.aborted) this.tell(faultOf(e).message, 'bad');
    } finally {
      if (this.trying === ctl) this.trying = null;
      this.go.disabled = !!this.trying;
    }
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
    this.listing?.stop.abort();
    this.listing = null;
    this.link = link;
    this.fill();
    this.publish();
  }
  /** 戻り値は、保存できたか */
  private keep(link: Kept): boolean {
    this.link = link;
    this.publish();
    return remember(KEY, JSON.stringify(link));
  }
  private publish(): void {
    const { link } = this;
    this.off.hidden = !link;
    const text = link?.on
      ? `${SERVICES[link.service].name}: ${link.model}`
      : 'Off. Connect with your own API key and model to get takes';
    this.state.dataset.say = text;
    this.state.textContent = tr(text);
    this.changed(link?.on ? link : null);
  }
}
