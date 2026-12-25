// Versions that documents call published, draft or newest, against forms/ and form-drafts/.

/** Version numbers per form id, ascending. */
export type Versions = ReadonlyMap<string, readonly string[]>;

export const compare = (a: string, b: string) =>
  a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

export function versionsOf(files: readonly string[], folder: string): Versions {
  const map = new Map<string, string[]>();
  for (const file of files) {
    const match = new RegExp(`^${folder}/([^/]+)/(\\d+\\.\\d+\\.\\d+)\\.json$`).exec(file);
    if (match) map.set(match[1] ?? '', [...(map.get(match[1] ?? '') ?? []), match[2] ?? '']);
  }
  for (const list of map.values()) list.sort(compare);
  return map;
}

/** How the documents name each form. */
export const FORM_NAMES: Readonly<Record<string, RegExp>> = {
  personalfragebogen: /Personalfragebogen/,
  sofortmeldung: /Sofortmeldung/,
  'sepa-mandat': /SEPA-Mandat|SEPA-Basislastschriftmandat/,
  steuerfreigabe: /Zustimmung|Steuerfreigabe/,
  dienstwagen: /Dienstwagen/,
  austritt: /Austritt/,
  eigenbeleg: /Eigenbeleg/,
  lohnmeldung: /Monatsmeldung|Lohnmeldung/,
};

const NAMES = Object.values(FORM_NAMES)
  .map((r) => r.source)
  .join('|');
const formOf = (name: string) =>
  Object.keys(FORM_NAMES).find((id) => FORM_NAMES[id]?.test(name)) ?? '';

/** The listed versions of a directory row: "`id/0.2.0.json` … `0.3.0`" or "`id`, `id` 0.1.0". */
export function listedPublished(row: string): string[] {
  let form = '';
  const out: string[] = [];
  for (const [, name = ''] of row.matchAll(/`([^`]+)`/g)) {
    const full = /^([a-z-]+)\/(\d+\.\d+\.\d+)\.json$/.exec(name);
    if (full) {
      form = full[1] ?? '';
      out.push(`${form} ${full[2] ?? ''}`);
    } else if (/^\d+\.\d+\.\d+$/.test(name) && form !== '') out.push(`${form} ${name}`);
  }
  return out;
}

export function listedDrafts(row: string): string[] {
  const list = /\(([^)]*)\)/.exec(row)?.[1] ?? '';
  const out: string[] = [];
  let waiting: string[] = [];
  for (const [, name, version] of list.matchAll(/`([a-z-]+)`|(\d+\.\d+\.\d+)/g)) {
    if (name !== undefined) waiting.push(name);
    else {
      out.push(...waiting.map((id) => `${id} ${version ?? ''}`));
      waiting = [];
    }
  }
  return out.concat(waiting.map((id) => `${id} (no version)`));
}

/**
 * The claims of one paragraph or table row about single versions: "<form> draft <v>",
 * "<form> <v> … in production|published", "<v>: newest". History ("drafted", "was") is prose the
 * pattern does not reach.
 */
export function claims(text: string, published: Versions, drafts: Versions): string[] {
  const out: string[] = [];
  const has = (versions: Versions, form: string, version: string) =>
    versions.get(form)?.includes(version) === true;
  const newest = (form: string) => published.get(form)?.at(-1);
  const say = (claim: string, why: string) => out.push(`„${claim}“: ${why}`);

  for (const m of text.matchAll(
    new RegExp(`(${NAMES})(?:es)? (draft|Entwurf) (\\d+\\.\\d+\\.\\d+)`, 'g'),
  )) {
    const [claim, name = '', , version = ''] = m;
    if (!has(drafts, formOf(name), version)) say(claim, 'no such draft in form-drafts/');
  }
  for (const m of text.matchAll(
    new RegExp(
      `(${NAMES})(?: draft)? (\\d+\\.\\d+\\.\\d+)\\*{0,2} \\((?:production|published|in production)`,
      'g',
    ),
  )) {
    const [claim, name = '', version = ''] = m;
    if (!has(published, formOf(name), version)) say(claim, 'not in forms/');
  }
  for (const m of text.matchAll(
    new RegExp(`(?:published|in production)(?: as)? (?:(${NAMES}) )?(\\d+\\.\\d+\\.\\d+)`, 'g'),
  )) {
    const [claim, name, version = ''] = m;
    const forms = name === undefined ? [...published.keys()] : [formOf(name)];
    if (!forms.some((form) => has(published, form, version))) say(claim, 'not in forms/');
  }
  // "newest": the version named next to it must be the last one of the form the text is about.
  for (const m of text.matchAll(
    /(\d+\.\d+\.\d+)(?:(?!\d+\.\d+\.\d+)[^.;|()])*?\bnewest\b(?! version of every)/g,
  )) {
    const [claim, version = ''] = m;
    const before = text.slice(0, m.index);
    const named = [...before.matchAll(new RegExp(NAMES, 'g'))].at(-1)?.[0];
    if (named === undefined) continue;
    const last = newest(formOf(named));
    if (last !== version) say(`${named} … ${claim}`, `the newest published is ${last ?? 'none'}`);
  }
  return out;
}
