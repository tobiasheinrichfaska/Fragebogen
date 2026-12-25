// The common cases of the Personalfragebogen 1.4.0 (Tobias 2026-12-25): whatever is none of them carries
// „Seltene Fallkonstellation – prüfen“ above its proposals — at the Kanzlei, on the check sheet of the PDF
// and in the hand-over; the proposals stay as they are. Fictitious persons.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readPdfText, type PdfJsLike } from '../../src/io/pdfReader';
import { writeQuestionnairePdf } from '../../src/io/pdfWriter';
import { derive, isRareCase, RARE_CASE } from '../../src/logic/derivations';
import { parseExportMappings } from '../../src/logic/exportMapping';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { checkHints } from '../../src/logic/hints';
import { addToInbox, EMPTY_INBOX } from '../../src/logic/kanzlei';
import { buildLugImport } from '../../src/logic/lugImport';
import { mergeSources } from '../../src/logic/merge';
import type { FormDefinition, Questionnaire } from '../../src/logic/model';
import { buildStartPoint, isFormStart, parseStartPoint } from '../../src/logic/startPoints';
import { KanzleiScreen } from '../../src/ui/KanzleiScreen';
import mappingsRaw from '../fixtures/export/beispiel.json';
import { formVersion, readJson } from '../support/formFiles';
import { note, QUESTIONNAIRE_ID } from '../support/sample';
import type { Answers } from '../support/svCase';
import {
  allowance,
  employer,
  form,
  full,
  minijob,
  person,
  praktikum,
  selfEmployed,
  shortTerm,
  student,
  training,
  vorruhestand,
  werkstudent,
  withBoth,
} from '../support/svRegeln';
import { variantName, variantsOf } from '../support/svVarianten';

const rareOf = (q: Questionnaire, of: RegisteredForm = form) =>
  isRareCase(q, of.definition, derive(q, of.definition));
const rare = (p: Answers, a: Answers, of: RegisteredForm = form) => rareOf(withBoth(p, a, of), of);

const job = (more: Answers = {}) => ({
  rowId: 'r1',
  jobArbeitgeber: 'Hauptarbeitgeber GmbH',
  jobArt: 'svpflichtig',
  jobSeit: '2020-01-01',
  jobEntgeltMonat: '3000.00',
  ...more,
});
const withJobs = (...jobs: Answers[]): Answers => ({
  weitereBeschaeftigung: true,
  weitereJobs: jobs.map((row, i) => ({ ...row, rowId: `r${i + 1}` })),
});
const pupil = (more: Answers = {}) =>
  person({ geburtsdatum: '2009-03-01', status: 'schueler', schulart: 'allgemein', ...more });
const pensioner = (more: Answers = {}) =>
  person({
    ...full,
    geburtsdatum: '1958-01-15',
    renteSeit: '2024-02-01',
    rvVerzicht: 'nein',
    ...more,
  });
const MINI = { artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' };
const HELP = { artLautVereinbarung: 'aushilfe', vorbeschJahr: false };
const STUDENT_JOB = {
  artLautVereinbarung: 'werkstudent',
  vorbeschJahr: false,
  rvBefreiungWunsch: 'nein',
};
const JOBLESS = { status: 'arbeitslos', leistungArbeitslos: 'arbeitslosengeld' };
const BONUS = { agMonatsentgelt: '7500.00', agUeberJaeg: true, agFirmenzahler: 'firmenzahler' };
const PKV = {
  krankenversicherung: 'privat',
  pkvBestand2002: 'nein',
  pkvBestand2026: 'nein',
  gkvLetzte5Jahre: 'ja',
  kvBefreiung: 'nein',
};
const twoMonths = (more: Answers = {}) =>
  shortTerm({
    agKurzfristigBis: '2026-04-30',
    agKurzfristigArbeitstage: '40',
    agBefristungsart: 'kalender',
    agBefristetBis: '2026-04-30',
    ...more,
  });
const change = { agAnlass: 'aenderung', agErsteintritt: '2024-01-01' };
/** The one Minijob a person has next to the job of this questionnaire. */
const ownMinijob = (more: Answers = {}) =>
  job({ jobArt: 'minijob', jobEntgeltMonat: '300.00', jobRvBefreit: 'nein', ...more });
const LATE_REQUEST = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-04-10' };
const IN_TIME = { agUnterlagen: ['rvBefreiung'], agRvBefreiungEingang: '2026-03-10' };
/** Past the Regelaltersgrenze since 28.02.2026 by the birth date. */
const RAG_NEIN = { geburtsdatum: '1959-12-31', ragErreicht: 'nein' };
const JULI = { agBeschaeftigungsbeginn: '2026-07-01' };
const INTERN = { artLautVereinbarung: 'praktikum', praktikumArt: 'pflicht' };
const WIDOW = { bezugRente: true, rentenart: 'hinterbliebene' };

describe('common cases', () => {
  it.each<[string, Answers, Answers]>([
    ['eine feste Stelle', person(), employer()],
    ['eine feste Stelle, deren Entgelt sich ändert', person(), employer(change)],
    ['eine feste Stelle nach der Schule', person({ status: 'schulende' }), employer()],
    ['eine feste Stelle nach der Familienzeit', person({ status: 'haushalt' }), employer()],
    ['eine feste Stelle aus dem Bezug von Arbeitslosengeld', person(JOBLESS), employer()],
    ['eine feste Stelle über 2.000 €', person(), employer({ agMonatsentgelt: '4000.00' })],
    ['über der JAEG, freiwillig versichert', person(), employer(BONUS)],
    ['über der JAEG, privat versichert', person(PKV), employer(BONUS)],
    ['über der JAEG aus dem Bezug von Arbeitslosengeld', person(JOBLESS), employer(BONUS)],
    [
      'dasselbe in Vollzeit, deren Stunden nicht bekannt sind',
      person(JOBLESS),
      employer({
        ...BONUS,
        agArbeitszeitform: 'vollzeit',
        agArbeitszeitmodell: 'anderes',
        agWochenstunden: null,
      }),
    ],
    ['ein Minijob', person(MINI), minijob()],
    ['ein Minijob mit Befreiung', person({ ...MINI, rvBefreiungWunsch: 'ja' }), minijob()],
    ['ein Minijob, privat versichert', person({ ...MINI, ...PKV }), minijob()],
    ['ein Minijob einer Schülerin', pupil(MINI), minijob()],
    ['ein Minijob eines Studenten', student(MINI), minijob()],
    ['ein Minijob einer Hausfrau', person({ ...MINI, status: 'haushalt' }), minijob()],
    ['ein Minijob neben Arbeitslosengeld', person({ ...MINI, ...JOBLESS }), minijob()],
    [
      'ein Minijob neben der Hauptbeschäftigung',
      person({ ...MINI, ...withJobs(job()) }),
      minijob(),
    ],
    [
      'ein Minijob nach dem Ende einer anderen Beschäftigung',
      person({ ...MINI, ...withJobs(job({ jobBefristetBis: '2026-02-15' })) }),
      minijob(),
    ],
    ['eine Aushilfe einer Schülerin', pupil(HELP), twoMonths()],
    ['eine Aushilfe eines Studenten', student(HELP), twoMonths()],
    [
      'eine Aushilfe neben der Hauptbeschäftigung',
      person({ ...HELP, ...withJobs(job()) }),
      twoMonths(),
    ],
    ['eine Ausbildung', person({ status: 'schulende' }), training(allowance('900.00'))],
    [
      'eine Ausbildung mit 900 € als Monatsentgelt',
      person({ status: 'schulende' }),
      training({ agMonatsentgelt: '900.00' }),
    ],
    ['ein Werkstudent', student(STUDENT_JOB), werkstudent()],
    [
      'ein Werkstudent mit dem Entgelt eines Minijobs, rechtzeitig befreit',
      student({ ...STUDENT_JOB, rvBefreiungWunsch: 'ja' }),
      werkstudent({ agMonatsentgelt: '600.00', ...IN_TIME }),
    ],
    [
      'eine feste Stelle kurz vor der Regelaltersgrenze',
      person({ geburtsdatum: '1960-08-01', ragErreicht: 'nein' }),
      employer(),
    ],
    [
      'ein Werkstudent nur in den Semesterferien',
      student(STUDENT_JOB),
      werkstudent({ agNurSemesterferien: true }),
    ],
    [
      'ein Pflichtpraktikum im Studium',
      student(INTERN),
      praktikum({ agPraktikumArt: 'pflichtStudium' }),
    ],
    ['Altersvollrente und feste Stelle', pensioner(), employer()],
    ['Altersvollrente und Minijob', pensioner(MINI), minijob()],
    ['eine feste Stelle neben einem Minijob', person(withJobs(ownMinijob())), employer()],
    ['über der JAEG neben einem Minijob', person(withJobs(ownMinijob())), employer(BONUS)],
    [
      'Altersvollrente und feste Stelle neben einem Minijob',
      pensioner(withJobs(ownMinijob())),
      employer(),
    ],
    ['eine Ausbildung, die sich ändert', person(), training({ ...allowance('900.00'), ...change })],
    ['ein Werkstudent, dessen Stelle sich ändert', student(STUDENT_JOB), werkstudent(change)],
    [
      'ein Pflichtpraktikum im Studium, das sich ändert',
      student(INTERN),
      praktikum({ agPraktikumArt: 'pflichtStudium', ...change }),
    ],
    ...['arbeitnehmer', 'haushalt', 'ruhestand'].map((status): [string, Answers, Answers] => [
      `ein Minijob mit Hinterbliebenenrente, Status ${status}`,
      person({ ...MINI, ...WIDOW, status }),
      minijob(),
    ]),
    [
      'Altersvollrente und feste Stelle, Status Haushaltsführung',
      pensioner({ status: 'haushalt' }),
      employer(),
    ],
    [
      'Altersvollrente und Minijob, Status Haushaltsführung',
      pensioner({ ...MINI, status: 'haushalt' }),
      minijob(),
    ],
  ])('leaves %s unmarked', (_name, p, a) => {
    expect(rare(p, a)).toBe(false);
  });
});

describe('rare cases', () => {
  const second = ownMinijob();
  it.each<[string, Answers, Answers]>([
    ['zwei weitere Beschäftigungen', person({ ...MINI, ...withJobs(job(), second) }), minijob()],
    ['ein zweiter Minijob', person({ ...MINI, ...withJobs(second) }), minijob()],
    ['zwei feste Stellen', person(withJobs(job())), employer()],
    ['eine feste Stelle neben zwei Minijobs', person(withJobs(second, second)), employer()],
    [
      'eine feste Stelle neben einem „Minijob“ für 604 €',
      person(withJobs(ownMinijob({ jobEntgeltMonat: '604.00' }))),
      employer(),
    ],
    [
      'eine feste Stelle neben einer kurzfristigen Aushilfe',
      person(withJobs(ownMinijob({ jobArt: 'kurzfristig' }))),
      employer(),
    ],
    [
      'eine feste Stelle neben einem Minijob, der erst später beginnt',
      person(withJobs(ownMinijob({ jobSeit: '2026-05-01' }))),
      employer(),
    ],
    [
      'eine Ausbildung neben einem Minijob',
      person(withJobs(second)),
      training(allowance('900.00')),
    ],
    [
      'eine laufende Ausbildung neben Arbeitslosengeld',
      person(JOBLESS),
      training({ ...allowance('900.00'), ...change }),
    ],
    [
      'eine Altersvollrente mit dem Status arbeitslos',
      pensioner({ ...MINI, status: 'arbeitslos', leistungArbeitslos: 'keine' }),
      minijob(),
    ],
    ...[
      [person(), employer()],
      [person(MINI), minijob()],
    ].map(([p = {}, a = {}], i): [string, Answers, Answers] => [
      `ein Arbeitsort im Ausland (${i === 0 ? 'feste Stelle' : 'Minijob'})`,
      p,
      { ...a, agArbeitsortBundesland: 'ausland' },
    ]),
    [
      'eine Hauptbeschäftigung, die erst später beginnt',
      person({ ...MINI, ...withJobs(job({ jobSeit: '2026-05-01' })) }),
      minijob(),
    ],
    [
      'eine Pension',
      person({ bezugPension: true, pensionArt: 'alter', beamtBeihilfe: true }),
      employer(),
    ],
    ['eine Rente aus dem Ausland', person({ bezugRente: true, rentenart: 'ausland' }), employer()],
    [
      'die Rente eines Versorgungswerks',
      pensioner({ rentenart: 'versorgungswerkAlter' }),
      employer(),
    ],
    ['eine Altersteilrente', person({ bezugRente: true, rentenart: 'altersteil' }), employer()],
    ['eine Rente, die erst später beginnt', pensioner({ renteSeit: '2026-05-01' }), employer()],
    ['der Verzicht auf die RV-Freiheit', pensioner({ rvVerzicht: 'ja' }), employer()],
    [
      'die Regelaltersgrenze ohne Rente',
      person({ geburtsdatum: '1958-01-15', rvNieVersichert: 'nein' }),
      employer(),
    ],
    ['hauptberuflich selbständig', person(selfEmployed), employer()],
    ['ein Beamter', person({ status: 'beamter', beamtBeihilfe: true }), employer()],
    [
      'Altersteilzeit',
      person(),
      employer({ agArbeitszeitmodell: 'altersteilzeit', agAtzModell: 'teilzeit' }),
    ],
    ['Vorruhestand', person({ status: 'ruhestand' }), vorruhestand()],
    [
      'ein Freiwilligendienst',
      person({ status: 'dienst' }),
      employer({ agBeschaeftigungsart: 'freiwilligendienst', agMonatsentgelt: '500.00' }),
    ],
    ['ein Urlaubssemester', student({ ...STUDENT_JOB, urlaubssemester: true }), werkstudent()],
    ['eine Promotion', student({ ...STUDENT_JOB, studienArt: 'promotion' }), werkstudent()],
    ['ein duales Studium', student({ ...STUDENT_JOB, studienArt: 'dual' }), werkstudent()],
    [
      'ein Werkstudent mit mehr als 20 Wochenstunden',
      student(STUDENT_JOB),
      werkstudent({ agVorlesungszeitStunden: '25.00', agRandzeiten: true }),
    ],
    [
      'eine ruhende Beschäftigung',
      person({ ...HELP, ...withJobs(job()), ruhendeBeschaeftigung: 'unbezahlterUrlaub' }),
      twoMonths(),
    ],
    ['Elternzeit', person({ ...withJobs(job()), ...MINI, elternzeitAnderswo: true }), minijob()],
    ['eine Aushilfe einer Arbeitslosen', person({ ...HELP, status: 'arbeitslos' }), twoMonths()],
    ['über der JAEG durch eine Änderung', person(), employer({ ...BONUS, ...change })],
    ['privat versichert unter der JAEG', person(PKV), employer()],
    [
      'eine Befreiung von der Krankenversicherungspflicht',
      person({ ...PKV, kvBefreiung: 'ja' }),
      employer(BONUS),
    ],
    ['ein Versorgungswerk', person({ versorgungswerk: 'befreit' }), employer()],
    [
      'in einem anderen Staat versichert',
      person(),
      employer({ agAuslandSvBetrieb: true, agSvAusland: true }),
    ],
    [
      'eine feste Stelle unter 15 Wochenstunden neben Arbeitslosengeld',
      person(JOBLESS),
      employer({ agWochenstunden: '12.00', agMonatsentgelt: '900.00' }),
    ],
    ['eine feste Stelle für 500 €', person(), employer({ agMonatsentgelt: '500.00' })],
    ...['12.00', '14.99'].map((agWochenstunden): [string, Answers, Answers] => [
      `über der JAEG mit ${agWochenstunden} Wochenstunden neben Arbeitslosengeld`,
      person(JOBLESS),
      employer({ ...BONUS, agWochenstunden }),
    ]),
    [
      'über der JAEG in Teilzeit mit unbekannten Stunden neben Arbeitslosengeld',
      person(JOBLESS),
      employer({ ...BONUS, agArbeitszeitmodell: 'anderes', agWochenstunden: null }),
    ],
    [
      'eine Ausbildung unter 15 Wochenstunden neben Arbeitslosengeld',
      person(JOBLESS),
      training({ ...allowance('900.00'), agWochenstunden: '12.00' }),
    ],
    ['eine Ausbildung für 300 €', person(), training(allowance('300.00'))],
    ...['0.00', '200.00', '325.00'].flatMap((amount): [string, Answers, Answers][] => [
      [
        `eine Ausbildung mit ${amount} € als Monatsentgelt`,
        person(),
        training({ agMonatsentgelt: amount }),
      ],
      [
        `eine Ausbildung mit ${amount} € im Stundenlohn`,
        person(),
        training({
          agEntgeltArt: 'stundenlohn',
          agMonatsentgelt: null,
          agErwartetMonat: amount,
        }),
      ],
    ]),
    ...['1958-01-15', '1962-06-06'].flatMap((geburtsdatum): [string, Answers, Answers][] => {
      const retired = { geburtsdatum, bezugRente: true, rentenart: 'altersvoll' };
      return [
        [
          `ein Werkstudent mit Altersvollrente, geboren ${geburtsdatum}`,
          student({ ...STUDENT_JOB, ...retired }),
          werkstudent(),
        ],
        [
          `ein Pflichtpraktikum mit Altersvollrente, geboren ${geburtsdatum}`,
          student({ ...INTERN, ...retired }),
          praktikum({ agPraktikumArt: 'pflichtStudium' }),
        ],
      ];
    }),
    ...[
      ['ein Minijob', person({ ...MINI, rvBefreiungWunsch: 'ja' }), minijob(LATE_REQUEST)],
      [
        'ein Werkstudent mit dem Entgelt eines Minijobs',
        student({ ...STUDENT_JOB, rvBefreiungWunsch: 'ja' }),
        werkstudent({ agMonatsentgelt: '600.00', ...LATE_REQUEST }),
      ],
    ].map(([name, p, a]): [string, Answers, Answers] => [
      `${name as string}, Befreiungsantrag erst im nächsten Monat eingegangen`,
      p as Answers,
      a as Answers,
    ]),
    ...[
      ['eine feste Stelle', person(RAG_NEIN), employer(JULI)],
      ['ein Minijob', person({ ...MINI, ...RAG_NEIN }), minijob(JULI)],
    ].map(([name, p, a]): [string, Answers, Answers] => [
      `${name as string} nach der Regelaltersgrenze laut Geburtsdatum, die Person verneint sie`,
      p as Answers,
      a as Answers,
    ]),
    [
      'eine noch offene Art der Beschäftigung',
      person(),
      employer({ agBeschaeftigungsart: 'pruefen' }),
    ],
  ])('marks %s', (_name, p, a) => {
    expect(rare(p, a)).toBe(true);
  });
});

describe('the mark', () => {
  it('needs the key: the published versions and other forms mark nothing', () => {
    for (const version of ['1.0.0', '1.1.0', '1.2.0', '1.3.0']) {
      const of = formVersion('personalfragebogen', version);
      expect(of.definition.commonCases).toBeUndefined();
      // 1.0.0 did not ask for the occasion yet.
      const answers = Object.entries(employer()).filter(
        ([id]) => id !== 'agAnlass' || version !== '1.0.0',
      );
      expect(rare(person(selfEmployed), Object.fromEntries(answers), of)).toBe(false);
    }
  });

  it('stands only above complete proposals and changes none of them', () => {
    const without = structuredClone(form.definition) as FormDefinition;
    delete without.commonCases;
    const q = withBoth(person(selfEmployed), employer(), form);
    expect(derive(q, form.definition)).toEqual(derive(q, without));
    const missing: Questionnaire = { ...q, parts: { person: q.parts.person ?? [] } };
    expect(rareOf(missing)).toBe(false);
    // A private household with a Minijob is a special case the form refuses.
    expect(rare(person({ ...selfEmployed, ...MINI }), minijob({ agPrivathaushalt: true }))).toBe(
      false,
    );
  });

  it('does not count a case as common whose test is not sure', () => {
    const later = { ...employer(), agBeschaeftigungsbeginn: '2027-03-01' };
    const known = { ...PKV, pkvBestand2026: 'nein' };
    // Between 80.550 € and 84.150 € a year the answer about 31.12.2026 decides (§ 6 Abs. 8 SGB V).
    const pay = { ...later, agMonatsentgelt: '6900.00', agUeberJaeg: true };
    expect(rare(person({ ...known, pkvBestand2026: 'ja' }), pay)).toBe(false);
    expect(rare(person({ ...known, pkvBestand2026: 'unbekannt' }), pay)).toBe(true);
  });
});

describe('what the Kanzlei reads in a common case', () => {
  const reason = (p: Answers, a: Answers) =>
    derive(withBoth(p, a, form), form.definition).find((d) => d.id === 'personengruppe')?.reason;

  it('names the pay of a Minijob without calling an hourly wage a fixed monthly one', () => {
    const hourly = {
      agEntgeltArt: 'stundenlohn',
      agMonatsentgelt: null,
      agErwartetMonat: '500.00',
    };
    expect(reason(person(MINI), minijob(hourly))).toBe(
      'Minijob: regelmäßiges Arbeitsentgelt bis zur Geringfügigkeitsgrenze.',
    );
  });

  it('says what was checked for an Aushilfe instead of pointing to hints that are not there', () => {
    const text = reason(student(HELP), twoMonths());
    expect(text).toContain('weder eine überschrittene Zeitgrenze');
    expect(text).not.toContain('Prüfhinweis');
  });

  it('does not order a Nebeneinkommensbescheinigung where the Arbeitslosengeld ends', () => {
    const message = (a: Answers) =>
      checkHints(withBoth(person(JOBLESS), a, form), form.definition).find(
        (h) => h.id === 'arbeitslosengeld',
      )?.message;
    expect(message(employer())).toMatch(/^Arbeitslosengeld: Ab 15 Wochenstunden, .* endet /);
    expect(message(minijob())).toMatch(/Darunter .*auf Verlangen .*Nebeneinkommensbescheinigung/);
  });
});

describe('where the mark stands', () => {
  const NOW = { local: '2026-11-03T10:00:00.000+01:00', utc: '2026-11-03T09:00:00.000Z' };
  /** The complete questionnaire of the test area in 1.4.0, both parts sealed. */
  const sealed = (more: Answers = {}): Questionnaire => {
    const file = join(
      __dirname,
      '../../manual_tests/startpunkte/personalfragebogen-vollstaendig.json',
    );
    const parsed = parseStartPoint(readJson(file));
    if (!parsed.ok || !isFormStart(parsed.point)) throw new Error('start point');
    const [own, ...others] = parsed.point.parts;
    if (!own) throw new Error('start point');
    const parts = [{ ...own, answers: { ...own.answers, ...more } }, ...others];
    const built = buildStartPoint({ ...parsed.point, parts } as typeof parsed.point, form, {
      questionnaireId: QUESTIONNAIRE_ID,
      nonce: () => '0123456789abcdef0123456789abcdef',
      now: NOW,
      systemNote: note(NOW.local, NOW.utc, ['keyboard']),
    });
    if (!built.ok) throw new Error(built.problems.join('\n'));
    return built.session.questionnaire;
  };
  const COMMON = sealed();
  const RARE = sealed({ versorgungswerk: 'offen', versorgungswerkName: 'Versorgungswerk Muster' });
  const registry = registryOf([form]);
  afterEach(() => vi.unstubAllGlobals());
  const once = (text: string) => text.split(RARE_CASE).length - 1;

  it('at the Kanzlei, once above the proposals', () => {
    const [group] = mergeSources([{ questionnaire: RARE, fileSha256: 'a'.repeat(64) }], {
      registry,
    }).groups;
    expect(group?.rareCase).toBe(true);
    const shown = (questionnaire: Questionnaire) => {
      const { inbox } = addToInbox(EMPTY_INBOX, {
        name: 'Personalfragebogen.pdf',
        fileSha256: 'a'.repeat(64),
        questionnaire,
        form,
        origin: 'published',
        received: { ...NOW, timeZone: 'Europe/Berlin' },
      });
      return renderToStaticMarkup(
        createElement(KanzleiScreen, {
          registry,
          initialInbox: inbox,
          onFilled: () => undefined,
          onLinkTyped: () => undefined,
          onBack: () => undefined,
        }),
      );
    };
    vi.stubGlobal('location', new URL('https://fragebogen.example/'));
    const screen = shown(RARE);
    expect(once(screen)).toBe(1);
    expect(screen.indexOf(RARE_CASE)).toBeLessThan(screen.indexOf('Vorschläge (die App'));
    expect(shown(COMMON)).toContain('Vorschläge (die App');
    expect(once(shown(COMMON))).toBe(0);
  });

  it('on the check sheet of the PDF, once above the proposals', async () => {
    const font = (name: string) =>
      new Uint8Array(readFileSync(new URL(`../../assets/fonts/${name}`, import.meta.url)));
    const fonts = {
      sans: font('NotoSans-Regular.subset.ttf'),
      bold: font('NotoSans-SemiBold.subset.ttf'),
      mono: font('NotoSansMono-Regular.subset.ttf'),
    };
    const text = async (questionnaire: Questionnaire) => {
      const { bytes } = await writeQuestionnairePdf(
        { questionnaire, form, origin: 'published', config: {}, created: NOW },
        fonts,
      );
      const { lines } = await readPdfText(pdfjs as unknown as PdfJsLike, bytes);
      return lines.join('\n');
    };
    const marked = await text(RARE);
    expect(once(marked)).toBe(1);
    expect(marked.indexOf(RARE_CASE)).toBeLessThan(marked.indexOf('Vorschlag Personengruppe'));
    expect(once(await text(COMMON))).toBe(0);
  }, 300_000);

  it('in the hand-over with the proposals to check, never in the import file', () => {
    const parsed = parseExportMappings(structuredClone(mappingsRaw));
    const mapping = parsed.ok ? parsed.mappings[0] : undefined;
    if (!mapping) throw new Error('mapping');
    const built = (q: Questionnaire) =>
      buildLugImport(q, form.definition, mapping, {
        mandantennummer: '12',
        mitarbeiternummer: '42',
        mode: 'neu',
        inputs: { lohnart: '200', kasse: '12345678' },
      });
    const { text, checks } = built(RARE);
    expect(checks[0]).toBe(RARE_CASE);
    expect(checks.slice(1)).not.toContain(RARE_CASE);
    expect(text).toBeDefined();
    expect(text).not.toContain('Seltene');
    expect(built(COMMON).checks).not.toContain(RARE_CASE);
  });
});

describe('definition rules', () => {
  const problems = (edit: (d: FormDefinition) => void) => {
    const draft = structuredClone(form.definition) as FormDefinition;
    edit(draft);
    const parsed = parseFormDefinition(draft);
    return parsed.ok ? [] : parsed.issues.map((i) => `${i.path} ${i.message}`);
  };
  const first = (d: FormDefinition) => {
    const entry = d.commonCases?.cases[0];
    if (!entry) throw new Error('no case');
    return entry;
  };

  it.each<[string, (d: FormDefinition) => void, string]>([
    [
      'an unknown field',
      (d) => void (first(d).when = { field: 'gibtEsNicht', equals: true }),
      '$.commonCases.cases[0].when.field unknown field "gibtEsNicht"',
    ],
    [
      'an unknown test',
      (d) => void (first(d).test = { fn: 'gibtEsNicht', args: ['status'] }),
      '$.commonCases.cases[0].test',
    ],
    [
      'a case that always holds',
      (d) => {
        delete first(d).when;
        delete first(d).test;
      },
      '$.commonCases.cases[0] a hint needs a condition or a test',
    ],
    ['the same id twice', (d) => void d.commonCases?.cases.push(first(d)), 'duplicate hint id'],
    [
      'an unknown key',
      (d) => void Object.assign(first(d), { message: 'x' }),
      '$.commonCases.cases[0]',
    ],
    ['no case at all', (d) => void (d.commonCases = { cases: [] }), '$.commonCases.cases'],
    ['no proposals', (d) => void delete d.derivations, 'common cases need derivations'],
  ])('refuses %s', (_name, edit, message) => {
    expect(problems(edit)).toEqual(expect.arrayContaining([expect.stringContaining(message)]));
  });
});

describe('how many are marked', () => {
  it('in the variant grid: every common one listed', () => {
    const variants = variantsOf(form);
    const common = variants.filter((v) => !rareOf(v.questionnaire));
    expect(variants).toHaveLength(104);
    expect(common.map(variantName)).toMatchInlineSnapshot(`
      [
        "sv-pflichtig, 1.500 € (Übergangsbereich) · Arbeitnehmer/in, gesetzlich",
        "sv-pflichtig, 1.500 € (Übergangsbereich) · Altersvollrente vor der Regelaltersgrenze",
        "sv-pflichtig, 1.500 € (Übergangsbereich) · Altersvollrente nach der Regelaltersgrenze",
        "sv-pflichtig, 1.500 € (Übergangsbereich) · mit einem anderen Minijob (300 €)",
        "sv-pflichtig, 3.000 € · Arbeitnehmer/in, gesetzlich",
        "sv-pflichtig, 3.000 € · Altersvollrente vor der Regelaltersgrenze",
        "sv-pflichtig, 3.000 € · Altersvollrente nach der Regelaltersgrenze",
        "sv-pflichtig, 3.000 € · mit einem anderen Minijob (300 €)",
        "sv-pflichtig, 7.500 € (über der JAEG), Firmenzahler · Arbeitnehmer/in, gesetzlich",
        "sv-pflichtig, 7.500 € (über der JAEG), privat · Arbeitnehmer/in, privat",
        "Minijob, 450 € · Arbeitnehmer/in, gesetzlich · RV-Befreiung nein",
        "Minijob, 450 € · Arbeitnehmer/in, gesetzlich · RV-Befreiung ja",
        "Minijob, 450 € · Arbeitnehmer/in, privat · RV-Befreiung nein",
        "Minijob, 450 € · Arbeitnehmer/in, privat · RV-Befreiung ja",
        "Minijob, 450 € · Arbeitnehmer/in mit Hauptbeschäftigung · RV-Befreiung nein",
        "Minijob, 450 € · Arbeitnehmer/in mit Hauptbeschäftigung · RV-Befreiung ja",
        "Minijob, 450 € · Schüler/in (allgemeinbildende Schule) · RV-Befreiung nein",
        "Minijob, 450 € · Schüler/in (allgemeinbildende Schule) · RV-Befreiung ja",
        "Minijob, 450 € · Student/in · RV-Befreiung nein",
        "Minijob, 450 € · Student/in · RV-Befreiung ja",
        "Minijob, 450 € · Altersvollrente vor der Regelaltersgrenze · RV-Befreiung nein",
        "Minijob, 450 € · Altersvollrente vor der Regelaltersgrenze · RV-Befreiung ja",
        "Minijob, 450 € · Altersvollrente nach der Regelaltersgrenze · RV-Befreiung nein",
        "Minijob, 450 € · Altersvollrente nach der Regelaltersgrenze · RV-Befreiung ja",
        "Minijob, 450 € · arbeitslos mit Arbeitslosengeld · RV-Befreiung nein",
        "Minijob, 450 € · arbeitslos mit Arbeitslosengeld · RV-Befreiung ja",
        "Minijob mit Stundenlohn, erwartet 500 € im Monat · Arbeitnehmer/in, gesetzlich · RV-Befreiung nein",
        "Minijob mit Stundenlohn, erwartet 500 € im Monat · Arbeitnehmer/in, gesetzlich · RV-Befreiung ja",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, gesetzlich · RV-Befreiung nein",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, gesetzlich · RV-Befreiung ja",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, privat · RV-Befreiung nein",
        "Minijob, 603 € (Grenze) · Arbeitnehmer/in, privat · RV-Befreiung ja",
        "kurzfristige Aushilfe, 1.500 € · Schüler/in (allgemeinbildende Schule)",
        "kurzfristige Aushilfe, 1.500 € · Student/in",
        "Ausbildung, 900 € · Arbeitnehmer/in, gesetzlich",
        "Pflichtpraktikum im Studium, 900 € · Student/in",
        "Werkstudent/in, 1.200 € · Student/in",
        "Werkstudent/in nur in den Semesterferien, 1.200 € · Student/in",
      ]
    `);
  });

  it('and none unmarked asks for a check because of a rare circumstance', () => {
    const checked = variantsOf(form).filter(
      (v) => !rareOf(v.questionnaire) && [v.pgr, v.bgr, v.uebergang].some((d) => d?.check),
    );
    // The persons of the grid leave the question about earlier jobs of the year open.
    expect(checked.map(variantName)).toEqual([
      'kurzfristige Aushilfe, 1.500 € · Schüler/in (allgemeinbildende Schule)',
      'kurzfristige Aushilfe, 1.500 € · Student/in',
    ]);
  });

  it('in the official and published examples', () => {
    const known = new Set(
      form.definition.sections.flatMap((s) => s.fields.map((field) => field.id)),
    );
    // A question only an older version asked is left out.
    const asked = (answers: Answers) =>
      Object.fromEntries(Object.entries(answers).filter(([id]) => known.has(id)));
    const count = (name: string) => {
      const { faelle } = readJson(join(__dirname, '../fixtures/sv-vorgaben', `${name}.json`)) as {
        faelle: { person: Answers; arbeitgeber: Answers }[];
      };
      const marked = faelle.filter((c) => rare(asked(c.person), asked(c.arbeitgeber)));
      return `${name}: ${marked.length} of ${faelle.length}`;
    };
    expect(['faelle', 'kassen', 'kurse', 'aok'].map(count)).toMatchInlineSnapshot(`
      [
        "faelle: 61 of 85",
        "kassen: 49 of 77",
        "kurse: 51 of 78",
        "aok: 11 of 16",
      ]
    `);
  });
});
