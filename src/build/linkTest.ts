// The link test page of the test zone (Tobias 2026-12-26: „Links in verschiedenen Größen mit einer
// Kontrollanzeige, ob sie lesbar waren“): does a complete questionnaire arrive as a link? Some mail
// programs and messengers cut long links, and only a real device shows where. His test of the same
// day raised TRANSFER_LINK_MAX_LENGTH to 64,000; the page stays for trying other programs. The page offers links of rising length back to itself; opened, it
// compares what arrived with what was sent, character by character.
//
// It carries invented data only. It lies below hilfe/ because that folder is published as it is
// (deploy/publish.json); only the test build writes it. The links stay on this page.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withCsp } from './csp';
import questionnaires from './linkTest/frageboegen.json' with { type: 'json' };

/** Lengths of the whole link's part after the "#". */
export const LINK_TEST_SIZES: readonly number[] = [
  1000, 2000, 3000, 4000, 6000, 8000, 12000, 16000, 32000, 64000,
];

export interface LinkTestCase {
  id: string;
  label: string;
  /** Everything after the "#". */
  fragment: string;
}

const PARAMETER = (id: string) => `linktest=${id}&daten=`;

/** Text that looks like the data of a real link (base64url) and is the same in every build. */
function filler(length: number): string {
  let text = '';
  for (let i = 0; text.length < length; i++) {
    text += createHash('sha256').update(`linktest ${i}`).digest('base64url');
  }
  return text.slice(0, length);
}

/** Every test link: the complete invented questionnaires, then the fixed lengths. */
export function linkTestCases(): LinkTestCase[] {
  return [
    ...questionnaires.map(({ id, label, daten }) => ({
      id,
      label,
      fragment: PARAMETER(id) + daten,
    })),
    ...LINK_TEST_SIZES.map((size) => {
      const id = `z${size}`;
      return {
        id,
        label: 'Fülltext',
        fragment: PARAMETER(id) + filler(size - PARAMETER(id).length),
      };
    }),
  ];
}

const STYLE = `
:root { color-scheme: light dark; --line: #8886; --good: #176b33; --bad: #b3261e; }
@media (prefers-color-scheme: dark) { :root { --good: #7fd69a; --bad: #ff9c94; } }
body { font: 1rem/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 46rem; padding: 1rem; }
h1 { font-size: 1.5rem; } h2 { font-size: 1.2rem; }
#ergebnis { border: 3px solid; border-radius: .5rem; padding: .75rem 1rem; margin: 1rem 0; overflow-wrap: anywhere; }
#ergebnis strong { display: block; font-size: 1.3rem; }
.gut { color: var(--good); } .schlecht { color: var(--bad); }
ul { list-style: none; padding: 0; }
#liste li { border-top: 1px solid var(--line); padding: .75rem 0; }
.knoepfe { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-top: .25rem; }
button, .knopf { font: inherit; padding: .5rem .9rem; border: 1px solid; border-radius: .4rem; background: transparent; color: inherit; text-decoration: none; cursor: pointer; }
`;

// Plain script of the page; CASES is put in front of it.
const SCRIPT = `
const KEY = 'fragebogen-linktest';
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
const zahl = (n) => n.toLocaleString('de-DE');
const address = (c) => location.href.split('#')[0] + '#' + c.fragment;
const name = (c) => zahl(address(c).length) + ' Zeichen – ' + c.label;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const store = (r) => { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* shown on this page all the same */ } };
const status = document.getElementById('meldung');
const copy = async (text, done) => {
  try { await navigator.clipboard.writeText(text); status.textContent = done; }
  catch { status.textContent = 'Kopieren ging nicht. Bitte den Link lange antippen oder mit der rechten Maustaste kopieren.'; }
};

function check(arrived) {
  const id = (/^linktest=([a-z0-9]+)/.exec(arrived) || [])[1];
  const sent = CASES.find((c) => c.id === id);
  if (!sent) return { good: false, title: 'Nicht lesbar', text: 'Vom Link kamen ' + zahl(arrived.length) + ' Zeichen an, aber nicht genug, um den Testlink zu erkennen.' };
  if (arrived === sent.fragment) return { id, good: true, title: 'Lesbar: Der Link ist vollständig angekommen', text: name(sent) };
  let at = 0;
  while (at < arrived.length && arrived[at] === sent.fragment[at]) at++;
  const before = address(sent).length - sent.fragment.length;
  return { id, good: false, title: 'Nicht lesbar: Der Link ist beschädigt',
    text: name(sent) + '. ' + (at === arrived.length ? 'Abgeschnitten nach ' + zahl(before + at) + ' Zeichen.' : 'Verändert ab Zeichen ' + zahl(before + at + 1) + ', angekommen sind ' + zahl(before + arrived.length) + ' Zeichen.') };
}

function showResult() {
  const box = document.getElementById('ergebnis');
  const arrived = location.hash.slice(1);
  box.hidden = arrived === '';
  if (box.hidden) return;
  const r = check(arrived);
  box.className = r.good ? 'gut' : 'schlecht';
  box.replaceChildren(el('strong', (r.good ? '✓ ' : '✗ ') + r.title), el('span', r.text));
  document.title = (r.good ? '✓ ' : '✗ ') + 'Link-Test';
  if (r.id) store({ ...load(), [r.id]: { good: r.good, text: r.text } });
}

function showList() {
  const results = load();
  document.getElementById('liste').replaceChildren(...CASES.map((c) => {
    const li = el('li');
    li.dataset.id = c.id;
    const r = results[c.id];
    li.append(el('strong', name(c)), el('div', r ? (r.good ? '✓ lesbar' : '✗ nicht lesbar: ' + r.text) : 'noch nicht geöffnet', r ? (r.good ? 'gut' : 'schlecht') : ''));
    const row = el('div', '', 'knoepfe');
    const b = el('button', 'Link kopieren');
    b.type = 'button';
    b.onclick = () => copy(address(c), 'Link kopiert: ' + name(c));
    const a = el('a', 'Hier öffnen', 'knopf');
    a.href = '#' + c.fragment; a.target = '_blank'; a.rel = 'noopener';
    row.append(b, a); li.append(row);
    return li;
  }));
}

const show = () => { showResult(); showList(); };
document.getElementById('alle').onclick = () => copy(CASES.filter((c) => address(c).length <= 17000).map((c) => name(c) + ':\\n' + address(c)).join('\\n\\n'), 'Alle Links bis 16.000 Zeichen kopiert.');
document.getElementById('bericht').onclick = () => { const r = load(); copy(['Link-Test ' + new Date().toLocaleString('de-DE'), navigator.userAgent, ...CASES.map((c) => name(c) + ': ' + (r[c.id] ? (r[c.id].good ? 'lesbar' : 'NICHT lesbar – ' + r[c.id].text) : 'nicht geöffnet'))].join('\\n'), 'Ergebnisse kopiert.'); };
document.getElementById('leeren').onclick = () => { store({}); showList(); status.textContent = 'Ergebnisse gelöscht.'; };
addEventListener('hashchange', show);
addEventListener('storage', showList);
show();
`;

/** The page without its Content-Security-Policy; `writeLinkTestPage` adds it. */
export function linkTestHtml(): string {
  const cases = JSON.stringify(linkTestCases()).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="referrer" content="no-referrer" />
<title>Link-Test</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Link-Test: Wie lang darf ein Link sein?</h1>
<div id="ergebnis" role="status" hidden></div>
<h2>So testen Sie</h2>
<ol>
<li>Einen Link kopieren und sich selbst schicken: per E-Mail, Messenger oder so, wie Sie Fragebögen bekommen.</li>
<li>Den Link in der Nachricht anklicken. Oben auf dieser Seite steht dann groß „Lesbar“ oder „Nicht lesbar“.</li>
<li>Mit dem nächstlängeren Link weitermachen, bis einer nicht mehr ankommt.</li>
</ol>
<p>Aussagekräftig ist nur ein Klick aus der Nachricht: „Hier öffnen“ prüft allein den Browser. Kommen Sie über einen Testlink hierher und oben steht kein Ergebnis, ging der Link ganz verloren. Melden Sie sich auf einem neuen Gerät erst an und öffnen Sie den Link danach noch einmal.</p>
<p>Alle Angaben sind erfunden. Die Ergebnisse merkt sich nur dieser Browser.</p>
<div class="knoepfe">
<button type="button" id="alle">Alle Links bis 16.000 Zeichen kopieren</button>
<button type="button" id="bericht">Ergebnisse kopieren</button>
<button type="button" id="leeren">Ergebnisse löschen</button>
</div>
<p id="meldung" role="status"></p>
<ul id="liste"></ul>
<script>const CASES = ${cases};${SCRIPT}</script>
</body>
</html>
`;
}

/** Writes the page to `linktest/index.html` below the built help pages. */
export function writeLinkTestPage(helpDir: string): void {
  mkdirSync(join(helpDir, 'linktest'), { recursive: true });
  writeFileSync(join(helpDir, 'linktest', 'index.html'), withCsp(linkTestHtml()));
}
