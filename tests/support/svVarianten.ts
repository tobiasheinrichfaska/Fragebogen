// The variant grid of the SV proposals: persons, jobs and one variant through a form version. Shared by
// the report of the Personalfragebogen 1.0.0 (tests/forms/svQualitaet.test.ts) and the count of rare
// cases (tests/forms/selteneFaelle.test.ts, version of svRegeln.ts). Fictitious data.
import { derive, type DerivationResult } from '../../src/logic/derivations';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { QUESTIONNAIRE_ID } from './sample';

type Answers = Record<string, unknown>;

/** Answers in order; one the form does not ask in this case is noted, not forced. */
function filled(
  q: Questionnaire,
  form: RegisteredForm,
  role: string,
  values: Answers,
  skipped: string[],
) {
  let current = q;
  const started = startPart(current, form, role);
  if (!started.ok) throw new Error(started.code);
  current = started.questionnaire;
  for (const [id, raw] of Object.entries(values)) {
    const result = setValue(current, form, role, id, raw);
    if (result.ok) current = result.questionnaire;
    else if (result.code === 'fieldNotAvailable') skipped.push(id);
    else throw new Error(`${role}.${id}: ${result.code} ${result.detail.join(' ')}`);
  }
  return current;
}

export interface Person {
  label: string;
  answers: Answers;
}

const GKV = { krankenversicherung: 'gesetzlich' };
export const PERSONS: Record<string, Person> = {
  arbeitnehmer: {
    label: 'Arbeitnehmer/in, gesetzlich',
    answers: { geburtsdatum: '1990-05-17', status: 'arbeitnehmer', ...GKV },
  },
  arbeitnehmerPkv: {
    label: 'Arbeitnehmer/in, privat',
    answers: { geburtsdatum: '1990-05-17', status: 'arbeitnehmer', krankenversicherung: 'privat' },
  },
  hauptjob: {
    label: 'Arbeitnehmer/in mit Hauptbeschäftigung',
    answers: {
      geburtsdatum: '1990-05-17',
      status: 'arbeitnehmer',
      weitereBeschaeftigung: true,
      weitereJobs: [
        {
          rowId: 'r1',
          jobArbeitgeber: 'Hauptarbeitgeber GmbH',
          jobArt: 'svpflichtig',
          jobSeit: '2020-01-01',
          jobEntgeltMonat: '3.000,00',
        },
      ],
      ...GKV,
    },
  },
  schueler: {
    label: 'Schüler/in (allgemeinbildende Schule)',
    answers: { geburtsdatum: '2009-03-01', status: 'schueler', schulart: 'allgemein', ...GKV },
  },
  student: {
    label: 'Student/in',
    answers: {
      geburtsdatum: '2003-03-01',
      status: 'student',
      studienArt: 'vollzeit',
      hochschule: 'Beispiel-Hochschule',
      urlaubssemester: false,
      fachsemester: '3',
      ueber20hJahr: false,
      ...GKV,
    },
  },
  vollrenteVorRag: {
    label: 'Altersvollrente vor der Regelaltersgrenze',
    answers: {
      geburtsdatum: '1962-02-01',
      status: 'ruhestand',
      bezugRente: true,
      bezugPension: false,
      rentenart: 'altersvoll',
      renteSeit: '2025-03-01',
      ...GKV,
    },
  },
  vollrenteNachRag: {
    label: 'Altersvollrente nach der Regelaltersgrenze',
    answers: {
      geburtsdatum: '1958-01-15',
      status: 'ruhestand',
      bezugRente: true,
      bezugPension: false,
      rentenart: 'altersvoll',
      renteSeit: '2024-02-01',
      rvVerzicht: 'nein',
      ...GKV,
    },
  },
  vollrenteVerzicht: {
    label: 'Altersvollrente nach der Regelaltersgrenze, Verzicht auf RV-Freiheit',
    answers: {
      geburtsdatum: '1958-01-15',
      status: 'ruhestand',
      bezugRente: true,
      bezugPension: false,
      rentenart: 'altersvoll',
      renteSeit: '2024-02-01',
      rvVerzicht: 'ja',
      ...GKV,
    },
  },
  ragOhneRente: {
    label: 'Regelaltersgrenze erreicht, nie rentenversichert',
    answers: {
      geburtsdatum: '1958-01-15',
      status: 'arbeitnehmer',
      rvNieVersichert: 'nieVersichert',
      rvVerzicht: 'nein',
      ...GKV,
    },
  },
  emVoll: {
    label: 'Rente wegen voller Erwerbsminderung',
    answers: {
      geburtsdatum: '1975-06-01',
      status: 'arbeitnehmer',
      bezugRente: true,
      rentenart: 'emVoll',
      renteSeit: '2023-01-01',
      ...GKV,
    },
  },
  beamter: {
    label: 'Beamter/Beamtin mit Beihilfe, privat',
    answers: {
      geburtsdatum: '1980-01-01',
      status: 'beamter',
      elternzeitAnderswo: false,
      beamtBeihilfe: true,
      krankenversicherung: 'privat',
    },
  },
  pensionaer: {
    label: 'Pensionär/in wegen Alters mit Beihilfe, privat',
    answers: {
      geburtsdatum: '1958-01-15',
      status: 'ruhestand',
      bezugPension: true,
      beamtBeihilfe: true,
      pensionArt: 'alter',
      rvVerzicht: 'nein',
      krankenversicherung: 'privat',
    },
  },
  arbeitslos: {
    label: 'arbeitslos mit Arbeitslosengeld',
    answers: {
      geburtsdatum: '1985-01-01',
      status: 'arbeitslos',
      grundsicherung: false,
      leistungArbeitslos: 'arbeitslosengeld',
      arbeitsuchendSeit: '2026-05-01',
      ...GKV,
    },
  },
  zweiterMinijob: {
    label: 'mit einem anderen Minijob (300 €)',
    answers: {
      geburtsdatum: '1990-05-17',
      status: 'arbeitnehmer',
      weitereBeschaeftigung: true,
      weitereJobs: [
        {
          rowId: 'r1',
          jobArbeitgeber: 'Anderer Arbeitgeber',
          jobArt: 'minijob',
          jobSeit: '2025-01-01',
          jobEntgeltMonat: '300,00',
          jobRvBefreit: 'nein',
        },
      ],
      ...GKV,
    },
  },
  hauptjobUndMinijob: {
    label: 'Hauptbeschäftigung und schon ein anderer Minijob',
    answers: {
      geburtsdatum: '1990-05-17',
      status: 'arbeitnehmer',
      weitereBeschaeftigung: true,
      weitereJobs: [
        {
          rowId: 'r1',
          jobArbeitgeber: 'Hauptarbeitgeber GmbH',
          jobArt: 'svpflichtig',
          jobSeit: '2020-01-01',
          jobEntgeltMonat: '3.000,00',
        },
        {
          rowId: 'r2',
          jobArbeitgeber: 'Anderer Arbeitgeber',
          jobArt: 'minijob',
          jobSeit: '2025-01-01',
          jobEntgeltMonat: '300,00',
          jobRvBefreit: 'nein',
        },
      ],
      ...GKV,
    },
  },
  teilrente: {
    label: 'Altersteilrente vor der Regelaltersgrenze',
    answers: {
      geburtsdatum: '1962-02-01',
      status: 'arbeitnehmer',
      bezugRente: true,
      rentenart: 'altersteil',
      renteSeit: '2025-03-01',
      ...GKV,
    },
  },
  ragUnklar: {
    label: 'Regelaltersgrenze 2026 erreicht, „weiß ich nicht“ angegeben',
    answers: {
      geburtsdatum: '1960-03-15',
      status: 'arbeitnehmer',
      ragErreicht: 'unbekannt',
      ...GKV,
    },
  },
  beamterGkv: {
    label: 'Beamter/Beamtin mit Beihilfe, gesetzlich (freiwillig)',
    answers: {
      geburtsdatum: '1980-01-01',
      status: 'beamter',
      elternzeitAnderswo: false,
      beamtBeihilfe: true,
      ...GKV,
    },
  },
  dienst: {
    label: 'Freiwilligendienst',
    answers: { geburtsdatum: '2006-01-01', status: 'dienst', dienstBis: '2027-08-31', ...GKV },
  },
  vorruhestand: {
    label: 'Vorruhestand (ohne Rente)',
    answers: { geburtsdatum: '1964-01-01', status: 'ruhestand', bezugPension: false, ...GKV },
  },
};

export interface Job {
  label: string;
  /** What the person calls it. */
  art: string;
  employer: Answers;
  persons: string[];
}

const pay = (betrag: string, art: string, more: Answers = {}): Answers => ({
  agEntgeltArt: 'monatsentgelt',
  agMonatsentgelt: betrag,
  agUeberJaeg: false,
  agBeschaeftigungsart: art,
  ...more,
});
const azubi = (betrag: string, art = 'ausbildung'): Answers => ({
  agEntgeltArt: 'ausbildungsverguetung',
  agAusbildungsverguetung: [
    { rowId: 'r1', avJahr: '1', avBetrag: betrag, avGueltigAb: '2026-09-01' },
  ],
  agUeberJaeg: false,
  agBeschaeftigungsart: art,
  ...(art === 'ausbildung' ? { agAusserbetrieblich: false } : {}),
});
// Two months, 40 working days: within the time limit (Geringfügigkeits-Richtlinien B 2.3).
const AUSHILFE: Answers = {
  agKurzfristigBis: '31.12.2026',
  agKurzfristigArbeitstage: '40',
  agRahmenvereinbarung: false,
  agBefristet: true,
  agBefristetBis: '31.12.2026',
};
const ALL = Object.keys(PERSONS).filter((id) => !['dienst', 'vorruhestand'].includes(id));
const MINIJOB = ALL.filter((id) => id !== 'teilrente');
const EINFACH = ALL.filter((id) => id !== 'hauptjobUndMinijob');
const MOSTLY = [
  'arbeitnehmer',
  'arbeitnehmerPkv',
  'schueler',
  'student',
  'vollrenteVorRag',
  'vollrenteNachRag',
  'arbeitslos',
  'beamter',
];

export const JOBS: Job[] = [
  {
    label: 'sv-pflichtig, 300 €',
    art: 'festeStelle',
    employer: pay('300,00', 'svpflichtig'),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'sv-pflichtig, 1.500 € (Übergangsbereich)',
    art: 'festeStelle',
    employer: pay('1.500,00', 'svpflichtig'),
    persons: EINFACH,
  },
  {
    label: 'sv-pflichtig, 3.000 €',
    art: 'festeStelle',
    employer: pay('3.000,00', 'svpflichtig'),
    persons: EINFACH,
  },
  {
    label: 'sv-pflichtig, 7.500 € (über der JAEG), Firmenzahler',
    art: 'festeStelle',
    employer: pay('7.500,00', 'svpflichtig', { agUeberJaeg: true, agFirmenzahler: 'firmenzahler' }),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'sv-pflichtig, 7.500 € (über der JAEG), privat',
    art: 'festeStelle',
    employer: pay('7.500,00', 'svpflichtig', {
      agUeberJaeg: true,
      agFirmenzahler: 'nichtFreiwillig',
    }),
    persons: ['arbeitnehmerPkv'],
  },
  { label: 'Minijob, 450 €', art: 'minijob', employer: pay('450,00', 'minijob'), persons: MINIJOB },
  {
    label: 'Minijob mit Stundenlohn, erwartet 500 € im Monat',
    art: 'minijob',
    employer: {
      agEntgeltArt: 'stundenlohn',
      agStundenlohn: '14,00',
      agErwartetMonat: '500,00',
      agUeberJaeg: false,
      agBeschaeftigungsart: 'minijob',
    },
    persons: ['arbeitnehmer'],
  },
  {
    label: 'Minijob, 603 € (Grenze)',
    art: 'minijob',
    employer: pay('603,00', 'minijob'),
    persons: ['arbeitnehmer', 'arbeitnehmerPkv'],
  },
  {
    label: '„Minijob“ mit 650 € (über der Grenze)',
    art: 'minijob',
    employer: pay('650,00', 'minijob'),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'kurzfristige Aushilfe, 500 €',
    art: 'aushilfe',
    employer: pay('500,00', 'kurzfristig', AUSHILFE),
    persons: ['arbeitnehmer', 'arbeitslos'],
  },
  {
    label: 'kurzfristige Aushilfe, 1.500 €',
    art: 'aushilfe',
    employer: pay('1.500,00', 'kurzfristig', AUSHILFE),
    persons: MOSTLY,
  },
  {
    label: 'Ausbildung, 300 € (Geringverdiener)',
    art: 'ausbildung',
    employer: azubi('300,00'),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'Ausbildung, 900 €',
    art: 'ausbildung',
    employer: azubi('900,00'),
    persons: ['arbeitnehmer', 'arbeitnehmerPkv'],
  },
  {
    label: 'duales Studium, 900 €',
    art: 'ausbildung',
    employer: azubi('900,00', 'dualesStudium'),
    persons: ['student'],
  },
  {
    label: 'Pflichtpraktikum im Studium, 900 €',
    art: 'praktikum',
    employer: pay('900,00', 'praktikum', { agPraktikumArt: 'pflichtStudium' }),
    persons: ['student'],
  },
  {
    label: 'vorgeschriebenes Vor- oder Nachpraktikum, 300 €',
    art: 'praktikum',
    employer: pay('300,00', 'praktikum', { agPraktikumArt: 'pflichtVorNach' }),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'vorgeschriebenes Vor- oder Nachpraktikum, 900 €',
    art: 'praktikum',
    employer: pay('900,00', 'praktikum', { agPraktikumArt: 'pflichtVorNach' }),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'freiwilliges Praktikum, 900 €',
    art: 'praktikum',
    employer: pay('900,00', 'praktikum', {
      agPraktikumArt: 'freiwillig',
      agVorlesungszeitStunden: '15',
    }),
    persons: ['student', 'arbeitnehmer'],
  },
  {
    label: 'Werkstudent/in, 1.200 €',
    art: 'werkstudent',
    employer: pay('1.200,00', 'werkstudent', {
      agNurSemesterferien: false,
      agVorlesungszeitStunden: '15',
    }),
    persons: ['student'],
  },
  {
    label: 'Werkstudent/in nur in den Semesterferien, 1.200 €',
    art: 'werkstudent',
    employer: pay('1.200,00', 'werkstudent', { agNurSemesterferien: true }),
    persons: ['student'],
  },
  {
    label: 'Altersteilzeit, 3.000 €',
    art: 'festeStelle',
    employer: pay('3.000,00', 'svpflichtig', {
      agArbeitszeitform: 'teilzeit',
      agArbeitszeitmodell: 'altersteilzeit',
      agAtzModell: 'block',
      agAtzVon: '2026-11-01',
      agAtzBis: '2030-10-31',
      agAtzVorherStunden: '40',
    }),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'Art der Beschäftigung „Bitte prüfen lassen“, 1.000 €',
    art: 'unbekannt',
    employer: pay('1.000,00', 'pruefen'),
    persons: ['arbeitnehmer'],
  },
  {
    label: 'Freiwilligendienst, 500 €',
    art: 'freiwilligendienst',
    employer: pay('500,00', 'freiwilligendienst'),
    persons: ['dienst'],
  },
  {
    label: 'Vorruhestandsgeld, 1.500 €',
    art: 'vorruhestand',
    employer: {
      agEntgeltArt: 'keines',
      agUeberJaeg: false,
      agBeschaeftigungsart: 'vorruhestand',
      agVorruhestandBis: '2028-12-31',
      agVorruhestandBetrag: '1.500,00',
    },
    persons: ['vorruhestand'],
  },
];

export interface Variant {
  questionnaire: Questionnaire;
  job: Job;
  person: string;
  rvBefreiung?: string;
  pgr: DerivationResult | undefined;
  bgr: DerivationResult | undefined;
  uebergang: DerivationResult | undefined;
  skipped: string[];
}

function run(form: RegisteredForm, job: Job, person: string, rvBefreiung?: string): Variant {
  const skipped: string[] = [];
  const answers: Answers = {
    weitereBeschaeftigung: false,
    ...PERSONS[person]?.answers,
    artLautVereinbarung: job.art,
    ...(job.art === 'praktikum'
      ? { praktikumArt: job.employer.agPraktikumArt === 'freiwillig' ? 'freiwillig' : 'pflicht' }
      : {}),
    ...(rvBefreiung === undefined ? {} : { rvBefreiungWunsch: rvBefreiung }),
  };
  let q = createQuestionnaire(QUESTIONNAIRE_ID, form);
  q = filled(q, form, 'person', answers, skipped);
  q = filled(
    q,
    form,
    'arbeitgeber',
    {
      agBeschaeftigungsbeginn: '02.11.2026',
      ...job.employer,
      ...('agBefristet' in job.employer ? {} : { agBefristet: false }),
    },
    skipped,
  );
  const results = new Map(derive(q, form.definition).map((d) => [d.id, d] as const));
  return {
    questionnaire: q,
    job,
    person,
    ...(rvBefreiung === undefined ? {} : { rvBefreiung }),
    pgr: results.get('personengruppe'),
    bgr: results.get('beitragsgruppen'),
    uebergang: results.get('uebergangsbereich'),
    skipped,
  };
}

/** Every variant of the grid; a Minijob with and without the wish for the RV exemption. */
export const variantsOf = (form: RegisteredForm): Variant[] =>
  JOBS.flatMap((job) =>
    job.persons.flatMap((person) =>
      job.art === 'minijob'
        ? ['nein', 'ja'].map((rv) => run(form, job, person, rv))
        : [run(form, job, person)],
    ),
  );

export const variantName = (v: Variant) =>
  `${v.job.label} · ${PERSONS[v.person]?.label ?? v.person}${v.rvBefreiung ? ` · RV-Befreiung ${v.rvBefreiung}` : ''}`;
