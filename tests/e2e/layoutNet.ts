// The browser's half of the layout net (netzOberflaeche.spec.ts). `installLayoutNet` runs in the page
// before the app and leaves `window.layoutNet`: it measures what a person would see — no picture is
// compared — and walks an interview by itself, which takes milliseconds per step instead of a round trip
// per click. Every finding is a line „rule: where“; the rules are what a page on a phone owes to
// everybody, not what the app does today:
//   sideways    the page can be pushed sideways
//   outside     text or a control sticks out of its box (card, message, button, dialog) or the screen
//   cut         text is cut off in a button, a box or a column too narrow to read
//   overlap     text lies on other text or on a control
//   covered     a button cannot be pressed although it is scrolled into sight
//   nav         „Zurück“ is not on the left or the main action not on the right of the last row
//   reach       „Weiter“ is not on the screen as it stands or at the end of the page, or its row takes
//               more than half of it
//   focus       after a step the focus is lost or out of sight
//   step        a step begins with its heading out of sight, or with a message above it cut off
//               although both fit on the screen
//   refused     a refused input does not say so next to its field in sight. The question itself must
//               be seen too wherever question, box and message fit together; where they do not (a long
//               help text on a small phone), message and box come first — a decision, not an oversight.
//   list        the marked entry of a search list, which Enter takes, is out of sight
//   text        a placeholder, an internal name or a broken value stands in the text
// All measured in one font (Noto Sans of assets/fonts, a little wider than Arial or Roboto), so the
// result does not depend on the machine. Not measured: a phone held sideways, one with its on-screen
// keyboard open. With enlarged text (the last tests of the spec) „reach“ and „covered“ are not judged.
// It must stay self-contained: Playwright sends its source text to the page.
import type { LayoutForm } from '../support/layoutForms';

export interface LayoutNet {
  /** Everything visible, measured once; `root` limits it to the app beside the test page. */
  check: () => string[];
  /** Whether the focus is somewhere sensible and its place in sight. */
  focus: (seen?: boolean) => string[];
  /** A screen just opened: focus, heading, a message above it and „Weiter“, without scrolling. */
  opened: () => string[];
  /**
   * From the summary back to the first step and forth again, with a refused and an unusual input at
   * each question; without `inputs` only back, measuring every step as it is.
   */
  walk: (inputs?: LayoutForm['inputs']) => Promise<Walked>;
  /** Presses a button or label as a person does (focus, then click). */
  press: (text: string) => Promise<boolean>;
}

export interface Walked {
  findings: string[];
  /** The steps seen, by the question's element id or the notice's title. */
  seen: string[];
  /** Questions whose unusual answer was taken with a message above the next step. */
  warned: string[];
}

/** The fonts of the measurement, base64. */
export interface NetFonts {
  regular: string;
  semiBold: string;
  mono: string;
}

declare global {
  interface Window {
    layoutNet: LayoutNet;
  }
}

export function installLayoutNet({ root, fonts }: { root: string; fonts: NetFonts }): void {
  const face = (family: string, data: string, weight = '100 500') => {
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
    document.fonts.add(new FontFace(family, bytes, { weight }));
  };
  face('Layout Net', fonts.regular);
  face('Layout Net', fonts.semiBold, '501 900');
  // The first family of the style sheet's list a browser knows by name.
  face('Cascadia Mono', fonts.mono, '100 900');
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontFamily = "'Layout Net'";
    // The help pages name their font at the body.
    document.body.style.fontFamily = 'inherit';
  });

  // Measured at once, not after an animation.
  const scrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (options) {
    scrollIntoView.call(
      this,
      typeof options === 'object' ? { ...options, behavior: 'instant' } : options,
    );
  };

  const PX = 1.5; // rounding of layout and borders
  const CONTROLS = 'button, a[href], input, select, textarea, summary, label.choice, label.confirm';
  // „MUSTER“ lies across the sample documents of the help pages on purpose.
  const NOT_READ =
    '.visually-hidden, .mask, .slot, .watermark, script, style, noscript, option, [hidden]';

  const OWN_NAME =
    /\{\w+\}|\bundefined\b|^\s*null\s*$|\bNaN\b|\[object|(?<![\p{L}\p{N}_.])\p{Ll}{2,}\p{Lu}\p{Ll}+|(?<![\p{L}\p{N}_.-])(?:person|arbeitgeber|vertretung|mandant|ehegatte|kanzlei|aussteller|kontoinhaber)\d?(?![\p{L}\p{N}_-])/u;

  const app = () => document.querySelector(root) ?? document.body;
  const dialog = () => document.querySelector<HTMLElement>('dialog[open]');
  /** What the person deals with now: an open dialog, else the app. */
  const scope = () => dialog() ?? app();
  const shown = (el: Element) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    el.closest(NOT_READ) === null;
  const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const where = (el: Element): string => {
    const own = words(el).slice(0, 60);
    const name = el.classList.length > 0 ? `.${[...el.classList].join('.')}` : '';
    const near = own === '' ? (el.id === '' ? (el.getAttribute('aria-label') ?? '') : el.id) : own;
    return `${el.tagName.toLowerCase()}${name} „${near}“`;
  };
  const step = () =>
    words(document.querySelector('.card h2') ?? document.createElement('i')).slice(0, 70);

  const clear = (color: string) => color === 'transparent' || /, 0\)$/.test(color);
  /** A box people see as one: with a border at the side or a ground of its own. */
  const boxCache = new Map<Element, boolean>();
  const isBox = (el: Element): boolean => {
    const known = boxCache.get(el);
    if (known !== undefined) return known;
    const s = getComputedStyle(el);
    const side = (width: string, style: string, color: string) =>
      parseFloat(width) > 0 && style !== 'none' && !clear(color);
    const box =
      s.display !== 'inline' &&
      (side(s.borderLeftWidth, s.borderLeftStyle, s.borderLeftColor) ||
        side(s.borderRightWidth, s.borderRightStyle, s.borderRightColor) ||
        !clear(s.backgroundColor));
    boxCache.set(el, box);
    return box;
  };
  const scrolls = (el: Element) => /auto|scroll/.test(getComputedStyle(el).overflowX);
  const clips = (el: Element) => /hidden|clip/.test(getComputedStyle(el).overflowX);

  /** The first box or screen edge the rectangle sticks out of. */
  const sticksOut = (rect: DOMRect, from: Element | null): string | undefined => {
    for (let el = from; el !== null && el !== document.documentElement; el = el.parentElement) {
      // What is inside may be pushed sideways there on purpose (the comparison of two versions).
      if (scrolls(el) && el.tagName !== 'BODY') return undefined;
      if (!isBox(el) && !clips(el)) continue;
      const box = el.getBoundingClientRect();
      if (rect.left < box.left - PX || rect.right > box.right + PX) return where(el);
      if (rect.top < box.top - PX || rect.bottom > box.bottom + PX) return where(el);
    }
    return rect.left < -PX || rect.right > document.documentElement.clientWidth + PX
      ? 'the screen'
      : undefined;
  };

  /** What lies above the page (sticky row, open list) is no neighbour of what is under it. */
  const layerOf = (el: Element): Element | null => {
    for (let at: Element | null = el; at !== null; at = at.parentElement) {
      if (/sticky|fixed|absolute/.test(getComputedStyle(at).position)) return at;
    }
    return null;
  };

  interface Piece {
    rect: DOMRect;
    el: Element;
    layer: Element | null;
    text: boolean;
  }

  const textPieces = (found: string[]): Piece[] => {
    const pieces: Piece[] = [];
    const walker = document.createTreeWalker(scope(), NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      const el = node.parentElement;
      if (el === null || text.trim() === '' || !shown(el)) continue;
      range.selectNodeContents(node);
      const lines = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      const layer = layerOf(el);
      for (const rect of lines) {
        pieces.push({ rect, el, layer, text: true });
        const out = sticksOut(rect, el);
        if (out !== undefined) found.push(`outside: ${where(el)} sticks out of ${out}`);
      }
      const longest = Math.max(...text.split(/\s+/).map((word) => word.length));
      const rows = new Set(lines.map((r) => Math.round(r.top))).size;
      if (longest >= 5 && rows >= 3 && text.trim().length / rows < 4) {
        found.push(`cut: ${where(el)} is squeezed to ${String(rows)} lines of a few letters`);
      }
      // German capitalises its nouns, so a small „fragebogenId“ or „{name}“ is the program's own.
      const own = OWN_NAME.exec(text);
      if (own && !/[/#@]/.test(text)) found.push(`text: „${own[0]}“ in ${where(el)}`);
    }
    return pieces;
  };

  /** The text of a box the person cannot scroll by reading: a format of known length, a password. */
  const cutInput = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    if (el instanceof HTMLSelectElement || el.scrollWidth <= el.clientWidth + 1) return false;
    if (el instanceof HTMLTextAreaElement) return true;
    return el.value.length <= 14 && el.type !== 'date';
  };

  const pen = document.createElement('canvas').getContext('2d');
  const cutPlaceholder = (el: Element): boolean => {
    if (!(el instanceof HTMLInputElement) || el.placeholder === '' || el.value !== '' || !pen) {
      return false;
    }
    const s = getComputedStyle(el);
    pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const room = el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    // The mask of a date is drawn over the box; its placeholder is for screen readers. The last letters
    // of a hint may be cut („… wähl“): it goes with the first key, and what it asks stays readable. So
    // may an address given as an example.
    if (el.placeholder.startsWith('https://')) return false;
    return el.closest('.masked') === null && pen.measureText(el.placeholder).width > room * 1.5;
  };

  /** Whether the point belongs to the control: it, its label or something in it is on top there. */
  const hits = (el: Element, x: number, y: number): boolean => {
    const top = document.elementFromPoint(x, y);
    if (top === null) return false;
    const label = el.closest('label');
    return el.contains(top) || top.contains(el) || (label !== null && label.contains(top));
  };
  const reachable = (el: Element): boolean => {
    const rect = [...el.getClientRects()].find((r) => r.width > 0 && r.height > 0);
    if (!rect) return false;
    const y = rect.top + rect.height / 2;
    return [0.5, 0.1, 0.9].every((part) => hits(el, rect.left + rect.width * part, y));
  };

  const checkControls = (found: string[]): Piece[] => {
    const pieces: Piece[] = [];
    const top = window.scrollY;
    const controls = [...scope().querySelectorAll<HTMLElement>(CONTROLS)].filter(
      (el) => shown(el) && el.getClientRects().length > 0,
    );
    for (const el of controls) {
      const layer = layerOf(el);
      for (const rect of el.getClientRects()) pieces.push({ rect, el, layer, text: false });
      const out = sticksOut(el.getBoundingClientRect(), el.parentElement);
      if (out !== undefined) found.push(`outside: ${where(el)} sticks out of ${out}`);
      const input =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement;
      if (input ? cutInput(el) : el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
        found.push(`cut: the text of ${where(el)} is wider than its box`);
      }
      if (cutPlaceholder(el)) found.push(`cut: the hint in the empty box ${where(el)}`);
    }
    // An open search list lies over what is below it until it is closed.
    for (const el of document.querySelector('.search-list') ? [] : controls) {
      el.scrollIntoView({ block: 'center' });
      if (!reachable(el)) found.push(`covered: ${where(el)}`);
    }
    window.scrollTo(0, top);
    return pieces;
  };

  const checkOverlap = (pieces: Piece[], found: string[]): void => {
    const sorted = [...pieces].sort((a, b) => a.rect.top - b.rect.top);
    for (const [i, a] of sorted.entries()) {
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        if (b === undefined || b.rect.top > a.rect.bottom - 4) break;
        if ((!a.text && !b.text) || a.layer !== b.layer) continue;
        if (a.el === b.el || (!a.text && a.el.contains(b.el)) || (!b.text && b.el.contains(a.el))) {
          continue;
        }
        const wide = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > 2;
        const high = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > 4;
        if (wide && high) found.push(`overlap: ${where(a.el)} and ${where(b.el)}`);
      }
    }
  };

  const checkNav = (found: string[]): void => {
    for (const nav of scope().querySelectorAll('.nav')) {
      const buttons = [...nav.querySelectorAll<HTMLElement>(':scope > button')].filter(shown);
      const rect = (el: Element) => el.getBoundingClientRect();
      const bottom = Math.max(...buttons.map((el) => rect(el).bottom));
      const others = (one: Element) => buttons.filter((el) => el !== one);
      const back = buttons.find((el) => /^Zurück( zur Zusammenfassung)?$/.test(words(el)));
      const main = buttons.find((el) => el.matches('.primary'));
      if (back && back !== main) {
        const left = others(back).every((el) => rect(el).left >= rect(back).left - PX);
        const last = Math.abs(rect(back).bottom - bottom) <= PX;
        if (!left || !last) found.push(`nav: „${words(back)}“ is not at the lower left`);
      }
      if (main && buttons.length > 1) {
        const right = others(main).every((el) => rect(el).right <= rect(main).right + PX);
        const last = Math.abs(rect(main).bottom - bottom) <= PX;
        if (!right || !last) found.push(`nav: „${words(main)}“ is not at the lower right`);
      }
    }
  };

  const NEXT = '.interview .nav > .primary';
  /** On the screen as it stands; half of it is enough to read and press it. */
  const pressable = (el: Element) => {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && (rect.top + rect.bottom) / 2 <= window.innerHeight && reachable(el);
  };
  const checkReach = (found: string[]): void => {
    const next = document.querySelector<HTMLElement>(NEXT);
    if (!next || dialog()) return;
    const at = window.scrollY;
    if (!pressable(next)) found.push(`reach: „${words(next)}“ is not on the screen`);
    window.scrollTo(0, document.documentElement.scrollHeight);
    if (!pressable(next)) {
      found.push(`reach: „${words(next)}“ is not on the screen at the end of the page`);
    }
    window.scrollTo(0, at);
    const row = next.parentElement?.getBoundingClientRect();
    if (row && row.height > window.innerHeight / 2) {
      found.push(`reach: the button row takes ${String(Math.round(row.height))} px of the screen`);
    }
  };

  const check = (): string[] => {
    boxCache.clear();
    const found: string[] = [];
    // First, as the person sees it: the rest scrolls.
    if (!document.querySelector('.search-list')) checkReach(found);
    const { scrollWidth, clientWidth } = document.documentElement;
    if (scrollWidth > clientWidth) {
      found.push(`sideways: the page is ${String(scrollWidth - clientWidth)} px too wide`);
    }
    const pieces = textPieces(found);
    checkOverlap([...pieces, ...checkControls(found)], found);
    checkNav(found);
    return [...new Set(found)].map((line) => `${line} [${step()}]`);
  };

  /** Free room of the screen above the button row that stays at its bottom. */
  const lowerEdge = () => {
    const row = document.querySelector<HTMLElement>('.interview .nav');
    const sticky = row !== null && getComputedStyle(row).position === 'sticky' && !dialog();
    return sticky
      ? Math.min(window.innerHeight, row.getBoundingClientRect().top)
      : window.innerHeight;
  };
  /** `lines`: how much of it must be there at least — of a long heading its first line will do. */
  const inSight = (el: Element, lines = Infinity): boolean => {
    const rect = el.getBoundingClientRect();
    const edge = el.closest('.nav') ? window.innerHeight : lowerEdge();
    return rect.top >= -PX && Math.min(rect.bottom, rect.top + 22 * lines) <= edge + PX;
  };

  const focus = (seen = true): string[] => {
    const active = document.activeElement;
    if (active === null || active === document.body || !scope().contains(active)) {
      return [`focus: lost [${step()}]`];
    }
    return !seen || inSight(active, 1)
      ? []
      : [`focus: ${where(active)} is out of sight [${step()}]`];
  };

  const opened = (): string[] => {
    const found = focus();
    const heading = app().querySelector('.interview .card h2');
    const button = document.querySelector(NEXT);
    if (heading === null || button === null || dialog()) return found;
    if (!inSight(heading, 1)) found.push(`step: the heading is out of sight [${step()}]`);
    if (!pressable(button)) {
      found.push(`reach: „${words(button)}“ is not on the screen when the step opens [${step()}]`);
    }
    // A message above the step is read first: whole, wherever the heading fits below it.
    for (const above of app().querySelectorAll('main > .banner, .interview > .banner')) {
      const top = above.getBoundingClientRect().top;
      const needed = heading.getBoundingClientRect().bottom - top;
      if (top < -PX && needed <= lowerEdge() - PX) {
        found.push(`step: ${where(above)} is cut off although it fits above [${step()}]`);
      }
    }
    return found;
  };

  // --- walking -------------------------------------------------------------------------------------
  /** React has drawn the change and run its effects. */
  const drawn = () =>
    new Promise<void>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => setTimeout(resolve, 0);
      port2.postMessage(undefined);
    });
  const click = async (el: HTMLElement) => {
    el.focus({ preventScroll: true });
    el.click();
    await drawn();
  };
  const buttonOf = (text: string) =>
    [...scope().querySelectorAll<HTMLElement>('button, label')].find(
      (el) => shown(el) && !(el as HTMLButtonElement).disabled && words(el).startsWith(text),
    );
  const press = async (text: string) => {
    const button = buttonOf(text);
    if (button) await click(button);
    return button !== undefined;
  };
  const type = async (el: HTMLInputElement | HTMLTextAreaElement, text: string) => {
    const kind = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(kind.prototype, 'value')?.set?.call(el, text);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    await drawn();
  };
  const next = () => document.querySelector<HTMLButtonElement>(NEXT);
  /** Where the page stood when the step at hand was opened. */
  let startedAt = 0;
  const openAnew = () => window.scrollTo(0, startedAt);
  const atEnd = () => window.scrollTo(0, document.documentElement.scrollHeight);
  const stepId = () => document.querySelector('.question h2')?.id ?? step();
  type Box = HTMLInputElement | HTMLTextAreaElement;
  const boxOf = (id: string) => {
    const el = document.getElementById(id);
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : undefined;
  };

  /** „Weiter“ refused the input at `id`: message, name and box of the field are in sight. */
  const checkRefused = (id: string, name: Element | null, found: string[]): void => {
    const here = `${id} [${step()}]`;
    const message = document.getElementById(`${id}-error`);
    if (!message) return void found.push(`refused: no message at ${here}`);
    if (!inSight(message)) found.push(`refused: the message is out of sight at ${here}`);
    else if (
      !hits(
        message,
        message.getBoundingClientRect().left + 5,
        message.getBoundingClientRect().top + 8,
      )
    ) {
      found.push(`refused: the message is covered at ${here}`);
    }
    const box = boxOf(id);
    if (box && !inSight(box)) found.push(`refused: the box is out of sight at ${here}`);
    const height = name
      ? message.getBoundingClientRect().bottom - name.getBoundingClientRect().top
      : 0;
    if (name && height <= lowerEdge() - PX && !inSight(name, 1)) {
      found.push(`refused: the name is out of sight at ${here}`);
    }
    found.push(...focus());
    found.push(...check());
  };

  const probeQuestion = async (inputs: LayoutForm['inputs'], found: string[]) => {
    const id = stepId().replace(/-label$/, '');
    const box = boxOf(id);
    if (!box) return;
    const before = box.value;
    const at = stepId();
    if (box.getAttribute('role') === 'combobox') await probeList(box, found);
    const refused = inputs[id.replace(/^field-/, '')]?.refused;
    if (refused !== undefined) {
      // From where the step began, as a person does: the browser brings the box into sight if need be.
      openAnew();
      box.focus();
      await type(box, refused);
      const button = next();
      if (button) await click(button);
      if (stepId() !== at) {
        found.push(`refused: „${refused}“ was taken without a word at ${id}`);
        await press('Zurück');
      } else checkRefused(id, document.getElementById(`${id}-label`), found);
    }
    const again = boxOf(id);
    if (again) await type(again, before);
    if (document.getElementById(`${id}-error`)) {
      found.push(`refused: the message stays although the input changed at ${id}`);
    }
  };

  /** A search list: open, filtered, scrolled by hand and filtered again. */
  const probeList = async (box: Box, found: string[]) => {
    box.focus({ preventScroll: true });
    await drawn();
    for (const text of ['', 'e', 'er']) {
      const list = document.querySelector<HTMLElement>('.search-list');
      if (list) list.scrollTop = list.scrollHeight;
      await type(box, text);
      const marked = document.querySelector('.search-list .active')?.getBoundingClientRect();
      const frame = document.querySelector('.search-list')?.getBoundingClientRect();
      if (marked && frame && (marked.top < frame.top - PX || marked.bottom > frame.bottom + PX)) {
        found.push(`list: the marked entry is out of sight after typing „${text}“ [${step()}]`);
      }
      if (text === 'e') found.push(...check());
    }
    box.blur();
    await drawn();
  };

  /** One more row, first refused at every cell, then filled cell by cell as the messages ask. */
  const probeTable = async (inputs: LayoutForm['inputs'], found: string[]) => {
    const at = stepId();
    const table = at.replace(/^field-/, '').replace(/-main-label$/, '');
    const add = [...scope().querySelectorAll<HTMLButtonElement>('button')].find(
      (el) => !el.disabled && /^Weitere Zeile|hinzufügen$/.test(words(el)),
    );
    // The form fills one row only, so there is room for another; a further page adds none.
    if (!add) return;
    await click(add);
    found.push(...check());
    const row = [...document.querySelectorAll('fieldset.table-row')].at(-1);
    const ids = [...(row?.querySelectorAll('.cell-label') ?? [])].map((el) =>
      el.id.replace(/-label$/, ''),
    );
    const of = (id: string) => inputs[`${table}/${id.split('-').at(-1) ?? ''}`];
    const tryNext = async () => {
      atEnd();
      const button = next();
      if (button) await click(button);
    };
    for (const id of ids) {
      const box = boxOf(id);
      const refused = of(id)?.refused;
      if (!box || refused === undefined) continue;
      if (box.getAttribute('role') === 'combobox') await probeList(box, found);
      box.focus({ preventScroll: true });
      await type(box, refused);
      await tryNext();
      checkRefused(id, document.getElementById(`${id}-label`), found);
      const again = boxOf(id);
      if (again) await type(again, '');
    }
    const fill = async (id: string) => {
      const box = boxOf(id);
      if (box) return type(box, of(id)?.fine ?? 'Beispiel');
      const cell = document.getElementById(`${id}-label`)?.parentElement;
      const option = cell?.querySelector<HTMLElement>('button, label.choice');
      if (option) await click(option);
    };
    // An empty row is dropped without a word; with its last cell filled the others are asked for.
    await fill(ids.at(-1) ?? '');
    for (let i = 0; i <= ids.length; i++) {
      await tryNext();
      const error = document.querySelector('.table-cell .field-error');
      if (stepId() !== at || !error) break;
      const id = error.id.replace(/-error$/, '');
      checkRefused(id, document.getElementById(`${id}-label`), found);
      await fill(id);
    }
    if (stepId() === at) found.push(`refused: a filled row is not taken [${step()}]`);
    else await press('Zurück');
  };

  /** An unusual answer is taken; what the app says about it stands above the next step. */
  const probeUnusual = async (inputs: LayoutForm['inputs'], found: string[]) => {
    const at = stepId();
    const id = at.replace(/-label$/, '');
    const unusual = inputs[id.replace(/^field-/, '')]?.unusual;
    const box = boxOf(id);
    const button = next();
    if (unusual === undefined || !box || !button) return false;
    const before = box.value;
    await type(box, unusual);
    atEnd();
    await click(button);
    if (stepId() === at || !document.querySelector('main > .banner-warning')) {
      found.push(`text: „${unusual}“ is taken without a message at ${id}`);
    }
    found.push(...opened(), ...check());
    if (stepId() !== at) await press('Zurück');
    const again = boxOf(id);
    if (again) await type(again, before);
    return true;
  };

  const walk = async (inputs?: LayoutForm['inputs']): Promise<Walked> => {
    const found: string[] = [];
    const seen: string[] = [];
    const warned: string[] = [];
    for (let i = 0; i < 400; i++) {
      const back = buttonOf('Zurück');
      if (!back) break;
      const before = stepId();
      atEnd();
      await click(back);
      if (stepId() === before && step() !== '') {
        found.push(`focus: „Zurück“ stays at ${before}`);
        break;
      }
      seen.push(stepId());
      startedAt = window.scrollY;
      found.push(...opened(), ...check());
      if (!inputs) continue;
      if (document.querySelector('fieldset.table-row')) await probeTable(inputs, found);
      else await probeQuestion(inputs, found);
    }
    for (let i = 0; inputs && i < seen.length; i++) {
      if (await probeUnusual(inputs, found)) warned.push(stepId());
      const button = next();
      if (!button || button.disabled) {
        found.push(`reach: „Weiter“ is locked at an answered step [${step()}]`);
        break;
      }
      atEnd();
      await click(button);
      found.push(...opened());
    }
    return { findings: [...new Set(found)], seen, warned };
  };

  window.layoutNet = { check, focus, opened, walk, press };
}
