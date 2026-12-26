// A case of the reference calculator as the answers of person and employer, and what the app makes of them.
import { derive, isRareCase, type DerivationResult } from '../../src/logic/derivations';
import { activeExclusions, checkHints } from '../../src/logic/hints';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { FieldValue, FormDefinition, Questionnaire } from '../../src/logic/model';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';
import type { Answers } from '../support/svCase';
import { letzterTag, plusTage, type Fall } from './svAusbildungRechner';

const euro = (cents: number) => (cents / 100).toFixed(2);
const zahl = (n: number) => n.toFixed(2);

const GEBOREN = {
  student: '2003-05-17',
  schueler: '2008-03-01',
  schulende: '2007-03-01',
  studienbewerber: '2006-03-01',
  arbeitnehmer: '1990-05-17',
  haushalt: '1985-05-17',
} as const;
const VEREINBART = {
  aushilfe: 'aushilfe',
  werkstudent: 'werkstudent',
  praktikum: 'praktikum',
  pflichtpraktikum: 'praktikum',
  vorpraktikum: 'praktikum',
  schulpraktikum: 'praktikum',
  ausbildung: 'ausbildung',
  festeStelle: 'festeStelle',
  minijob: 'minijob',
} as const;

export function angabenDerPerson(fall: Fall): Answers {
  const { person, art, frueher = [], ueber20 = [], neben } = fall;
  const genannt = fall.artLautPerson ?? VEREINBART[art];
  const nichtVorgeschrieben = genannt === 'praktikum' && !PFLICHT.includes(art);
  return {
    geburtsdatum: GEBOREN[person],
    status: person,
    ...(person === 'schueler' ? { schulart: fall.schulart ?? 'allgemein' } : {}),
    ...(person === 'schulende' ? { schulendeDatum: '2025-12-19' } : {}),
    ...(person === 'schulende' || person === 'studienbewerber'
      ? { planNachSchule: fall.plan ?? 'studium' }
      : {}),
    ...(person === 'student'
      ? {
          studienArt: 'vollzeit',
          urlaubssemester: false,
          fachsemester: '5',
          ueber20hJahr: ueber20.length > 0,
          ...(ueber20.length > 0
            ? {
                ueber20hZeiten: ueber20.map((zeit, i) => ({
                  rowId: `r${String(i + 1)}`,
                  ueber20hVon: zeit.von,
                  ueber20hBis: zeit.bis,
                  ueber20hStunden: '30.00',
                  ueber20hFerien: true,
                })),
              }
            : {}),
        }
      : {}),
    bezugRente: false,
    bezugPension: false,
    selbstLandwirtschaft: false,
    ...(person === 'student' || person === 'schueler' ? {} : { grundsicherung: false }),
    ...(person === 'arbeitnehmer' ? { elternzeitAnderswo: false } : {}),
    artLautVereinbarung: genannt,
    ...(art === 'praktikum' ? { praktikumArt: 'freiwillig' } : {}),
    ...(PFLICHT.includes(art) ? { praktikumArt: 'pflicht' } : {}),
    ...(person === 'arbeitnehmer' && (genannt === 'aushilfe' || nichtVorgeschrieben)
      ? { ruhendeBeschaeftigung: 'nein' }
      : {}),
    weitereBeschaeftigung: neben !== undefined,
    ...(neben === undefined
      ? {}
      : {
          weitereJobs: [
            {
              rowId: 'r1',
              jobArbeitgeber: 'Andere GmbH',
              jobArt: neben.art,
              jobSeit: neben.von ?? '2025-01-01',
              ...(neben.bis === undefined ? {} : { jobBefristetBis: neben.bis }),
              jobEntgeltMonat: euro(neben.entgelt),
              jobStundenWoche: zahl(neben.wochenstunden),
              ...(neben.art === 'minijob' ? { jobRvBefreit: 'nein' } : {}),
            },
          ],
        }),
    ...(genannt === 'aushilfe' || genannt === 'werkstudent' || nichtVorgeschrieben
      ? {
          vorbeschJahr: frueher.length > 0,
          ...(frueher.length > 0
            ? {
                vorbeschaeftigungen: frueher.map((zeit, i) => ({
                  rowId: `r${String(i + 1)}`,
                  vbArbeitgeber: 'Früher GmbH',
                  vbVon: zeit.von,
                  vbBis: zeit.bis,
                  vbArt: zeit.art,
                  ...(zeit.tage === undefined ? {} : { vbArbeitstage: String(zeit.tage) }),
                  vbEntgeltMonat: euro(zeit.entgelt),
                })),
              }
            : {}),
        }
      : {}),
    krankenversicherung: fall.privat ? 'privat' : 'gesetzlich',
    ...(fall.privat && genannt !== 'aushilfe' && genannt !== 'minijob'
      ? {
          pkvBestand2002: 'nein',
          pkvBestand2026: 'nein',
          gkvLetzte5Jahre: 'ja',
          kvBefreiung: 'nein',
        }
      : {}),
    versorgungswerk: 'nein',
    ...(genannt === 'werkstudent' || genannt === 'minijob' || nichtVorgeschrieben
      ? { rvBefreiungWunsch: fall.rvBefreit ? 'ja' : 'nein' }
      : {}),
  };
}

const PFLICHT: readonly Fall['art'][] = ['pflichtpraktikum', 'vorpraktikum', 'schulpraktikum'];
const WOCHENTAGE = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'] as const;
const STUNDEN = [
  'agStdMo',
  'agStdDi',
  'agStdMi',
  'agStdDo',
  'agStdFr',
  'agStdSa',
  'agStdSo',
] as const;

function arbeitszeitAngaben({ zeit, wochenstunden }: Fall): Answers {
  const modell = { agArbeitszeitmodell: zeit.modell };
  switch (zeit.modell) {
    case 'festeTage':
      return {
        ...modell,
        agArbeitstageFest: zeit.wochentage.map((tag) => WOCHENTAGE[tag]).sort(),
        ...Object.fromEntries(
          zeit.wochentage.map((tag) => [
            STUNDEN[tag],
            zahl(wochenstunden / zeit.wochentage.length),
          ]),
        ),
      };
    case 'schicht':
      return {
        ...modell,
        agZyklusWochen: String(zeit.wochen),
        agArbeitstageZyklus: String(zeit.tage),
        agStundenZyklus: zahl(wochenstunden * zeit.wochen),
      };
    case 'jahresarbeitszeit':
      return {
        ...modell,
        agJahresstunden: zahl(wochenstunden * 52),
        agArbeitstageJahr: String(zeit.tageImJahr),
      };
    case 'abruf':
      return { ...modell, agAbrufWochenstunden: zahl(wochenstunden), agAbrufGrenze: 'keine' };
    case 'monatsstunden':
      return {
        ...modell,
        agMonatsstunden: zahl(wochenstunden * 4.33),
        agArbeitstageProWoche: String(zeit.tageProWoche),
      };
    default:
      return {
        ...modell,
        agWochenstunden: zahl(wochenstunden),
        agArbeitstageProWoche: String(zeit.tageProWoche),
      };
  }
}

export function angabenDesArbeitgebers(fall: Fall): Answers {
  const { art, von, bis, wochenstunden, entgelt } = fall;
  const befristet = bis !== undefined;
  const vorlesungszeit = fall.vorlesungszeitStunden ?? wochenstunden;
  const inDerVorlesungszeit =
    art === 'praktikum' || (art === 'werkstudent' && fall.nurSemesterferien !== true);
  return {
    agAnlass: 'neueinstellung',
    agBeschaeftigungsbeginn: von,
    agVertragsbeginnAbweichend: false,
    agFrueherBeschaeftigt: false,
    agArbeitsortBundesland: 'NW',
    agPrivathaushalt: false,
    agLandwirtschaft: fall.landwirtschaft === true,
    ...(fall.landwirtschaft ? { agFamilieLandwirtschaft: false } : {}),
    ...(art === 'ausbildung'
      ? {
          agEntgeltArt: 'ausbildungsverguetung',
          agAusbildungsverguetung: [{ rowId: 'r1', avJahr: '1', avBetrag: euro(entgelt) }],
        }
      : fall.stundenlohn
        ? {
            agEntgeltArt: 'stundenlohn',
            agStundenlohn: euro(Math.max(1_500, Math.round((entgelt * 3) / (wochenstunden * 13)))),
            agErwartetMonat: euro(entgelt),
          }
        : { agEntgeltArt: 'monatsentgelt', agMonatsentgelt: euro(entgelt) }),
    ...(fall.einmalzahlung === undefined
      ? {}
      : {
          agEinmalzahlungen: [
            {
              rowId: 'r1',
              ezArt: 'weihnachtsgeld',
              ezBetrag: euro(fall.einmalzahlung),
              ezMonat: (bis ?? '2026-11-30').slice(5, 7),
              ezAnspruch: true,
            },
          ],
        }),
    agUeberJaeg: false,
    agBeschaeftigungsart: {
      aushilfe: 'kurzfristig',
      werkstudent: 'werkstudent',
      praktikum: 'praktikum',
      pflichtpraktikum: 'praktikum',
      vorpraktikum: 'praktikum',
      schulpraktikum: 'praktikum',
      ausbildung: 'ausbildung',
      festeStelle: 'svpflichtig',
      minijob: 'minijob',
    }[art],
    ...(art === 'werkstudent' ? { agNurSemesterferien: fall.nurSemesterferien === true } : {}),
    ...(art === 'aushilfe'
      ? {
          agKurzfristigBis: bis,
          agKurzfristigArbeitstage: String(fall.arbeitstage),
          agRahmenvereinbarung: false,
        }
      : {}),
    ...(art === 'praktikum'
      ? {
          agPraktikumArt:
            bis !== undefined && bis <= letzterTag(von, 3) ? 'begleitend' : 'freiwillig',
        }
      : {}),
    ...(art === 'pflichtpraktikum' ? { agPraktikumArt: 'pflichtStudium' } : {}),
    ...(art === 'vorpraktikum' || art === 'schulpraktikum'
      ? { agPraktikumArt: 'pflichtVorNach' }
      : {}),
    ...(VEREINBART[art] === 'praktikum' ? { agPraktikumBis: bis } : {}),
    ...(inDerVorlesungszeit ? { agVorlesungszeitStunden: zahl(vorlesungszeit) } : {}),
    ...(inDerVorlesungszeit && vorlesungszeit > 20
      ? { agRandzeiten: fall.randzeiten === true }
      : {}),
    ...(art === 'ausbildung' ? { agAusserbetrieblich: false, agAusbildungEnde: bis } : {}),
    agBeziehung: 'keine',
    agArbeitnehmerueberlassung: false,
    agBefristet: befristet,
    ...(befristet ? { agBefristungsart: 'kalender', agBefristetBis: bis } : {}),
    ...(befristet && art !== 'aushilfe' && art !== 'minijob' ? { agSaisonarbeit: false } : {}),
    agArbeitszeitform: wochenstunden >= 35 ? 'vollzeit' : 'teilzeit',
    ...arbeitszeitAngaben(fall),
    ...(fall.rvBefreit === undefined || !['werkstudent', 'praktikum', 'minijob'].includes(art)
      ? {}
      : {
          agUnterlagen: ['rvBefreiung'],
          agRvBefreiungEingang:
            fall.rvBefreit === 'rechtzeitig'
              ? von
              : plusTage(letzterTag(`${von.slice(0, 7)}-01`, 1), 5),
        }),
    agVwl: false,
    agBav: 'keine',
  };
}

// ---- The app ----------------------------------------------------------------------------------------

export interface AppErgebnis {
  pgr: string;
  bgr: string;
  uebergang: string;
  /** Reason and facts of a proposal that asks for a check, per key and per digit; missing without one. */
  zweifel: { pgr?: string; ziffern: (string | undefined)[]; uebergang?: string };
  selten: boolean;
  gesperrt: string[];
}

const leer = new WeakMap<RegisteredForm, Questionnaire>();
/** Both parts opened, with the preselections of the form. */
function begonnen(form: RegisteredForm): Questionnaire {
  const bekannt = leer.get(form);
  if (bekannt) return bekannt;
  let q = createQuestionnaire(QUESTIONNAIRE_ID, form);
  for (const role of ['person', 'arbeitgeber']) q = ok(startPart(q, form, role));
  leer.set(form, q);
  return q;
}

/**
 * The answers put straight into the two drafts, as they are stored: a hundred times faster than answering
 * question by question; `dazu`: further answers of the employer. `beantwortet` proves on a sample that the app takes and asks every one of them.
 */
export function fragebogen(fall: Fall, form: RegisteredForm, dazu: Answers = {}): Questionnaire {
  const q = begonnen(form);
  const mit = (role: string, angaben: Answers) =>
    (q.parts[role] ?? []).map((part) => ({
      ...part,
      data: {
        ...part.data,
        ...(Object.fromEntries(
          Object.entries(angaben).filter(([, wert]) => wert !== undefined),
        ) as Record<string, FieldValue>),
      },
    }));
  return {
    ...q,
    parts: {
      ...q.parts,
      person: mit('person', angabenDerPerson(fall)),
      arbeitgeber: mit('arbeitgeber', { ...angabenDesArbeitgebers(fall), ...dazu }),
    },
  };
}

/** The same case answered question by question; an answer the app refuses or does not ask is named. */
export function beantwortet(fall: Fall, form: RegisteredForm) {
  let q = begonnen(form);
  const abgelehnt: string[] = [];
  for (const [role, angaben] of [
    ['person', angabenDerPerson(fall)],
    ['arbeitgeber', angabenDesArbeitgebers(fall)],
  ] as const) {
    let offen = Object.entries(angaben).filter(([, wert]) => wert !== undefined);
    for (let vorher = -1; offen.length !== vorher;) {
      vorher = offen.length;
      offen = offen.filter(([id, wert]) => {
        const ergebnis = setValue(q, form, role, id, wert);
        if (ergebnis.ok) q = ergebnis.questionnaire;
        else if (ergebnis.code !== 'fieldNotAvailable') abgelehnt.push(`${id}: ${ergebnis.code}`);
        return !ergebnis.ok && ergebnis.code === 'fieldNotAvailable';
      });
    }
    abgelehnt.push(...offen.map(([id]) => `${id} wird nicht gefragt`));
  }
  return { q, abgelehnt };
}

export const ZIFFERN = ['bgrKv', 'bgrRv', 'bgrAv', 'bgrPv'] as const;
const einzeln = new WeakMap<FormDefinition, FormDefinition>();
/** The form with the four digits of the Beitragsgruppen as proposals of their own, each with its reason. */
export function mitZiffern(definition: FormDefinition): FormDefinition {
  const bekannt = einzeln.get(definition);
  if (bekannt) return bekannt;
  const wanted = ['personengruppe', 'uebergangsbereich', ...ZIFFERN];
  const neu = {
    ...definition,
    derivations: (definition.derivations ?? []).filter(({ id }) => wanted.includes(id)),
  };
  einzeln.set(definition, neu);
  return neu;
}

export function vorschlag(q: Questionnaire, definition: FormDefinition): AppErgebnis {
  const ergebnisse = derive(q, mitZiffern(definition));
  const von = (id: string): DerivationResult | undefined => ergebnisse.find((r) => r.id === id);
  const wert = (id: string) => von(id)?.value ?? '–';
  const zweifel = (id: string) => {
    const r = von(id);
    return r?.check ? [r.reason, ...r.detail].join(' ') : undefined;
  };
  const pgr = zweifel('personengruppe');
  const uebergang = zweifel('uebergangsbereich');
  return {
    pgr: wert('personengruppe'),
    bgr: ZIFFERN.map(wert).join(''),
    uebergang: wert('uebergangsbereich'),
    zweifel: {
      ...(pgr === undefined ? {} : { pgr }),
      ziffern: ZIFFERN.map(zweifel),
      ...(uebergang === undefined ? {} : { uebergang }),
    },
    selten: isRareCase(q, definition, ergebnisse),
    gesperrt: activeExclusions(q, definition).map(({ id }) => id),
  };
}

/** The check hints as the Kanzlei reads them: they may name a doubt as well. */
export const hinweise = (q: Questionnaire, definition: FormDefinition) =>
  checkHints(q, definition).map(({ id, message, detail }) => ({
    id,
    text: [message, ...detail].join(' '),
  }));
