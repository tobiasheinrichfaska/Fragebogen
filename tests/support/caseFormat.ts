// The standard format of an example case (tests/faelle/<form id>/<topic>.json, README.md there): the
// answers put in and the wanted result, for any form. Decoded strictly: an unknown key, a missing
// part, an empty expectation or a base that does not exist is an error, never a silent pass.
import { Decoder } from '../../src/logic/decode';
import { compareVersions } from '../../src/logic/formRegistry';
import { isPlainObject } from '../../src/logic/jcs';

export type CaseAnswers = Readonly<Record<string, unknown>>;

/** Form versions from `ab` to `bis`, both included; without `bis` up to the newest one. */
export interface VersionRange {
  ab: string;
  bis?: string;
}

/** Words a text must name and words it must not name. */
export interface Words {
  nennt?: string[];
  nenntNicht?: string[];
}

/** Why there is no value: a special case, a missing part, no fitting rule. */
export const NO_VALUE = {
  ausgeschlossen: 'excluded',
  unvollstaendig: 'incomplete',
  keiner: 'none',
} as const;

/** The app proposes nothing but question marks („????“), which `wert` cannot say. */
export const OPEN = 'offen';

export interface WantedProposal extends Words {
  /** The proposed value; "?" stands for a digit the case leaves open. */
  wert?: string;
  stand?: keyof typeof NO_VALUE | typeof OPEN;
  pruefen?: boolean;
}

export interface WantedHandOver {
  /** What the Kanzlei enters, as in `LugEntries`. */
  angaben: {
    mandantennummer?: string;
    mitarbeiternummer?: string;
    mode?: 'neu' | 'vorhanden';
    inputs?: Record<string, string>;
  };
  /** Values that must be written; the program's own names only in a local file. */
  schreibt?: { wert: string; maske?: string; feld?: string }[];
  /** Values the file must not hold; marked as left out they may stand on the sheet. */
  schreibtNicht?: string[];
  /** Words of what is left out, noted, to be checked or ended by hand, and of the safety question. */
  nennt?: string[];
  nenntNicht?: string[];
}

export interface Wanted {
  /** By derivation id of the form. */
  vorschlaege?: Record<string, WantedProposal>;
  /** Words over all proposals together. */
  begruendung?: Words;
  /** The mark „Seltene Fallkonstellation – prüfen“. */
  selten?: boolean;
  /** Check hints that must appear. */
  hinweise?: Record<string, Words | true>;
  /** Check hints that must not appear; "*" = none but those named under `hinweise`. */
  keineHinweise?: string[];
  /** Exactly these exclusions; {} = none. */
  ausschluesse?: Record<string, Words | true>;
  /** Required questions still open, and questions that are not. */
  fehlend?: string[];
  nichtFehlend?: string[];
  gefragt?: string[];
  /** Also the only way to put in an answer the form does not ask for. */
  nichtGefragt?: string[];
  /** Answers the form must refuse, with words of the message. */
  abgelehnt?: Record<string, string>;
  /** Words of each contradiction between the roles, exactly these; [] = none. */
  widersprueche?: string[];
  lohnuebergabe?: WantedHandOver;
}

export interface Origin {
  /** A published example: document and place in it. */
  beispiel?: string;
  stelle?: string;
  /** Day of a finding. */
  befund?: string;
  /** What the wanted result rests on. */
  grundlage?: string;
}

export interface Fall {
  id: string;
  titel: string;
  herkunft: Origin;
  sachverhalt: string;
  fassungen: VersionRange;
  /** Today for the case; the runner has a fixed day where none is named. */
  tag?: string;
  /** The roles complete their parts in this order, each seeing the completed ones before it. */
  reihenfolge?: string[];
  /** Per role every answer put in, bases resolved. */
  antworten: Record<string, CaseAnswers>;
  erwartet: Wanted;
  /** What older versions wrongly gave, so that the correction stays visible. */
  frueher: { fassungen: VersionRange; fehler: string; erwartet: Wanted }[];
}

const SEMVER = /^\d+\.\d+\.\d+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FIELD = /^[a-z][A-Za-z0-9]*$/;
const HINT = /^[a-z][A-Za-z0-9]*(:[a-z][A-Za-z0-9]*)?$/;
export const CASE_ID = /^[A-Z][A-Z0-9]*(-[A-Za-z0-9]+)+$/;

type Raw = Record<string, unknown>;

const list = (d: Decoder, value: unknown, path: string, pattern?: RegExp, min = 1) => {
  const items = d.array(value, path, (v, p) => d.string(v, p, pattern), min);
  if (items && new Set(items).size !== items.length) d.report(path, 'names something twice');
  return items;
};

/** An object with at least one key: an empty part would expect nothing. */
const filledObject = (d: Decoder, value: unknown, path: string, keys: readonly string[]) => {
  const o = d.object(value, path, keys);
  if (o && Object.keys(o).length === 0) d.report(path, 'expects nothing');
  return o;
};

const WORDS = ['nennt', 'nenntNicht'] as const;
const checkWords = (d: Decoder, o: Raw, path: string) => {
  for (const key of WORDS) if (o[key] !== undefined) list(d, o[key], `${path}.${key}`);
};
const words = (d: Decoder, value: unknown, path: string) => {
  if (value === true) return true;
  const o = filledObject(d, value, path, WORDS);
  if (o) checkWords(d, o, path);
  return o;
};

function range(d: Decoder, value: unknown, path: string): VersionRange | undefined {
  const o = d.object(value, path, ['ab', 'bis']);
  const ab = o && d.string(o.ab, `${path}.ab`, SEMVER);
  if (!o || ab === undefined) return undefined;
  if (o.bis === undefined) return { ab };
  const bis = d.string(o.bis, `${path}.bis`, SEMVER);
  if (bis === undefined) return undefined;
  return compareVersions(ab, bis) > 0 ? d.report(path, 'ends before it begins') : { ab, bis };
}

function origin(d: Decoder, value: unknown, path: string): Origin | undefined {
  const o = filledObject(d, value, path, ['beispiel', 'stelle', 'befund', 'grundlage']);
  if (!o) return undefined;
  for (const [key, text] of Object.entries(o)) {
    d.string(text, `${path}.${key}`, key === 'befund' ? DAY : undefined);
  }
  if ((o.beispiel === undefined) !== (o.stelle === undefined)) {
    d.report(path, 'an example needs its document (beispiel) and its place (stelle)');
  }
  return o;
}

function handOver(d: Decoder, value: unknown, path: string, local: boolean) {
  const o = d.object(value, path, ['angaben', 'schreibt', 'schreibtNicht', ...WORDS]);
  if (!o) return;
  const keys = ['mandantennummer', 'mitarbeiternummer', 'mode', 'inputs'];
  const entries = d.object(o.angaben, `${path}.angaben`, keys);
  for (const [key, entry] of Object.entries(entries ?? {})) {
    const at = `${path}.angaben.${key}`;
    if (key === 'inputs') d.record(entry, at, FIELD, (v, p) => d.string(v, p));
    else if (key === 'mode') d.literal(entry, at, ['neu', 'vorhanden']);
    else d.string(entry, at);
  }
  if (Object.keys(o).length < 2) d.report(path, 'expects nothing');
  checkWords(d, o, path);
  if (o.schreibtNicht !== undefined) {
    d.array(o.schreibtNicht, `${path}.schreibtNicht`, (v, p) => d.string(v, p), 1);
  }
  if (o.schreibt === undefined) return;
  d.array(
    o.schreibt,
    `${path}.schreibt`,
    (v, p) => {
      const row = d.object(v, p, ['wert', 'maske', 'feld']);
      if (!row) return undefined;
      for (const key of ['wert', ...Object.keys(row)]) d.string(row[key], `${p}.${key}`);
      // The names of the program's masks and fields never go into the public repo.
      if (!local && Object.keys(row).length > 1) d.report(p, 'maske and feld only in *.local.json');
      return row;
    },
    1,
  );
}

const WANTED_KEYS = [
  'vorschlaege',
  'begruendung',
  'selten',
  'hinweise',
  'keineHinweise',
  'ausschluesse',
  'fehlend',
  'nichtFehlend',
  'gefragt',
  'nichtGefragt',
  'abgelehnt',
  'widersprueche',
  'lohnuebergabe',
] as const satisfies readonly (keyof Wanted)[];

function wanted(d: Decoder, value: unknown, path: string, local: boolean): Wanted | undefined {
  const o = filledObject(d, value, path, WANTED_KEYS);
  if (!o) return undefined;
  const at = (key: keyof Wanted) => `${path}.${key}`;
  const notEmpty = (key: keyof Wanted) => {
    const part = o[key];
    if (isPlainObject(part) && Object.keys(part).length === 0) d.report(at(key), 'expects nothing');
  };
  if (o.vorschlaege !== undefined) {
    notEmpty('vorschlaege');
    d.record(o.vorschlaege, at('vorschlaege'), FIELD, (v, p) => {
      const proposal = filledObject(d, v, p, ['wert', 'stand', 'pruefen', ...WORDS]);
      if (!proposal) return undefined;
      const wert = proposal.wert === undefined ? undefined : d.string(proposal.wert, `${p}.wert`);
      if (wert !== undefined && /^\?+$/.test(wert)) d.report(`${p}.wert`, 'leaves everything open');
      if (proposal.pruefen !== undefined) d.boolean(proposal.pruefen, `${p}.pruefen`);
      if (proposal.stand !== undefined) {
        d.literal(proposal.stand, `${p}.stand`, [...Object.keys(NO_VALUE), OPEN]);
        const checked = proposal.stand !== OPEN && proposal.pruefen !== undefined;
        if (proposal.wert !== undefined || checked) {
          d.report(p, 'stand says that there is no value');
        }
      }
      checkWords(d, proposal, p);
      return proposal;
    });
  }
  if (o.begruendung !== undefined) {
    if (words(d, o.begruendung, at('begruendung')) === true) {
      d.report(at('begruendung'), 'expected an object');
    }
  }
  if (o.selten !== undefined) d.boolean(o.selten, at('selten'));
  if (o.hinweise !== undefined) {
    notEmpty('hinweise');
    d.record(o.hinweise, at('hinweise'), HINT, (v, p) => words(d, v, p));
  }
  if (o.keineHinweise !== undefined) {
    list(d, o.keineHinweise, at('keineHinweise'), new RegExp(`${HINT.source}|^\\*$`));
  }
  if (o.ausschluesse !== undefined) {
    d.record(o.ausschluesse, at('ausschluesse'), FIELD, (v, p) => words(d, v, p));
  }
  for (const key of ['fehlend', 'nichtFehlend', 'gefragt', 'nichtGefragt'] as const) {
    if (o[key] !== undefined) list(d, o[key], at(key), FIELD);
  }
  if (o.abgelehnt !== undefined) {
    notEmpty('abgelehnt');
    d.record(o.abgelehnt, at('abgelehnt'), FIELD, (v, p) => d.string(v, p));
  }
  if (o.widersprueche !== undefined) {
    list(d, o.widersprueche, at('widersprueche'), undefined, 0);
  }
  if (o.lohnuebergabe !== undefined) {
    handOver(d, o.lohnuebergabe, at('lohnuebergabe'), local);
  }
  return o;
}

interface Base {
  rolle: string;
  antworten: CaseAnswers;
}

/** The answers of one role: those of a base (`wie`), changed (`antworten`) and left out (`ohne`). */
function answers(
  d: Decoder,
  o: Raw,
  path: string,
  role: string,
  bases: ReadonlyMap<string, Base>,
  used: Set<string>,
): CaseAnswers {
  const own = d.record(o.antworten ?? {}, `${path}.antworten`, FIELD, (v) => v) ?? {};
  const without = o.ohne === undefined ? [] : (list(d, o.ohne, `${path}.ohne`, FIELD) ?? []);
  const name = o.wie === undefined ? undefined : d.string(o.wie, `${path}.wie`);
  const base = name === undefined ? undefined : bases.get(name);
  if (name !== undefined) {
    used.add(name);
    if (!base) d.report(`${path}.wie`, `no earlier base "${name}"`);
    else if (base.rolle !== role) d.report(`${path}.wie`, `"${name}" is a base of ${base.rolle}`);
  }
  const from = base?.antworten ?? {};
  for (const id of without) {
    if (!Object.hasOwn(from, id)) d.report(`${path}.ohne`, `the base has no answer "${id}"`);
  }
  for (const [id, value] of Object.entries(own)) {
    if (Object.hasOwn(from, id) && JSON.stringify(from[id]) === JSON.stringify(value)) {
      d.report(`${path}.antworten.${id}`, 'the base already says so');
    }
  }
  const kept = Object.entries(from).filter(([id]) => !without.includes(id));
  return { ...Object.fromEntries(kept), ...own };
}

const CASE_KEYS = [
  'id',
  'titel',
  'herkunft',
  'sachverhalt',
  'fassungen',
  'tag',
  'reihenfolge',
  'antworten',
  'erwartet',
  'frueher',
];

/**
 * The cases of one file, with every problem of its form. `local`: a gitignored *.local.json, which
 * alone may name masks and fields of the payroll program.
 */
export function decodeCases(raw: unknown, local = false): { faelle: Fall[]; issues: string[] } {
  const d = new Decoder();
  const faelle: Fall[] = [];
  const file = d.object(raw, '$', ['titel', 'herkunft', 'fassungen', 'vorlagen', 'faelle']);
  if (file) {
    d.string(file.titel, '$.titel');
    const bases = new Map<string, Base>();
    const used = new Set<string>();
    for (const [name, value] of Object.entries((file.vorlagen ?? {}) as Raw)) {
      const path = `$.vorlagen.${name}`;
      const o = d.object(value, path, ['rolle', 'wie', 'antworten', 'ohne']);
      const rolle = o && d.string(o.rolle, `${path}.rolle`, FIELD);
      if (!o || rolle === undefined) continue;
      bases.set(name, { rolle, antworten: answers(d, o, path, rolle, bases, used) });
    }
    const herkunft =
      file.herkunft === undefined ? undefined : origin(d, file.herkunft, '$.herkunft');
    const fassungen =
      file.fassungen === undefined ? undefined : range(d, file.fassungen, '$.fassungen');
    d.array(
      file.faelle,
      '$.faelle',
      (value, index) => {
        // Named by its id wherever it has one.
        const path = isPlainObject(value) && typeof value.id === 'string' ? value.id : index;
        const o = d.object(value, path, CASE_KEYS);
        if (!o) return undefined;
        const id = d.string(o.id, `${path}.id`, CASE_ID);
        const titel = d.string(o.titel, `${path}.titel`);
        const sachverhalt = d.string(o.sachverhalt, `${path}.sachverhalt`);
        const from =
          o.herkunft === undefined ? herkunft : origin(d, o.herkunft, `${path}.herkunft`);
        if (!from) d.report(`${path}.herkunft`, 'missing, here or at the top of the file');
        const versions =
          o.fassungen === undefined ? fassungen : range(d, o.fassungen, `${path}.fassungen`);
        if (!versions) d.report(`${path}.fassungen`, 'missing, here or at the top of the file');
        const tag = o.tag === undefined ? undefined : d.string(o.tag, `${path}.tag`, DAY);
        const roles = d.record(o.antworten, `${path}.antworten`, FIELD, (v, p) => {
          const part = d.object(v, p, ['wie', 'antworten', 'ohne']);
          const role = p.slice(p.lastIndexOf('.') + 1);
          return part && answers(d, part, p, role, bases, used);
        });
        const order =
          o.reihenfolge === undefined
            ? undefined
            : list(d, o.reihenfolge, `${path}.reihenfolge`, FIELD);
        if (order && roles && [...order].sort().join() !== Object.keys(roles).sort().join()) {
          d.report(`${path}.reihenfolge`, 'names other roles than antworten');
        }
        const erwartet = wanted(d, o.erwartet, `${path}.erwartet`, local);
        const frueher =
          o.frueher === undefined
            ? []
            : (d.array(
                o.frueher,
                `${path}.frueher`,
                (v, p) => {
                  const old = d.object(v, p, ['fassungen', 'fehler', 'erwartet']);
                  if (!old) return undefined;
                  const span = range(d, old.fassungen, `${p}.fassungen`);
                  const fehler = d.string(old.fehler, `${p}.fehler`);
                  const result = wanted(d, old.erwartet, `${p}.erwartet`, local);
                  return span && fehler !== undefined && result
                    ? { fassungen: span, fehler, erwartet: result }
                    : undefined;
                },
                1,
              ) ?? []);
        if (!id || !titel || !sachverhalt || !from || !versions || !roles || !erwartet) return o;
        faelle.push({
          id,
          titel,
          herkunft: from,
          sachverhalt,
          fassungen: versions,
          ...(tag === undefined ? {} : { tag }),
          ...(order === undefined ? {} : { reihenfolge: order }),
          antworten: roles,
          erwartet,
          frueher,
        });
        return o;
      },
      1,
    );
    for (const name of bases.keys()) {
      if (!used.has(name)) d.report(`$.vorlagen.${name}`, 'no case starts from it');
    }
  }
  return { faelle, issues: d.issues.map(({ path, message }) => `${path}: ${message}`) };
}
