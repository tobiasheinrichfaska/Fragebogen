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

/** A form with a version next to it: "Sofortmeldung 1.1.0", "Personalfragebogen draft **1.4.0**". */
const NAMED = new RegExp(
  `(${NAMES})(?:es|s)?(?:-Entwurf)?( draft| Entwurf)?,? \\(?\\*{0,2}(\\d+\\.\\d+\\.\\d+)\\*{0,2}\\)?`,
  'g',
);
const PUBLISHED = 'published|in production|production|veröffentlicht|produktiv|in Produktion';
const NEWEST = 'newest|neueste[nrs]?|latest';
const before = (words: string) =>
  new RegExp(
    `(?:^|[^\\p{L}])(?:${words})(?: (?:as|als|version|Fassung|is|ist|der|of|the))* $`,
    'iu',
  );
const behind = (words: string) =>
  new RegExp(
    `^(?: (?:is|ist)(?: (?:now|the|jetzt|die))*| \\((?:[^)]*[ ,(])?| ?[–-] )? ?(?:${words})(?![\\p{L}])`,
    'iu',
  );
const SAYS = {
  draft: [before('drafts?|Entwurf|Entwürfe'), behind('(?:a |ein )?(?:draft|Entwurf)')],
  published: [before(PUBLISHED), behind(PUBLISHED)],
  newest: [before(`(?:${NEWEST})(?: (?:published|veröffentlichte))?`), behind(NEWEST)],
} as const;

/**
 * The claims of one paragraph or table row about single versions: that one is a draft, published or
 * the newest. `read`: how many were understood; `wrong`: those that do not hold. History
 * ("drafted 2026-11-05", "was published") is prose the patterns do not reach.
 */
export function claims(
  text: string,
  published: Versions,
  drafts: Versions,
): { read: number; wrong: string[] } {
  const wrong: string[] = [];
  let read = 0;
  const check = (claim: string, holds: boolean, why: string) => {
    read++;
    if (!holds) wrong.push(`„${claim}“: ${why}`);
  };
  const has = (versions: Versions, form: string, version: string) =>
    versions.get(form)?.includes(version) === true;
  const newest = (form: string) => published.get(form)?.at(-1);

  for (const m of text.matchAll(NAMED)) {
    const [claim, name = '', infix, version = ''] = m;
    const form = formOf(name);
    const front = text.slice(0, m.index);
    const back = text.slice(m.index + claim.length);
    const says = (what: keyof typeof SAYS) => SAYS[what][0].test(front) || SAYS[what][1].test(back);
    const shown = `${front.slice(-20)}${claim}${back.slice(0, 25)}`;
    if (infix !== undefined || says('draft')) {
      check(shown, has(drafts, form, version), 'no such draft in form-drafts/');
    }
    if (says('published')) check(shown, has(published, form, version), 'not in forms/');
    if (says('newest')) {
      check(shown, newest(form) === version, `the newest published is ${newest(form) ?? 'none'}`);
    }
  }
  // Without the form next to it: "published 1.3.0" must exist for some form.
  for (const m of text.matchAll(/(?:published|in production)(?: as)? \*{0,2}(\d+\.\d+\.\d+)/g)) {
    const version = m[1] ?? '';
    const some = [...published.keys()].some((form) => has(published, form, version));
    check(m[0], some, 'not in forms/');
  }
  // "newest": the version named next to it must be the last one of the form the text is about.
  for (const m of text.matchAll(
    /(\d+\.\d+\.\d+)(?:(?!\d+\.\d+\.\d+)[^.;|()])*?\bnewest\b(?! version of every)/g,
  )) {
    const [claim, version = ''] = m;
    const named = [...text.slice(0, m.index).matchAll(new RegExp(NAMES, 'g'))].at(-1)?.[0];
    if (named === undefined) continue;
    const last = newest(formOf(named));
    check(`${named} … ${claim}`, last === version, `the newest published is ${last ?? 'none'}`);
  }
  return { read, wrong };
}
