// 罫線と同じ、太くて角の立った線で描いた絵。24 升。塗りは class="f"
const makeSvg = (body: string) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  solo: makeSvg('<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><path class="f" d="M2.5 13h5.5v8H2.5zM16 13h5.5v8H16z"/>'),
  chop: makeSvg('<circle cx="5.5" cy="6" r="3"/><circle cx="5.5" cy="18" r="3"/><path d="M8 8l14 11M8 16L22 5"/>'),
  more: makeSvg('<path class="f" d="M2 10h4.5v4.5H2zM9.75 10h4.5v4.5h-4.5zM17.5 10H22v4.5h-4.5z"/>'),
  copy: makeSvg('<path d="M8.5 8.5h12v12h-12z"/><path d="M15.5 5V3.5h-12v12H5"/>'),
  spark: makeSvg(
    '<path class="f" d="M10 1.5l2.8 7.7L20.5 12l-7.7 2.8L10 22.5l-2.8-7.7L0 12l7.2-2.8zM20 1l1.2 3 2.8 1.2-2.8 1.2L20 9.4l-1.2-3L16 5.2 18.8 4z"/>',
  ),
  score: makeSvg('<path class="f" d="M2 3h9v4.5H2zM13 8.5h9V13h-9zM2 16.5h13V21H2z"/>'),
  magnet: makeSvg(
    '<path d="M5 3v9a7 7 0 0 0 14 0V3" stroke-width="5"/><path d="M1.5 8.6h7M15.5 8.6h7" stroke-width="2" stroke="var(--cut)"/>',
  ),
  plus: makeSvg('<path d="M12 2.5v19M2.5 12h19"/>'),
  back: makeSvg('<path d="M16.5 3.5L8 12l8.5 8.5"/>'),
  keep: makeSvg('<path d="M3 12.5l6 6L21 5.5"/>'),
  loop: makeSvg(
    '<path d="M3.5 12.5v-7h14M20.5 11.5v7h-14"/><path class="f" d="M15.5 0.5l7 5-7 5zM8.5 13.5l-7 5 7 5z"/>',
  ),
  auto: makeSvg('<circle cx="12" cy="12" r="8.5"/><path class="f" d="M12 3.5a8.5 8.5 0 0 1 0 17z"/>'),
  light: makeSvg(
    '<circle class="f" cx="12" cy="12" r="5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4M4.2 4.2L7 7M17 17l2.8 2.8M19.8 4.2L17 7M7 17l-2.8 2.8"/>',
  ),
  dark: makeSvg('<path class="f" d="M10 2.5a9.5 9.5 0 1 0 11.5 11.5A8.5 8.5 0 0 1 10 2.5z"/>'),
  tree: makeSvg(
    '<path d="M4 2.5v16.5h6M4 9.5h6"/><path class="f" d="M10 6h11v7H10zM10 15.5h11v7H10zM1.5 1.5h9v4h-9z"/>',
  ),
  file: makeSvg('<path d="M12.5 21H4V3h11v7"/><path d="M18 13v9M13.5 17.5h9"/>'),
  folder: makeSvg('<path d="M11 20H2.5V4.5H9l2.5 3.5h9V11"/><path d="M18 13v9M13.5 17.5h9"/>'),
  twist: makeSvg('<path class="f" d="M7 3.5l11 8.5-11 8.5z"/>'),
  up: makeSvg('<path d="M12 21V4M4.5 11.5L12 4l7.5 7.5"/>'),
  down: makeSvg('<path d="M12 3v17M4.5 12.5L12 20l7.5-7.5"/>'),
  main: makeSvg('<path class="f" d="M4 4h16v16H4z"/>'),
  pen: makeSvg('<path d="M4 20l1.2-5L16 4.2 19.8 8 9 18.8z"/>'),
  bin: makeSvg('<path d="M3 6.5h18M8.5 6V3h7v3M5.5 7l1 14h11l1-14"/>'),
  bring: makeSvg('<path d="M21.5 12H8M13 5.5L6.5 12l6.5 6.5"/><path d="M3 3v18"/>'),
  out: makeSvg('<path d="M10 4H3v17h17v-7"/><path d="M10 14L20 4M13 3.5h7.5V11"/>'),
  reset: makeSvg('<path d="M4 3.5v7h7"/><path d="M4.5 10a8 8 0 1 1-.4 5"/>'),
  close: makeSvg('<path d="M4.5 4.5l15 15M19.5 4.5l-15 15"/>'),
  output: makeSvg(
    '<path class="f" d="M2 8.5h5L13.5 3v18L7 15.5H2z"/><path d="M16.5 8a5.5 5.5 0 0 1 0 8M19 4.5a10 10 0 0 1 0 15"/>',
  ),
  silent: makeSvg('<path class="f" d="M2 8.5h5L13.5 3v18L7 15.5H2z"/><path d="M16 8.5l6.5 7M22.5 8.5l-6.5 7"/>'),
  export: makeSvg('<path d="M12 2.5v13M5.5 9.5L12 16l6.5-6.5M3 20.5h18"/>'),
  import: makeSvg('<path d="M12 15.5V3M5.5 9L12 2.5 18.5 9M3 20.5h18"/>'),
  ask: makeSvg(
    '<path d="M2.5 2.5h19v19h-19z"/><path d="M8.7 9.4V7h6.6v4.3L12 13v1.4"/><path class="f" d="M10.5 16h3v2.8h-3z"/>',
  ),
  find: makeSvg('<path d="M3.5 3.5h12v12h-12zM15 15l7 7"/>'),
  book: makeSvg('<path d="M12 6.5v14M2.5 4.5H9l3 2 3-2h6.5v14H15l-3 2-3-2H2.5z"/>'),
};
export type Icon = keyof typeof ICONS;
