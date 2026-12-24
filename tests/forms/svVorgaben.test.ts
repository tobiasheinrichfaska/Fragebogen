// SV assessment against the official examples (Tobias 2026-11-02: "prüfe, ob es Vorgabewerte gibt,
// nach denen eine SV-Beurteilung abzulaufen hat (mit Beispielkombinationen), und erstelle auf deren
// Basis Testfälle für automatisierte Tests der Einstufung der BGRS und PGRS"; "möglichst viele Fälle
// und möglichst viele Tests"). Five parts:
// 1. the cases of tests/fixtures/sv-vorgaben/*.json (Geringfügigkeits-Richtlinien, Rundschreiben,
//    DEÜV, further sources) — each with source, facts, expected Personengruppe, Beitragsgruppen and
//    Übergangsbereich — checked in themselves and through the engine;
// 2. variations of the official cases whose outcome the law fixes (RV exemption, private KV) or that
//    must not change anything (hourly wage with the same expected month);
// 3. limits of 2026 to the cent;
// 4. cases from the audits of December 2026, each with its reason above it: converted pay (bAV), a
//    one-off payment in a job of less than twelve months, two short-term jobs subject to insurance,
//    gaps that left a proposal without a check (Werkstudent, further Minijob that lifts the main job
//    above the JAEG, voluntary internship without pay);
// 5. docs/sv-vorgaben/: every case with its source, expectation and the app's proposal.
// Fictitious persons. Not legal advice.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANLAGE_16 } from '../support/anlage16';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import {
  actual,
  assess,
  DIGITS,
  expectedBgr,
  masked,
  shownValue,
  svForm,
  wanted,
  type Answers,
  type Aspect,
  type Assessment,
  type Expected,
} from '../support/svCase';

const FIXTURE_DIR = fileURLToPath(new URL('../fixtures/sv-vorgaben/', import.meta.url));
const PROOF = ['am Original geprüft', 'abgeleitet', 'nicht verifiziert'] as const;

interface Case {
  file: string;
  id: string;
  titel: string;
  quelle: { dokument: string; fundstelle: string; kurz: string; url?: string };
  sachverhalt: string;
  pruefstatus: Record<string, string>;
  erwartet: Expected;
  person: Answers;
  arbeitgeber: Answers;
  nichtAbbildbar?: string;
  angepasst?: string;
  hinweis?: string;
}

const FILES = readdirSync(FIXTURE_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();
const CASES: Case[] = FILES.flatMap((file) => {
  const raw = readJson(join(FIXTURE_DIR, file)) as { faelle: Omit<Case, 'file'>[] };
  return raw.faelle.map((c) => ({ ...c, file }));
});
const MAPPABLE = CASES.filter((c) => c.nichtAbbildbar === undefined);
const RESULTS = new Map(CASES.map((c) => [c.id, assess(c.person, c.arbeitgeber)] as const));
const resultOf = (c: Case): Assessment => {
  const found = RESULTS.get(c.id);
  if (!found) throw new Error(c.id);
  return found;
};

interface Deviation {
  /** What the app proposes today. */
  app: Partial<Record<Aspect, string>>;
  gruppe: keyof typeof GROUPS;
}

// Why the app differs from an official example; open for Tobias' decision (2026-11-02). A fix of
// the definition makes the test fail until the entry is removed here.
const GROUPS = {
  A: 'Kurzfristige Aushilfe: Zeitgrenzen, Regelmäßigkeit und Vorbeschäftigungen wirken nicht auf den Vorschlag',
  B: 'Berufsmäßigkeit: Entgelte anderer kurzfristiger Beschäftigungen werden nicht mitgerechnet',
  C: 'Werkstudenten und freiwillige Praktika: 20-Stunden-Grenze und Vorrang von 109/110 fehlen',
  D: 'Versorgungswerk im Minijob: Minijob-Regel der RV steht vor der Versorgungswerk-Regel',
  E: 'JAEG bei mehreren Beschäftigungen: erster Minijob wird mitgezählt, KV im zweiten Minijob',
  F: 'Summe für den Übergangsbereich: zählt nicht nur versicherungspflichtige Entgelte, Ausschlüsse fehlen',
  G: 'Entgeltumwandlung senkt das Entgelt für die Minijob-Grenze nicht',
  H: 'Ausbildung oder Praktikum ohne Arbeitsentgelt: keine Antwort „ohne Entgelt“',
  I: 'Eingang des Befreiungsantrags nach dem Beginnmonat verschiebt die Befreiung nicht',
  K: 'Studierende in einer als Minijob oder versicherungspflichtig gewählten Beschäftigung: Werkstudentenprivileg nicht geprüft (Wochenstunden nur bei „Werkstudent“ gefragt)',
} as const;

const KNOWN_DEVIATIONS: Record<string, Deviation> = {};

/** The aspects in which the app differs from the expectation, with the app's value. */
function deviationsOf(c: Case): Partial<Record<Aspect, string>> {
  const app = actual(resultOf(c));
  const expected = wanted(c.erwartet);
  const found: Partial<Record<Aspect, string>> = {};
  if (app.pgr !== expected.pgr) found.pgr = app.pgr;
  if (masked(app.bgr, expected.bgr ?? '') !== expected.bgr) found.bgr = app.bgr;
  if (expected.uebergang !== undefined && app.uebergang !== expected.uebergang) {
    found.uebergang = app.uebergang;
  }
  return found;
}

describe('the official cases themselves', () => {
  it('come from at least one file and have unique ids', () => {
    expect(FILES.length).toBeGreaterThan(0);
    const ids = CASES.map((c) => c.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it.each(CASES.map((c) => [c.id, c] as const))('%s: names its source and facts', (_id, c) => {
    expect(c.titel.length).toBeGreaterThan(0);
    expect(c.sachverhalt.length).toBeGreaterThan(20);
    expect(c.quelle.dokument.length).toBeGreaterThan(0);
    expect(c.quelle.fundstelle.length).toBeGreaterThan(0);
    expect(c.quelle.kurz.length).toBeGreaterThan(0);
    for (const key of ['sachverhalt', 'pgr', 'bgr']) {
      expect(PROOF, `pruefstatus.${key}`).toContain(c.pruefstatus[key]);
    }
    for (const status of Object.values(c.pruefstatus)) expect(PROOF).toContain(status);
  });

  it.each(CASES.map((c) => [c.id, c] as const))(
    '%s: expects keys DEÜV Anlage 16 allows',
    (_id, c) => {
      const { pgr, bgr, uebergangsbereich, unsicher = [], spaeter = [] } = c.erwartet;
      expect(pgr).toMatch(/^\d{3}$/);
      expect(bgr).toMatch(/^\d{4}$/);
      if (uebergangsbereich !== undefined) expect(['0', '1']).toContain(uebergangsbereich);
      for (const item of unsicher) expect([...DIGITS, 'uebergangsbereich']).toContain(item);
      // 209 (household Minijob) and 118 (unständig) are not in the app's table; such cases are
      // excluded and not mappable anyway.
      for (const [gruppe, digits] of [[pgr, bgr], ...spaeter.map((s) => [s.pgr, s.bgr])]) {
        if (c.nichtAbbildbar !== undefined && ANLAGE_16[gruppe ?? ''] === undefined) continue;
        const allowed = ANLAGE_16[gruppe ?? ''];
        expect(allowed, `Personengruppe ${gruppe ?? ''}`).toBeDefined();
        [...(digits ?? '')].forEach((digit, i) => {
          expect(allowed?.[i], `${DIGITS[i] ?? ''} ${digit} bei ${gruppe ?? ''}`).toContain(digit);
        });
      }
    },
  );

  it.each(CASES.map((c) => [c.id, c] as const))(
    '%s: answers only with fields of the right role',
    (_id, c) => {
      const fields = new Map(
        svForm.definition.sections.flatMap((s) => s.fields).map((f) => [f.id, f.role] as const),
      );
      for (const [role, answers] of [
        ['person', c.person],
        ['arbeitgeber', c.arbeitgeber],
      ] as const) {
        for (const id of Object.keys(answers)) expect(fields.get(id), id).toBe(role);
      }
    },
  );

  it('records every known deviation for an existing, mappable case', () => {
    const ids = new Set(MAPPABLE.map((c) => c.id));
    expect(Object.keys(KNOWN_DEVIATIONS).filter((id) => !ids.has(id))).toEqual([]);
  });

  // A household Minijob (GFR-29) and an unständige Beschäftigung (BA-01) are excluded, not guessed.
  it.each(['GFR-29', 'BA-01'])('%s: a special case is excluded, not guessed', (id) => {
    const c = CASES.find((x) => x.id === id);
    expect(c?.nichtAbbildbar).toBeDefined();
    if (!c) return;
    const r = resultOf(c);
    expect([r.pgr?.status, r.bgr?.status]).toEqual(['excluded', 'excluded']);
  });
});

describe('the app on the official cases', () => {
  const cases = MAPPABLE.map((c) => [c.id, c.titel, c] as const);

  it.each(cases)('%s (%s): proposes Personengruppe and Beitragsgruppen', (_id, _t, c) => {
    const r = resultOf(c);
    expect(r.pgr?.status, r.pgr?.reason).toBe('proposed');
    expect(r.bgr?.status, r.bgr?.reason).toBe('proposed');
  });

  // An answer the form does not ask would silently leave the case incomplete.
  it.each(cases)('%s (%s): the form asks every answer of the case', (_id, _t, c) => {
    expect(resultOf(c).skipped).toEqual([]);
  });

  for (const [aspect, label] of [
    ['pgr', 'Personengruppe'],
    ['bgr', 'Beitragsgruppen'],
    ['uebergang', 'Übergangsbereich'],
  ] as const) {
    const withAspect = cases.filter(([, , c]) => wanted(c.erwartet)[aspect] !== undefined);
    it.each(withAspect)(`%s (%s): ${label} as in the source`, (id, _t, c) => {
      const known = KNOWN_DEVIATIONS[id]?.app[aspect];
      const app = actual(resultOf(c))[aspect];
      if (known === undefined) {
        const expected = wanted(c.erwartet)[aspect] ?? '';
        expect(aspect === 'bgr' ? masked(app, expected) : app).toBe(expected);
      } else {
        // Known and open: the app must still say exactly this, so any change is noticed.
        expect(app).toBe(known);
      }
    });
  }

  it.each(CASES.map((c) => [c.id, c] as const))(
    '%s: the app proposes keys DEÜV Anlage 16 allows',
    (_id, c) => {
      const { pgr, bgr } = actual(resultOf(c));
      if (pgr === '–' || bgr.includes('?')) return;
      const allowed = ANLAGE_16[pgr];
      expect(allowed, `Personengruppe ${pgr}`).toBeDefined();
      [...bgr].forEach((digit, i) => {
        expect(allowed?.[i], `${DIGITS[i] ?? ''} ${digit} bei ${pgr}`).toContain(digit);
      });
    },
  );

  it('lists exactly the known deviations', () => {
    const found = Object.fromEntries(
      MAPPABLE.flatMap((c) => {
        const d = deviationsOf(c);
        return Object.keys(d).length === 0 ? [] : [[c.id, d] as const];
      }),
    );
    expect(found).toEqual(
      Object.fromEntries(Object.entries(KNOWN_DEVIATIONS).map(([id, d]) => [id, d.app])),
    );
  });
});

// Variations of the official cases. "fixed by law": the source case matches and the law fixes how one
// answer changes the outcome. "no effect": the answer must not change the app's proposal at all.
interface Variation {
  id: string;
  label: string;
  source: string;
  applies: (c: Case) => boolean;
  person?: (p: Answers) => Answers;
  employer?: (e: Answers) => Answers;
  /** The new expectation from the official one; without it the app's own result must stay. */
  expected?: (e: Expected) => Expected;
}

const withDigit = (bgr: string, index: number, digit: string) =>
  [...bgr].map((d, i) => (i === index ? digit : d)).join('');
const matches = (c: Case) => Object.keys(deviationsOf(c)).length === 0;
const minijob = (c: Case) =>
  c.erwartet.pgr === '109' && c.erwartet.spaeter === undefined && matches(c);
// A Minijob without any contribution (private KV, Versorgungswerk) is reported with 190 (GfR 2026 D 1).
const minijobOnlyAccidentInsured = (c: Case) =>
  c.erwartet.pgr === '190' &&
  c.arbeitgeber.agBeschaeftigungsart === 'minijob' &&
  c.erwartet.spaeter === undefined &&
  matches(c);

const VARIATIONS: Variation[] = [
  {
    id: 'rvBefreit',
    label: 'Minijob: Befreiung von der RV beantragt',
    source: '§ 6 Abs. 1b SGB VI; GfR 2026 Bsp. 2',
    applies: (c) =>
      minijob(c) && c.erwartet.bgr[1] === '1' && c.person.rvBefreiungWunsch === 'nein',
    person: (p) => ({ ...p, rvBefreiungWunsch: 'ja' }),
    expected: (e) => ({ ...e, bgr: withDigit(e.bgr, 1, '5') }),
  },
  {
    id: 'rvPflichtig',
    label: 'Minijob: keine Befreiung von der RV beantragt',
    source: '§ 5 Abs. 2 S. 2, § 6 Abs. 1b SGB VI; GfR 2026 Bsp. 2',
    applies: (c) => minijob(c) && c.erwartet.bgr[1] === '5' && c.person.rvBefreiungWunsch === 'ja',
    person: (p) => ({ ...p, rvBefreiungWunsch: 'nein' }),
    expected: (e) => ({ ...e, bgr: withDigit(e.bgr, 1, '1') }),
  },
  {
    id: 'privat',
    label: 'Minijob: privat statt gesetzlich krankenversichert',
    source:
      '§ 249b SGB V (Pauschalbeitrag nur für gesetzlich Versicherte); GfR 2026 Bsp. 28; ohne jeden Beitrag 190 (GfR 2026 D 1)',
    applies: (c) =>
      minijob(c) && c.erwartet.bgr[0] === '6' && c.person.krankenversicherung === 'gesetzlich',
    person: (p) => ({ ...p, krankenversicherung: 'privat' }),
    expected: (e) => {
      const bgr = withDigit(e.bgr, 0, '0');
      return { ...e, bgr, ...(bgr === '0000' ? { pgr: '190' } : {}) };
    },
  },
  {
    id: 'gesetzlich',
    label: 'Minijob: gesetzlich statt privat krankenversichert',
    source: '§ 249b SGB V; GfR 2026 Bsp. 22, 28, D 1',
    applies: (c) =>
      (minijob(c) || minijobOnlyAccidentInsured(c)) &&
      c.erwartet.bgr[0] === '0' &&
      c.person.krankenversicherung === 'privat',
    person: (p) => ({ ...p, krankenversicherung: 'gesetzlich' }),
    expected: (e) => ({ ...e, pgr: '109', bgr: withDigit(e.bgr, 0, '6') }),
  },
  {
    id: 'stundenlohn',
    label: 'Stundenlohn mit demselben erwarteten Monatsverdienst statt Monatsentgelt',
    source: '§ 14 SGB IV: es zählt das Arbeitsentgelt, nicht die Lohnform',
    applies: (c) =>
      c.nichtAbbildbar === undefined &&
      c.arbeitgeber.agEntgeltArt === 'monatsentgelt' &&
      typeof c.arbeitgeber.agMonatsentgelt === 'string',
    employer: (e) => {
      const { agMonatsentgelt, ...rest } = e;
      return {
        ...rest,
        agEntgeltArt: 'stundenlohn',
        agStundenlohn: '13.90',
        agErwartetMonat: agMonatsentgelt,
      };
    },
  },
];

const VARIANTS = VARIATIONS.flatMap((v) =>
  MAPPABLE.filter(v.applies).map((c) => {
    const person = v.person ? v.person(c.person) : c.person;
    const employer = v.employer ? v.employer(c.arbeitgeber) : c.arbeitgeber;
    return { variation: v, base: c, result: assess(person, employer) };
  }),
);

describe('variations of the official cases', () => {
  it('derives variants from the official cases for every variation', () => {
    for (const v of VARIATIONS) {
      expect(VARIANTS.filter((x) => x.variation === v).length, v.id).toBeGreaterThan(0);
    }
  });

  it.each(VARIANTS.map((x) => [x.base.id, x.variation.label, x] as const))(
    '%s · %s',
    (_id, _label, { variation, base, result }) => {
      const app = actual(result);
      if (variation.expected) {
        const e = variation.expected(base.erwartet);
        const pattern = expectedBgr(e);
        expect({ pgr: app.pgr, bgr: masked(app.bgr, pattern) }).toEqual({
          pgr: e.pgr,
          bgr: pattern,
        });
      } else {
        expect(app).toEqual(actual(resultOf(base)));
      }
    },
  );
});

// Limits of 2026 to the cent (SVBezGrV 2026, § 8 SGB IV: 603 €; § 20 SGB IV: 2.000 € and 325 €;
// § 6 SGB V: JAEG 77.400 €). Expectations derived from the wording ("nicht übersteigt").
const PERSON: Answers = {
  geburtsdatum: '1985-06-01',
  status: 'arbeitnehmer',
  grundsicherung: false,
  elternzeitAnderswo: false,
  bezugRente: false,
  weitereBeschaeftigung: false,
  krankenversicherung: 'gesetzlich',
};
const person = (art: string, more: Answers = {}): Answers => ({
  ...PERSON,
  artLautVereinbarung: art,
  ...(art === 'minijob' ? { rvBefreiungWunsch: 'nein' } : {}),
  ...more,
});
const employer = (art: string, pay: Answers, more: Answers = {}): Answers => ({
  agBeschaeftigungsbeginn: '2026-03-01',
  ...pay,
  agUeberJaeg: false,
  agBeschaeftigungsart: art,
  agBefristet: false,
  ...more,
});
const monthly = (betrag: string): Answers => ({
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: betrag,
});
const hourly = (erwartet: string): Answers => ({
  agEntgeltArt: 'stundenlohn',
  agStundenlohn: '13.90',
  agErwartetMonat: erwartet,
});
const azubi = (betrag: string): Answers => ({
  agEntgeltArt: 'ausbildungsverguetung',
  agAusbildungsverguetung: [
    { rowId: 'r1', avJahr: '1', avBetrag: betrag, avGueltigAb: '2026-03-01' },
  ],
});
const weihnachtsgeld = (betrag: string, anspruch: boolean): Answers => ({
  agEinmalzahlungen: [
    { rowId: 'r1', ezArt: 'weihnachtsgeld', ezBetrag: betrag, ezMonat: '11', ezAnspruch: anspruch },
  ],
});

interface Limit {
  label: string;
  source: string;
  person: Answers;
  employer: Answers;
  pgr: string;
  bgr: string;
  uebergang: string;
}

const befreiungEingang = (eingang: string): Answers => ({
  agUnterlagen: ['rvBefreiung'],
  agRvBefreiungEingang: eingang,
});

const aushilfe = (bis: string, tage: string): Answers => ({
  agBeschaeftigungsbeginn: '2026-06-01',
  agKurzfristigBis: bis,
  agKurzfristigArbeitstage: tage,
  agRahmenvereinbarung: false,
  agBefristet: true,
  agBefristetBis: bis,
});

const bav = (art: string, beitrag: string, zuschuss: string): Answers => ({
  agBav: art,
  agBavVertraege: [
    { rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag: beitrag, bavZuschuss: zuschuss },
  ],
});

const STUDENT: Answers = {
  geburtsdatum: '2003-03-01',
  bezugRente: false,
  weitereBeschaeftigung: false,
  krankenversicherung: 'gesetzlich',
  artLautVereinbarung: 'werkstudent',
  status: 'student',
  studienArt: 'vollzeit',
  hochschule: 'Beispiel-Hochschule',
  urlaubssemester: false,
  fachsemester: '3',
  ueber20hJahr: false,
};
const werkstudent = (stunden: string, more: Answers = {}): Answers =>
  employer('werkstudent', monthly('1200.00'), {
    agBeschaeftigungsbeginn: '2026-04-01',
    agNurSemesterferien: false,
    agVorlesungszeitStunden: stunden,
    ...more,
  });

const LIMITS: Limit[] = [
  {
    label: 'Werkstudent(in) 1.200 €, genau 20 Wochenstunden',
    source: 'RS Studenten und Praktikanten 2016, Tz. A 1.2.4 a; DEÜV Anlage 2 (106)',
    person: STUDENT,
    employer: werkstudent('20'),
    pgr: '106',
    bgr: '0100',
    uebergang: '1',
  },
  {
    label: 'Werkstudent(in) 1.200 €, 20,5 Wochenstunden, nicht am Wochenende oder abends',
    source: 'RS Studenten und Praktikanten 2016, Tz. A 1.2.4 a, Beispiel 4',
    person: STUDENT,
    employer: werkstudent('20.5', { agRandzeiten: false }),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'Werkstudent(in) 1.200 €, 25 Wochenstunden abends, 26 Wochen befristet',
    source: 'RS Studenten und Praktikanten 2016, Tz. A 1.2.4 a',
    person: STUDENT,
    employer: werkstudent('25', {
      agRandzeiten: true,
      agBefristet: true,
      agBefristetBis: '2026-09-29',
    }),
    pgr: '106',
    bgr: '0100',
    uebergang: '1',
  },
  {
    label: 'Werkstudent(in) 1.200 €, 25 Wochenstunden abends, 26 Wochen und ein Tag',
    source: 'RS Studenten und Praktikanten 2016, Tz. A 1.2.4 a, Beispiel 1',
    person: STUDENT,
    employer: werkstudent('25', {
      agRandzeiten: true,
      agBefristet: true,
      agBefristetBis: '2026-09-30',
    }),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'Werkstudent(in) 12 Wochenstunden für 600 € (Minijob geht vor)',
    source: 'RS Studenten und Praktikanten 2016, Tz. C 1; GfR 2026 C 2.2',
    person: STUDENT,
    employer: { ...werkstudent('12'), agMonatsentgelt: '600.00' },
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Werkstudent(in) in den Semesterferien, 01.08.–31.10. befristet (kurzfristig geht vor)',
    source: 'RS Studenten und Praktikanten 2016, Tz. A 1.2.4 c, C 1',
    person: STUDENT,
    employer: employer('werkstudent', monthly('2400.00'), {
      agBeschaeftigungsbeginn: '2026-08-01',
      agNurSemesterferien: true,
      agBefristet: true,
      agBefristetBis: '2026-10-31',
    }),
    pgr: '110',
    bgr: '0000',
    uebergang: '0',
  },
  {
    label: 'Minijob 720 € brutto, davon 120 € Entgeltumwandlung (GfR Bsp. 14)',
    source: '§ 14 Abs. 1 S. 2 SGB IV; § 1 Abs. 1 S. 1 Nr. 9 SvEV; GfR 2026 Bsp. 14',
    person: person('minijob'),
    employer: employer('minijob', monthly('720.00'), bav('umwandlung', '120.00', '0.00')),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Minijob 720 €, Beitrag 140 € davon 20 € Zuschuss des Arbeitgebers (120 € umgewandelt)',
    source: '§ 14 Abs. 1 S. 2 SGB IV; GfR 2026 Bsp. 14',
    person: person('minijob'),
    employer: employer('minijob', monthly('720.00'), bav('beides', '140.00', '20.00')),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: '„Minijob“ 720 €, die 120 € zahlt der Arbeitgeber zusätzlich (keine Umwandlung)',
    source: '§ 8 Abs. 1 Nr. 1 SGB IV (die Zuwendung mindert das Entgelt nicht)',
    person: person('minijob'),
    employer: employer('minijob', monthly('720.00'), bav('arbeitgeber', '120.00', '120.00')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: '950 € mit 400 € Umwandlung: beitragsfrei nur 338 € (4 % der BBG RV) – 612 € bleiben',
    source: '§ 14 Abs. 1 S. 2 SGB IV, § 1 Abs. 1 S. 1 Nr. 9 SvEV (BBG RV 2026: 8.450 € im Monat)',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('950.00'), bav('umwandlung', '400.00', '0.00')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: '940 € mit 338 € Umwandlung: genau 602 € – ein Minijob',
    source: '§ 14 Abs. 1 S. 2 SGB IV; § 8 Abs. 1 Nr. 1 SGB IV',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('940.00'), bav('umwandlung', '338.00', '0.00')),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Aushilfe 01.06.–31.08. (genau drei Monate), 78 Arbeitstage, 1.500 €',
    source: '§ 8 Abs. 1 Nr. 2 SGB IV; GfR 2026 B 2.3, 2.3.1',
    person: person('aushilfe'),
    employer: employer('kurzfristig', monthly('1500.00'), aushilfe('2026-08-31', '78')),
    pgr: '110',
    bgr: '0000',
    uebergang: '0',
  },
  {
    label: 'Aushilfe 01.06.–01.09. (drei Monate und ein Tag), 79 Arbeitstage, 1.500 €',
    source: '§ 8 Abs. 1 Nr. 2 SGB IV; GfR 2026 B 2.3, Bsp. 37',
    person: person('aushilfe'),
    employer: employer('kurzfristig', monthly('1500.00'), aushilfe('2026-09-01', '79')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'Aushilfe 01.06.–30.09., genau 70 Arbeitstage, 1.500 €',
    source: 'GfR 2026 B 2.3.1 (gleichwertige Alternativen), Bsp. 3b',
    person: person('aushilfe'),
    employer: employer('kurzfristig', monthly('1500.00'), aushilfe('2026-09-30', '70')),
    pgr: '110',
    bgr: '0000',
    uebergang: '0',
  },
  {
    label: 'Aushilfe 01.06.–30.09., 71 Arbeitstage, 1.500 €',
    source: 'GfR 2026 B 2.3.1',
    person: person('aushilfe'),
    employer: employer('kurzfristig', monthly('1500.00'), aushilfe('2026-09-30', '71')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'Aushilfe 01.06.–30.09., 71 Arbeitstage, 500 € (dann ein Minijob)',
    source: 'GfR 2026 B 2.3 („zu prüfen, ob eine geringfügig entlohnte Beschäftigung vorliegt“)',
    person: person('aushilfe'),
    employer: employer('kurzfristig', monthly('500.00'), aushilfe('2026-09-30', '71')),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Minijob ab 03.05., Befreiungsantrag am 05.05. eingegangen',
    source: '§ 6 Abs. 4 S. 2 SGB VI; GfR 2026 B 2.2.4.1, Bsp. 36a',
    person: person('minijob', { rvBefreiungWunsch: 'ja' }),
    employer: employer('minijob', monthly('600.00'), {
      agBeschaeftigungsbeginn: '2026-05-03',
      ...befreiungEingang('2026-05-05'),
    }),
    pgr: '109',
    bgr: '6500',
    uebergang: '0',
  },
  {
    label: 'Minijob ab 03.05., Befreiungsantrag am 31.05. eingegangen',
    source: '§ 6 Abs. 4 S. 2 SGB VI; GfR 2026 B 2.2.4.1',
    person: person('minijob', { rvBefreiungWunsch: 'ja' }),
    employer: employer('minijob', monthly('600.00'), {
      agBeschaeftigungsbeginn: '2026-05-03',
      ...befreiungEingang('2026-05-31'),
    }),
    pgr: '109',
    bgr: '6500',
    uebergang: '0',
  },
  {
    label: 'Minijob ab 03.05., Befreiungsantrag am 01.06. eingegangen (erst ab Juni befreit)',
    source: '§ 6 Abs. 4 S. 2 SGB VI; GfR 2026 B 2.2.4.1, Bsp. 36b',
    person: person('minijob', { rvBefreiungWunsch: 'ja' }),
    employer: employer('minijob', monthly('600.00'), {
      agBeschaeftigungsbeginn: '2026-05-03',
      ...befreiungEingang('2026-06-01'),
    }),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Minijob ab 03.05., Befreiungsantrag schon vor Beginn (20.04.) eingegangen',
    source: '§ 6 Abs. 4 S. 2 SGB VI („frühestens ab Beschäftigungsbeginn“)',
    person: person('minijob', { rvBefreiungWunsch: 'ja' }),
    employer: employer('minijob', monthly('600.00'), {
      agBeschaeftigungsbeginn: '2026-05-03',
      ...befreiungEingang('2026-04-20'),
    }),
    pgr: '109',
    bgr: '6500',
    uebergang: '0',
  },
  {
    label: 'Minijob mit genau 603,00 €',
    source: '§ 8 Abs. 1 Nr. 1, Abs. 1a SGB IV',
    person: person('minijob'),
    employer: employer('minijob', monthly('603.00')),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: '„Minijob“ mit 603,01 €',
    source: '§ 8 Abs. 1 Nr. 1 SGB IV, § 20 Abs. 2 SGB IV',
    person: person('minijob'),
    employer: employer('minijob', monthly('603.01')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'versicherungspflichtig mit 603,01 €',
    source: '§ 20 Abs. 2 SGB IV',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('603.01')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'versicherungspflichtig mit genau 2.000,00 €',
    source: '§ 20 Abs. 2 SGB IV',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('2000.00')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'versicherungspflichtig mit 2.000,01 €',
    source: '§ 20 Abs. 2 SGB IV',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('2000.01')),
    pgr: '101',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: 'Minijob mit Stundenlohn, erwartet genau 603,00 €',
    source: '§ 8 Abs. 1 Nr. 1 SGB IV; GfR 2026 Bsp. 7a',
    person: person('minijob'),
    employer: employer('minijob', hourly('603.00')),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: '„Minijob“ mit Stundenlohn, erwartet 603,01 €',
    source: '§ 8 Abs. 1 Nr. 1, § 20 Abs. 2 SGB IV',
    person: person('minijob'),
    employer: employer('minijob', hourly('603.01')),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'Minijob 600 € und Weihnachtsgeld 36 € mit Rechtsanspruch (Jahr genau 7.236 €)',
    source: '§ 8 Abs. 1a SGB IV; GfR 2026 Bsp. 6',
    person: person('minijob'),
    employer: employer('minijob', monthly('600.00'), weihnachtsgeld('36.00', true)),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Minijob 600 € und Weihnachtsgeld 37 € mit Rechtsanspruch (Jahr 7.237 €)',
    source: '§ 8 Abs. 1a SGB IV; GfR 2026 Bsp. 6',
    person: person('minijob'),
    employer: employer('minijob', monthly('600.00'), weihnachtsgeld('37.00', true)),
    pgr: '101',
    bgr: '1111',
    uebergang: '1',
  },
  {
    label: 'Minijob 600 € und eine freiwillige Prämie von 100 € ohne Rechtsanspruch',
    source:
      '§ 8 Abs. 1a SGB IV: regelmäßiges Arbeitsentgelt; abgeleitet aus GfR 2026 Bsp. 6, das ein vertraglich zugesagtes Weihnachtsgeld einrechnet',
    person: person('minijob'),
    employer: employer('minijob', monthly('600.00'), weihnachtsgeld('100.00', false)),
    pgr: '109',
    bgr: '6100',
    uebergang: '0',
  },
  {
    label: 'Auszubildende mit genau 325,00 €',
    source: '§ 20 Abs. 3 S. 1 Nr. 1 SGB IV; DEÜV Anlage 2 (121)',
    person: person('ausbildung'),
    employer: employer('ausbildung', azubi('325.00'), { agAusserbetrieblich: false }),
    pgr: '121',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: 'Auszubildende mit 325,01 €',
    source: '§ 20 Abs. 3 S. 1 Nr. 1, Abs. 2a SGB IV; DEÜV Anlage 2 (102)',
    person: person('ausbildung'),
    employer: employer('ausbildung', azubi('325.01'), { agAusserbetrieblich: false }),
    pgr: '102',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: 'Auszubildende mit 0,01 €',
    source: '§ 20 Abs. 3 S. 1 Nr. 1 SGB IV; DEÜV Anlage 2 (121)',
    person: person('ausbildung'),
    employer: employer('ausbildung', azubi('0.01'), { agAusserbetrieblich: false }),
    pgr: '121',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: 'Auszubildende ohne Vergütung (0,00 €)',
    source:
      'DEÜV Anlage 2 (121: „gilt nicht für Auszubildende ohne Arbeitsentgelt“, 102); § 5 Abs. 1 Nr. 10 SGB V',
    person: person('ausbildung'),
    employer: employer('ausbildung', azubi('0.00'), { agAusserbetrieblich: false }),
    pgr: '102',
    bgr: '0110',
    uebergang: '0',
  },
  {
    label: 'vorgeschriebenes Vorpraktikum mit 0,01 €',
    source: 'DEÜV Anlage 2 (105, 121); RS Studenten und Praktikanten 2016, Teil C',
    person: person('praktikum', { praktikumArt: 'pflicht' }),
    employer: employer('praktikum', monthly('0.01'), { agPraktikumArt: 'pflichtVorNach' }),
    pgr: '121',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: 'vorgeschriebenes Vorpraktikum mit 325,01 €',
    source: 'DEÜV Anlage 2 (105); § 20 Abs. 2a SGB IV (kein Übergangsbereich)',
    person: person('praktikum', { praktikumArt: 'pflicht' }),
    employer: employer('praktikum', monthly('325.01'), { agPraktikumArt: 'pflichtVorNach' }),
    pgr: '105',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: 'versicherungspflichtig mit genau 6.450,00 € (Jahr = JAEG 77.400 €)',
    source: '§ 6 Abs. 1 Nr. 1, Abs. 6 SGB V („übersteigt“)',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('6450.00')),
    pgr: '101',
    bgr: '1111',
    uebergang: '0',
  },
  {
    label: '6.450,01 € (über der JAEG), freiwillig gesetzlich, Firmenzahler',
    source: '§ 6 Abs. 1 Nr. 1 SGB V; GfR 2026 Bsp. 25',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('6450.01'), {
      agUeberJaeg: true,
      agFirmenzahler: 'firmenzahler',
    }),
    pgr: '101',
    bgr: '9111',
    uebergang: '0',
  },
  {
    label: '6.450,01 € (über der JAEG), freiwillig gesetzlich, Selbstzahler',
    source: '§ 6 Abs. 1 Nr. 1 SGB V; GfR 2026 Bsp. 26',
    person: person('festeStelle'),
    employer: employer('svpflichtig', monthly('6450.01'), {
      agUeberJaeg: true,
      agFirmenzahler: 'selbstzahler',
    }),
    pgr: '101',
    bgr: '0111',
    uebergang: '0',
  },
];

describe('limits of 2026 to the cent', () => {
  it.each(LIMITS.map((l) => [l.label, l] as const))('%s', (_label, limit) => {
    const r = assess(limit.person, limit.employer);
    expect(r.skipped).toEqual([]);
    expect(actual(r)).toEqual({ pgr: limit.pgr, bgr: limit.bgr, uebergang: limit.uebergang });
  });
});

// Audit 2026-12-23: the subsidy of the second contract left blank, the app took the employer's own
// contribution for converted pay and proposed 109 / 6100 without a check.
describe('bAV "beides" with two contracts', () => {
  const proposed = (secondSubsidy: string | null) =>
    assess(
      person('minijob'),
      employer('minijob', monthly('700.00'), {
        agBav: 'beides',
        agBavVertraege: [
          { rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag: '100.00', bavZuschuss: '15.00' },
          {
            rowId: 'r2',
            bavWeg: 'direktversicherung',
            bavBeitrag: '100.00',
            bavZuschuss: secondSubsidy,
          },
        ],
      }),
    ).pgr;

  it.each([
    ['blank', null, { value: '109', check: true }],
    ['0 €', '0.00', { value: '109', check: false }],
    ['the whole contribution', '100.00', { value: '101', check: true }],
  ])('second subsidy %s', (_label, subsidy, expected) => {
    expect(proposed(subsidy)).toMatchObject(expected);
  });
});

// Audit 2026-12-23: the same blank subsidy at the JAEG. The rule „über der JAEG“ did not hold with
// the contract taken off, and its doubt was lost: KV 1 without a check, although it is 9 when the
// subsidy covers the whole contribution. Now KV 1 asks for a check.
describe('bAV "beides" with a blank subsidy near the JAEG', () => {
  const personalfragebogen120 = registeredFrom(
    readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')),
  );
  const proposed = (pay: string, subsidy: string | null) =>
    assess(
      person('festeStelle'),
      employer('svpflichtig', monthly(pay), {
        agBav: 'beides',
        agBavVertraege: [
          { rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag: '100.00', bavZuschuss: subsidy },
        ],
      }),
      personalfragebogen120,
    );

  it.each([
    ['blank', '6500.00', null, { value: '1111', check: true }],
    ['the whole contribution', '6500.00', '100.00', { value: '9111', check: true }],
    ['0 €', '6500.00', '0.00', { value: '1111', check: false }],
    // Far from the limit the answer is the same either way.
    ['blank', '3000.00', null, { value: '1111', check: false }],
  ])('subsidy %s at %s €', (_label, pay, subsidy, expected) => {
    expect(proposed(pay, subsidy).bgr).toMatchObject(expected);
  });

  it('names the contract without a stated subsidy only where it decides', () => {
    const note = 'Ein Vertrag ohne Angabe zum Zuschuss des Arbeitgebers';
    expect(proposed('6500.00', null).bgr?.detail.join(' ')).toContain(note);
    expect(proposed('3000.00', null).bgr?.detail.join(' ')).not.toContain(note);
  });

  it('asks for a check of the Übergangsbereich when only the unstated contract leaves it', () => {
    expect(proposed('2050.00', null).uebergang).toMatchObject({ value: '1', check: true });
    expect(proposed('650.00', null).uebergang).toMatchObject({ value: '0', check: true });
    expect(proposed('3000.00', null).uebergang).toMatchObject({ value: '0', check: false });
  });
});

// Audit 2026-12-23: the 4 % are one limit for all contributions together. The subsidy uses its share,
// the app took off the full 338 € beside it and stayed below the JAEG: KV 1 without a check.
describe('Entgeltumwandlung with an employer subsidy above the 4 % near the JAEG', () => {
  const personalfragebogen120 = registeredFrom(
    readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')),
  );

  it.each([
    // 388,70 € − 338 € = 50,70 € are Arbeitsentgelt again: 12 × 6.462,70 € = 77.552,40 €.
    ['6750.00', { value: '9111', check: true }],
    // 12 × 6.412,70 € = 76.952,40 €, below the 77.400 €.
    ['6700.00', { value: '1111', check: false }],
  ])('%s € with 388,70 €, of which 50,70 € subsidy', (pay, expected) => {
    const { bgr } = assess(
      person('festeStelle'),
      employer('svpflichtig', monthly(pay), bav('umwandlung', '388.70', '50.70')),
      personalfragebogen120,
    );
    expect(bgr).toMatchObject(expected);
  });
});

// Audit 2026-12-23: the forms do not hand the Durchführungsweg to the pay tests. Unterstützungskasse and
// Direktzusage have a 4 % limit of their own, and what the employer pays there is no pay at all; the
// other three share one limit, and the employer's part above it is pay. Where the two readings differ
// the proposal asks for a check.
describe('bAV contracts whose limit depends on the Durchführungsweg', () => {
  const personalfragebogen120 = registeredFrom(
    readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')),
  );
  const contracts = (art: string, ...rows: [string, string, string | null][]): Answers => ({
    agBav: art,
    agBavVertraege: rows.map(([bavWeg, bavBeitrag, bavZuschuss], i) => ({
      rowId: `r${String(i + 1)}`,
      bavWeg,
      bavBeitrag,
      bavZuschuss,
    })),
  });
  const proposed = (art: 'svpflichtig' | 'minijob', pay: string, bavAnswers: Answers) =>
    assess(
      person(art === 'minijob' ? 'minijob' : 'festeStelle'),
      employer(art, monthly(pay), bavAnswers),
      personalfragebogen120,
    );
  const ownLimit = 'Unterstützungskasse und Direktzusage haben eine eigene Grenze';

  const besideUnterstuetzungskasse = (converted: string) =>
    contracts(
      'beides',
      ['direktversicherung', converted, '0.00'],
      ['unterstuetzungskasse', '300.00', '300.00'],
    );

  it('asks for a check where an employer-paid Unterstützungskasse may leave the 338 € alone', () => {
    // 2.100 € − 338 € = 1.762 €: inside the Übergangsbereich.
    const range = proposed('svpflichtig', '2100.00', besideUnterstuetzungskasse('338.00'));
    expect(range.uebergang?.check).toBe(true);
    expect(range.uebergang?.detail.join(' ')).toContain(ownLimit);
    // 900 € − 330 € = 570 €: a Minijob.
    const minijob = proposed('minijob', '900.00', besideUnterstuetzungskasse('330.00'));
    expect(minijob.pgr?.check).toBe(true);
    expect(minijob.bgr?.check).toBe(true);
    expect(minijob.bgr?.detail.join(' ')).toContain(ownLimit);
    // 12 × 6.262 € = 75.144 €: below the JAEG.
    const jaeg = proposed('svpflichtig', '6600.00', besideUnterstuetzungskasse('338.00'));
    expect(jaeg.bgr?.check).toBe(true);
    expect(jaeg.bgr?.detail.join(' ')).toContain(ownLimit);
  });

  const EMPLOYER_EXCESS: [string, Answers][] = [
    ['subsidy', contracts('umwandlung', ['direktversicherung', '500.00', '400.00'])],
    [
      'contract of the employer beside converted pay',
      contracts(
        'beides',
        ['direktversicherung', '400.00', '400.00'],
        ['direktversicherung', '100.00', '0.00'],
      ),
    ],
    ['employer only', contracts('arbeitgeber', ['direktversicherung', '400.00', '400.00'])],
    ['employer only, subsidy blank', contracts('arbeitgeber', ['pensionskasse', '400.00', null])],
  ];

  // 400 € − 338 € = 62 € are Arbeitsentgelt: 12 × 6.482 € = 77.784 €, above the 77.400 €.
  it.each(EMPLOYER_EXCESS)('adds the 62 € above the limit to the pay: %s', (_label, bavAnswers) => {
    const { bgr } = proposed('svpflichtig', '6420.00', bavAnswers);
    expect(bgr).toMatchObject({ value: '9111', check: true });
    const facts = bgr?.detail.join(' ').replace(/\u00a0/g, ' ');
    expect(facts).toContain('62,00 € im Monat hinzugerechnet');
    expect(facts).toContain(ownLimit);
  });

  it.each(EMPLOYER_EXCESS)('asks for no check far from the limits: %s', (_label, bavAnswers) => {
    const { bgr } = proposed('svpflichtig', '3000.00', bavAnswers);
    expect(bgr).toMatchObject({ value: '1111', check: false });
  });

  it('leaves the pay alone while the employer stays within the 4 %', () => {
    const within = contracts('arbeitgeber', ['direktversicherung', '338.00', '338.00']);
    expect(proposed('svpflichtig', '6450.00', within).bgr).toMatchObject({
      value: '1111',
      check: false,
    });
  });
});

// Audit 2026-12-23: a Direktversicherung and an Unterstützungskasse each have their own 4 % for
// converted pay; the app took off 338 € for both together and asked for no check.
describe('converted pay in two contracts with a 4 % limit each', () => {
  const personalfragebogen120 = registeredFrom(
    readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')),
  );
  const proposed = (art: 'svpflichtig' | 'minijob', pay: string, second: string, weg: string) =>
    assess(
      person(art === 'minijob' ? 'minijob' : 'festeStelle'),
      employer(art, monthly(pay), {
        agBav: 'umwandlung',
        agBavVertraege: [
          { rowId: 'r1', bavWeg: 'direktversicherung', bavBeitrag: '250.00', bavZuschuss: '0.00' },
          { rowId: 'r2', bavWeg: weg, bavBeitrag: second, bavZuschuss: '0.00' },
        ],
      }),
      personalfragebogen120,
    );
  const note = 'jeweils eine eigene Grenze von 4 %';

  it('asks for a check where 350 € instead of 338 € decide', () => {
    // 953 € − 350 € = 603 €: a Minijob; 2.350 € − 350 € = 2.000 €: inside the Übergangsbereich.
    const main = proposed('svpflichtig', '953.00', '100.00', 'unterstuetzungskasse');
    expect(main.pgr).toMatchObject({ value: '101', check: true });
    expect(main.pgr?.detail.join(' ')).toContain(note);
    const minijob = proposed('minijob', '953.00', '100.00', 'unterstuetzungskasse');
    expect(minijob.bgr).toMatchObject({ value: '1111', check: true });
    const range = proposed('svpflichtig', '2350.00', '100.00', 'unterstuetzungskasse');
    expect(range.uebergang).toMatchObject({ value: '0', check: true });
    expect(range.uebergang?.detail.join(' ')).toContain(note);
  });

  it('asks for no check within the 338 € or far from the limits', () => {
    // 942 € − 338 € = 604 €.
    const within = proposed('svpflichtig', '942.00', '88.00', 'direktversicherung');
    expect(within.pgr).toMatchObject({ value: '101', check: false });
    const far = proposed('svpflichtig', '3000.00', '100.00', 'unterstuetzungskasse');
    expect(far.pgr).toMatchObject({ value: '101', check: false });
    expect(far.uebergang).toMatchObject({ value: '0', check: false });
  });
});

// Audit 2026-12-23: the Geringverdienergrenze (§ 20 Abs. 3 S. 1 Nr. 1 SGB IV: Arbeitsentgelt up to
// 325 €) read the gross pay. Since 1.3.0 the form hands over the bAV; the older versions
// cannot, so there the proposal asks for a check.
describe('bAV at the Geringverdienergrenze', () => {
  const v120 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')));
  const v130 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.3.0.json')));
  const internship = (form: RegisteredForm, pay: Answers, bavAnswers: Answers) =>
    assess(
      person('praktikum', { praktikumArt: 'pflicht' }),
      employer('praktikum', pay, { agPraktikumArt: 'pflichtVorNach', ...bavAnswers }),
      form,
    ).pgr;
  const training = (form: RegisteredForm, pay: string, bavAnswers: Answers) =>
    assess(
      person('ausbildung'),
      employer('ausbildung', azubi(pay), { agAusserbetrieblich: false, ...bavAnswers }),
      form,
    ).pgr;
  const note = 'ohne die betriebliche Altersversorgung gerechnet';

  it.each([
    // 395 € − 100 € = 295 €.
    ['converted pay', '395.00', bav('umwandlung', '100.00', '0.00'), '105', '121'],
    ['converted pay to the cent', '425.00', bav('umwandlung', '100.00', '0.00'), '105', '121'],
    // 300 € + (400 € − 338 €) = 362 €.
    ['employer above the 4 %', '300.00', bav('arbeitgeber', '400.00', '400.00'), '121', '105'],
  ])('%s: 1.2.0 asks, 1.3.0 computes', (_label, pay, bavAnswers, old, now) => {
    const before = internship(v120, monthly(pay), bavAnswers);
    expect(before).toMatchObject({ value: old, check: true });
    expect(before?.detail.join(' ')).toContain(note);
    const after = internship(v130, monthly(pay), bavAnswers);
    expect(after).toMatchObject({ value: now });
    expect(after?.detail.join(' ')).not.toContain(note);
  });

  it('also with an expected pay and a training pay', () => {
    const converted = bav('umwandlung', '100.00', '0.00');
    expect(internship(v120, hourly('395.00'), converted)).toMatchObject({ check: true });
    expect(internship(v130, hourly('395.00'), converted)).toMatchObject({
      value: '121',
      check: false,
    });
    expect(training(v120, '395.00', converted)).toMatchObject({ value: '102', check: true });
    expect(training(v130, '395.00', converted)).toMatchObject({ value: '121', check: false });
  });

  it.each([
    ['v120', v120],
    ['v130', v130],
  ])('asks for no check where the bAV decides nothing: %s', (_label, form) => {
    const converted = bav('umwandlung', '100.00', '0.00');
    expect(internship(form, monthly('425.01'), converted)).toMatchObject({
      value: '105',
      check: false,
    });
    expect(internship(form, monthly('300.00'), converted)).toMatchObject({
      value: '121',
      check: false,
    });
    expect(internship(form, monthly('395.00'), {})).toMatchObject({ value: '105', check: false });
  });

  // Research 2026-12-24 (docs/rechtliches.md § 11): 1111 stood there without a check, and the 121
  // did not name what speaks against it.
  describe('pay converted completely', () => {
    const all = (form: RegisteredForm, pay: string) => [
      assess(
        person('ausbildung'),
        employer('ausbildung', azubi(pay), {
          agAusserbetrieblich: false,
          ...bav('umwandlung', pay, '0.00'),
        }),
        form,
      ),
      assess(
        person('praktikum', { praktikumArt: 'pflicht' }),
        employer('praktikum', monthly(pay), {
          agPraktikumArt: 'pflichtVorNach',
          ...bav('umwandlung', pay, '0.00'),
        }),
        form,
      ),
    ];

    it.each(['300.00', '325.00', '338.00'])('1.3.0 names the alternative at %s €', (pay) => {
      for (const { pgr, bgr } of all(v130, pay)) {
        expect(pgr).toMatchObject({ value: '121', check: true });
        expect(pgr?.detail.join(' ')).toMatch(/102 .* 105 .* 0110/);
        expect(bgr).toMatchObject({ value: '1111', check: true });
      }
    });

    it('asks for a check of 1111 in 1.2.0 as well', () => {
      for (const { bgr } of all(v120, '300.00')) {
        expect(bgr).toMatchObject({ value: '1111', check: true });
      }
    });

    it('asks for none while one cent of pay is left', () => {
      const { pgr, bgr } = assess(
        person('ausbildung'),
        employer('ausbildung', azubi('300.01'), {
          agAusserbetrieblich: false,
          ...bav('umwandlung', '300.00', '0.00'),
        }),
        v130,
      );
      expect(pgr).toMatchObject({ value: '121', check: false });
      expect(bgr).toMatchObject({ value: '1111', check: false });
    });
  });
});

// Audit 2026-12-24: a job fixed in advance to less than twelve months has the limit of its months only
// (GfR 2026 B 2.2.1, example 7c); the pay tests spread a one-off payment over twelve months. Where
// the shorter time gives another value, the proposal asks for a check and names that value.
describe('a one-off payment in a job of less than twelve months', () => {
  const NOTE = 'auf die Monate der Beschäftigung verteilt';
  const urlaubsgeld = (betrag: string): Answers => ({
    agEinmalzahlungen: [
      { rowId: 'r1', ezArt: 'urlaubsgeld', ezBetrag: betrag, ezMonat: '07', ezAnspruch: true },
    ],
  });
  const until = (bis: string): Answers => ({ agBefristet: true, agBefristetBis: bis });
  const FORMS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0'].map((version) =>
    registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', `${version}.json`))),
  );

  it.each(FORMS.map((form) => [form.definition.version, form] as const))(
    'asks for a check above the limit of the months (Personalfragebogen %s)',
    (_version, form) => {
      // 5 × 590 + 150 = 3.100 € against 5 × 603 = 3.015 €; over twelve months 7.230 € against 7.236 €.
      const r = assess(
        person('minijob'),
        employer('minijob', monthly('590.00'), {
          ...urlaubsgeld('150.00'),
          ...until('2026-07-31'),
        }),
        form,
      );
      expect(r.pgr).toMatchObject({ value: '109', check: true });
      expect(r.pgr?.detail.join(' ')).toContain(`${NOTE} (5 Monate`);
      expect(r.pgr?.detail.join(' ')).toContain('ergibt sich „101“');
      expect(r.bgr).toMatchObject({ value: '6100', check: true });
      expect(r.uebergang).toMatchObject({ value: '0', check: true });
      expect(r.uebergang?.detail.join(' ')).toContain('ergibt sich „1“');
    },
  );

  it('asks for a check at the upper edge of the Übergangsbereich', () => {
    // (5 × 1.950 + 500) / 5 = 2.050 €.
    const r = assess(
      person('festeStelle'),
      employer('svpflichtig', monthly('1950.00'), {
        ...urlaubsgeld('500.00'),
        ...until('2026-07-31'),
      }),
    );
    expect(r.uebergang).toMatchObject({ value: '1', check: true });
    expect(r.pgr).toMatchObject({ value: '101', check: false });
  });

  it.each([
    ['exactly the limit of five months', '590.00', '65.00', '2026-07-31'],
    ['twelve months', '590.00', '150.00', '2027-02-28'],
    ['no one-off payment', '603.00', '0.00', '2026-07-31'],
  ])('asks for no check: %s', (_label, pay, betrag, bis) => {
    const r = assess(
      person('minijob'),
      employer('minijob', monthly(pay), { ...urlaubsgeld(betrag), ...until(bis) }),
    );
    expect(r.pgr).toMatchObject({ value: '109', check: false });
    expect(r.uebergang).toMatchObject({ value: '0', check: false });
  });

  it('leaves the JAEG in the yearly view', () => {
    // 12 × 6.400 + 400 = 77.200 € stays below 77.400 €; spread over five months it would not.
    const r = assess(
      person('festeStelle'),
      employer('svpflichtig', monthly('6400.00'), {
        ...urlaubsgeld('400.00'),
        ...until('2026-07-31'),
      }),
    );
    expect(r.bgr).toMatchObject({ value: '1111', check: false });
  });
});

// Audit 2026-12-24, GfR 2026 example 4d, employer B: two short-term jobs of a person who is berufsmäßig,
// 440 € and 600 €. Both are subject to insurance, so their 1.040 € lie in the Übergangsbereich; the app
// left the other one out and said 0 for „über 2.000 €“, without a check.
describe('two short-term jobs that are subject to insurance together', () => {
  const official = CASES.find((c) => c.id === 'GFR-04dB');
  const withOther = (pay: string) =>
    assess(
      {
        ...official?.person,
        weitereJobs: (official?.person?.weitereJobs as Answers[]).map((row) => ({
          ...row,
          jobEntgeltMonat: pay,
        })),
      },
      official?.arbeitgeber ?? {},
    );

  it('proposes the Übergangsbereich with a check', () => {
    const { pgr, uebergang } = withOther('600.00');
    expect(pgr).toMatchObject({ value: '101', check: true });
    expect(uebergang).toMatchObject({ value: '1', check: true });
    expect(uebergang?.detail.join(' ')).toContain('1.040,00 € im Monat');
  });

  it('says 0 above 2.000 € together and for a job that is short-term after all', () => {
    expect(withOther('1600.00').uebergang).toMatchObject({ value: '0' });
    // 440 + 100 € stay within the Minijob limit: 110.
    const within = withOther('100.00');
    expect(within.pgr).toMatchObject({ value: '110' });
    expect(within.uebergang).toMatchObject({ value: '0' });
  });
});

// Audit 2026-12-24: proposals that rested on something not looked at stood without „prüfen“.
describe('gaps that left a proposal without a check', () => {
  const FORMS = ['1.0.0', '1.1.0', '1.2.0', '1.3.0'].map((version) =>
    registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', `${version}.json`))),
  );
  const eachForm = it.each(FORMS.map((form) => [form.definition.version, form] as const));
  const job = (rowId: string, jobArt: string, pay: string, more: Answers = {}): Answers => ({
    rowId,
    jobArbeitgeber: 'Anderer Betrieb',
    jobArt,
    jobSeit: '2025-01-01',
    jobEntgeltMonat: pay,
    ...more,
  });

  eachForm(
    'semester breaks only, but over 20 hours elsewhere this year (RS Studenten Tz. A 1.2.4 b, d; Personalfragebogen %s)',
    (_version, form) => {
      const breaks = (ueber20hJahr: boolean) =>
        assess(
          { ...STUDENT, ueber20hJahr },
          employer('werkstudent', monthly('2800.00'), {
            agBeschaeftigungsbeginn: '2026-07-10',
            agNurSemesterferien: true,
            agBefristet: true,
            agBefristetBis: '2026-10-14',
          }),
          form,
        );
      // The rule of the Personengruppe has no test in the frozen versions: only the digits can ask.
      const { pgr, bgr } = breaks(true);
      expect(pgr).toMatchObject({ value: '106' });
      expect(bgr).toMatchObject({ value: '0100', check: true });
      expect(bgr?.detail.join(' ')).toContain('mehr als 26 Wochen im Jahr beenden es');
      expect(breaks(false).bgr).toMatchObject({ value: '0100', check: false });
    },
  );

  eachForm(
    'a Werkstudent whose other job names no hours (RS Studenten Tz. A 1.2.4 a; Personalfragebogen %s)',
    (_version, form) => {
      const next = (more: Answers) =>
        assess(
          {
            ...STUDENT,
            weitereBeschaeftigung: true,
            weitereJobs: [job('r1', 'svpflichtig', '1500.00', more)],
          },
          werkstudent('15', { agMonatsentgelt: '1100.00' }),
          form,
        );
      const open = next({});
      expect(open.pgr).toMatchObject({ value: '106', check: true });
      expect(open.bgr).toMatchObject({ value: '0100', check: true });
      expect(open.pgr?.detail.join(' ')).toContain('Stunden einer anderen Beschäftigung fehlen');
      expect(next({ jobStundenWoche: '5.00' }).pgr).toMatchObject({ value: '106', check: false });
      expect(next({ jobStundenWoche: '10.00' }).pgr).toMatchObject({ value: '101' });
    },
  );

  eachForm(
    'a further Minijob that lifts the main job above the JAEG only with its bonus (GfR B 2.2.2.8; Personalfragebogen %s)',
    (_version, form) => {
      const further = (betrag: string) =>
        assess(
          {
            ...person('minijob'),
            weitereBeschaeftigung: true,
            weitereJobs: [
              job('r1', 'svpflichtig', '6300.00', { jobSeit: '2020-01-01' }),
              job('r2', 'minijob', '20.00'),
            ],
          },
          employer('minijob', monthly('100.00'), {
            ...weihnachtsgeld(betrag, true),
            agUeberJaeg: true,
            agFirmenzahler: 'firmenzahler',
          }),
          form,
        );
      // 75.600 + 1.200 + 1.000 = 77.800 € > 77.400 €; the first Minijob does not count.
      expect(further('1000.00').bgr).toMatchObject({ value: '1101', check: true });
      expect(further('1000.00').bgr?.detail.join(' ')).toContain('77.800,00 € im Jahr');
      // 77.400 € exactly is not above the JAEG.
      expect(further('600.00').bgr?.detail.join(' ')).not.toContain('erst mit diesem Minijob');
    },
  );

  eachForm(
    'a voluntary internship without pay is no Minijob to report (RS Studenten, overview 4; Personalfragebogen %s)',
    (_version, form) => {
      const praktikum = (betrag: string) =>
        assess(
          { ...person('praktikum'), status: 'schulende' },
          employer('praktikum', monthly(betrag), {
            agPraktikumArt: 'freiwillig',
            agBefristet: true,
            agBefristetBis: '2026-08-31',
          }),
          form,
        );
      const unpaid = praktikum('0.00');
      expect(unpaid.pgr).toMatchObject({ value: '109', check: true });
      expect(unpaid.bgr).toMatchObject({ value: '6100', check: true });
      expect(unpaid.pgr?.detail.join(' ')).toContain('Kein Arbeitsentgelt');
      expect(praktikum('300.00').pgr).toMatchObject({ value: '109', check: false });
      expect(praktikum('300.00').bgr).toMatchObject({ value: '6100', check: false });
    },
  );
});

const PROOF_SHORT: Record<string, string> = {
  'am Original geprüft': 'O',
  abgeleitet: 'A',
  'nicht verifiziert': 'N',
};
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function expectedText(c: Case): string {
  const e = c.erwartet;
  const parts = [
    `${e.pgr} · ${e.bgr}${e.uebergangsbereich === undefined ? '' : ` · ÜB ${e.uebergangsbereich}`}`,
  ];
  for (const s of e.spaeter ?? [])
    parts.push(`ab ${s.ab.split('-').reverse().join('.')}: ${s.pgr} · ${s.bgr}`);
  if (e.zusatzmeldung)
    parts.push(`${e.zusatzmeldung.an}: ${e.zusatzmeldung.pgr} · ${e.zusatzmeldung.bgr}`);
  if (e.unsicher?.length) parts.push(`${e.unsicher.join(', ').toUpperCase()} unsicher`);
  return parts.join('; ');
}

function appText(r: Assessment): string {
  return `${shownValue(r.pgr)} · ${shownValue(r.bgr)} · ÜB ${shownValue(r.uebergang)}`;
}

function verdict(c: Case): string {
  if (c.nichtAbbildbar !== undefined) return 'nicht abbildbar';
  const known = KNOWN_DEVIATIONS[c.id];
  return known ? `abweichend (${known.gruppe})` : 'gleich';
}

function report(): string {
  const lines = [
    `# SV-Beurteilung nach amtlichen Beispielen – ${svForm.definition.title} ${svForm.definition.version}`,
    '',
    '> Erzeugt aus `tests/fixtures/sv-vorgaben/` und der Formulardefinition (`npm run catalogue`), nicht von',
    '> Hand bearbeiten. Keine Rechtsberatung. Je Zeile ein Beispiel aus einer amtlichen oder veröffentlichten',
    '> Quelle, mit erfundener Person: erwartete Personengruppe · Beitragsgruppen (KV RV AV PV) · Kennzeichen',
    '> Übergangsbereich (ÜB) und der Vorschlag der App für dieselben Antworten; „(p)“ = mit Prüfvermerk.',
    '> Belegt: S = Sachverhalt; O = am Original geprüft, A = abgeleitet, N = nicht verifiziert.',
    '',
  ];
  const mappable = MAPPABLE.length;
  const open = Object.keys(KNOWN_DEVIATIONS).length;
  lines.push(
    `${CASES.length} Fälle aus ${FILES.length} Datei(en): ${mappable} abbildbar, ${CASES.length - mappable} nicht abbildbar; ` +
      `${mappable - open} gleich, ${open} abweichend. ${VARIANTS.length} abgeleitete Varianten, ${LIMITS.length} Grenzfälle.`,
    '',
    '| ID | Quelle | Sachverhalt | Erwartet | Belegt | App | Ergebnis |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const c of CASES) {
    const belegt = ['sachverhalt', 'pgr', 'bgr', 'uebergangsbereich']
      .filter((key) => c.pruefstatus[key] !== undefined)
      .map(
        (key) =>
          `${{ sachverhalt: 'S', pgr: 'PGR', bgr: 'BGR', uebergangsbereich: 'ÜB' }[key] ?? key} ${PROOF_SHORT[c.pruefstatus[key] ?? ''] ?? '?'}`,
      )
      .join(', ');
    lines.push(
      `| ${c.id} | ${cell(c.quelle.kurz)} | ${cell(c.titel)} | ${cell(expectedText(c))} | ${belegt} | ${appText(resultOf(c))} | ${verdict(c)} |`,
    );
  }
  lines.push('', '## Abweichungen', '');
  if (open === 0) lines.push('Keine.');
  for (const [gruppe, text] of Object.entries(GROUPS)) {
    const ids = Object.entries(KNOWN_DEVIATIONS).filter(([, d]) => d.gruppe === gruppe);
    if (ids.length === 0) continue;
    lines.push(`- **${gruppe} – ${text}:** ${ids.map(([id]) => id).join(', ')}`);
  }
  lines.push('', '## Nicht abbildbar', '');
  for (const c of CASES.filter((x) => x.nichtAbbildbar !== undefined)) {
    lines.push(`- **${c.id}** (${c.quelle.kurz}): ${c.nichtAbbildbar ?? ''}`);
  }
  lines.push(
    '',
    '## Grenzfälle 2026',
    '',
    '| Fall | Grundlage | Erwartet | App |',
    '| --- | --- | --- | --- |',
  );
  for (const limit of LIMITS) {
    lines.push(
      `| ${cell(limit.label)} | ${cell(limit.source)} | ${limit.pgr} · ${limit.bgr} · ÜB ${limit.uebergang} | ${appText(assess(limit.person, limit.employer))} |`,
    );
  }
  lines.push('', '## Quellen', '');
  const sources = new Map<string, string>();
  for (const c of CASES) sources.set(c.quelle.dokument, c.quelle.url ?? '');
  for (const [dokument, url] of sources) lines.push(`- ${dokument}${url ? ` – ${url}` : ''}`);
  return `${lines.join('\n')}\n`;
}

describe('docs/sv-vorgaben/', () => {
  it(
    'lists every case with its source, expectation and the app proposal',
    { timeout: 60_000 },
    async () => {
      await expect(report()).toMatchFileSnapshot(
        `../../docs/sv-vorgaben/${svForm.definition.id}-${svForm.definition.version}.md`,
      );
    },
  );
});
