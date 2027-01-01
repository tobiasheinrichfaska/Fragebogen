// Check hints (Prüfhinweise) for the recipient of the questionnaire (research 2026-10-30): the app collects
// the facts, people decide the status. A hint combines answers of any roles and named tests (pure
// functions, e.g. the Regelaltersgrenze from the birth date). Informational only — hints never
// block and are never sealed, so verification stays independent of other roles.
import { calendarEntries, describeCalendar, entriesOutside, entryText, weekday } from './calendar';
import { describeCondition, evaluateCondition, forEachLeaf } from './conditions';
import { ageOn, dayNumber, formatGermanDate, isIsoDate, isIsoMonth, MONTH_NAMES } from './dates';
import { placeholderIds, quotedValue, rowName, titleColumns } from './display';
import { fieldLabelIn, fieldsById, roleLabel, takenOverValue, visibility } from './form';
import { tableRows } from './interview';
import { firstNamed, shortLabel } from './issues';
import { canonicalize } from './jcs';
import {
  berufsmaessigNachVorbeschaeftigungen,
  entgeltImSelbenMonat,
  KURZFRISTIG_ARBEITSTAGE,
  KURZFRISTIG_ARBEITSTAGE_LANDWIRTSCHAFT,
  wenigsteArbeitstage,
  regelmaessig,
  addDays,
  endOfMonths,
  letzterTagDerZeitgrenze,
  zeitgrenze,
  type ShortTermJob,
} from './kurzfristig';
import { columnShown } from './normalize';
import { availableOptions } from './optionConditions';
import { listCodesOf, optionsOf, validityByName, validityNote, validOn } from './options';
import type {
  CheckHint,
  Condition,
  FieldDefinition,
  FieldId,
  FieldType,
  FieldValue,
  FormDefinition,
  IsoDate,
  Questionnaire,
  RoleId,
} from './model';
import {
  GERINGVERDIENERGRENZE,
  RECHENGROESSEN,
  UEBERGANGSBEREICH_OBERGRENZE,
} from './data/rechengroessen';
import { PLZ_FORMATE } from './data/plzFormate';
import { SEPA_LAENDER } from './data/sepaLaender';
import { payrollHints, payrollMonth, type PayrollHint } from './payrollHints';
import { monthAfter, regelaltersgrenze } from './regelaltersgrenze';

export interface HintResult {
  id: string;
  message: string;
  source?: string;
  /** Computed facts behind the hint, e.g. the day the Regelaltersgrenze is reached. */
  detail: string[];
}

/** A check hint as the Kanzlei reads it: the message, its facts and where it comes from. */
export function hintLine(hint: HintResult): string {
  return (
    [hint.message, ...hint.detail].join(' ') +
    (hint.source === undefined ? '' : ` (${hint.source})`)
  );
}

interface HintTest {
  args: readonly FieldType[];
  /**
   * How many of the last arguments a form may leave out — added to a test after a form version that
   * uses it was frozen (e.g. the answer about 31.12.2026, 2026-11-15). A left-out one reads as
   * unanswered.
   */
  optional?: number;
  /** German clause for the catalogue, from the argument labels. */
  describe: (labels: readonly string[]) => string;
  /**
   * undefined when an argument is missing — the hint is then not shown. `uncertain`: the test could
   * not decide for sure (e.g. a year without Rechengrößen); a derivation then asks for a check.
   * `takenUp`: the first entry with this employer where an existing job only changes on its start
   * day (`Values.takenUp`).
   */
  run: (
    values: readonly FieldValue[],
    takenUp?: IsoDate,
  ) => { holds: boolean; detail: string[]; uncertain?: boolean } | undefined;
}

function germanMonth(month: string): string {
  const [year = '', number = '1'] = month.split('-');
  return `${MONTH_NAMES[Number(number) - 1] ?? number} ${year}`;
}

/** Regelaltersgrenze of `birth` compared with a reference day (e.g. the start of employment). */
function ragTest(
  holds: (reached: IsoDate, on: IsoDate) => boolean,
  describe: (birth: string, on: string) => string,
): HintTest {
  return {
    args: ['date', 'date'],
    describe: ([birth = '', on = '']) => describe(birth, on),
    run: ([birth, on]) => {
      if (typeof birth !== 'string' || typeof on !== 'string' || !isIsoDate(on)) return undefined;
      const reached = regelaltersgrenze(birth);
      if (!reached) return undefined;
      return {
        holds: holds(reached, on),
        detail: [
          `Regelaltersgrenze laut Geburtsdatum: ${formatGermanDate(reached)}; Folgemonat: ${germanMonth(monthAfter(reached))}.`,
        ],
      };
    },
  };
}

const oneYearLater = (date: IsoDate): IsoDate => {
  const [year = 0, rest = ''] = [Number(date.slice(0, 4)), date.slice(4)];
  return `${String(year + 1).padStart(4, '0')}${rest === '-02-29' ? '-02-28' : rest}` as IsoDate;
};

/** A stored money value ("1234.56") or a column of them (summed) in cents; null = nothing. */
function cents(value: FieldValue): number | undefined {
  if (value === null) return undefined;
  if (Array.isArray(value)) {
    const parts = value.map(cents).filter((part): part is number => part !== undefined);
    return parts.length === 0 ? undefined : parts.reduce((a, b) => a + b, 0);
  }
  if (typeof value !== 'string' || !/^\d+(?:\.\d{2})?$/.test(value)) return undefined;
  const [euros = '0', rest = '00'] = value.split('.');
  return Number(euros) * 100 + Number(rest);
}

function euro(amount: number): string {
  const [euros = '0', rest = '00'] = (amount / 100).toFixed(2).split('.');
  return `${euros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${rest} €`;
}

/** Stands for the kind of a job at rest: neither a main employment nor a Minijob. */
const RUHEND = 'ruhend';

/** Kinds of other jobs whose pay no contributions are due from: nothing to apportion with. */
const OHNE_BEITRAEGE: readonly FieldValue[] = ['beamter', 'kurzfristig', RUHEND];

/**
 * Own monthly pay plus the monthly pay of other jobs (a table column, summed; may be empty) against
 * a Rechengröße of the year of the start date. A year without data is a hint of its own kind: it
 * holds and says so, never guesses. Without any other job that counts it never holds. Optional, the
 * kinds of the other jobs — civil servants' and short-term ones are left out (§ 22 Abs. 2 SGB IV) —
 * and parental leave, in which the main job at rest is (GfR 2026 B 2.2.2.4).
 */
function overLimit(
  limit: (year: string) => { monthly: number; label: string } | undefined,
  describe: (labels: readonly string[]) => string,
): HintTest {
  return {
    args: ['money', 'money', 'date', 'choice', 'boolean'],
    optional: 2,
    describe,
    run: ([own, others, on, arts, leave]) => {
      const mine = cents(own ?? null);
      if (mine === undefined || typeof on !== 'string' || !isIsoDate(on)) return undefined;
      const kinds = column(withoutResting(arts, others, leave).arts);
      const pays = column(others).filter((_pay, i) => !OHNE_BEITRAEGE.includes(kinds[i] ?? null));
      if (pays.length === 0) return { holds: false, detail: [] };
      const together = mine + (cents(pays) ?? 0);
      const year = on.slice(0, 4);
      const found = limit(year);
      if (!found) {
        return {
          holds: true,
          detail: [
            `Für ${year} sind die Rechengrößen in der App nicht hinterlegt – bitte selbst prüfen (zusammen ${euro(together)} im Monat).`,
          ],
        };
      }
      return {
        holds: together > found.monthly,
        detail: [
          `Zusammen ${euro(together)} im Monat (davon diese Beschäftigung ${euro(mine)}); ${found.label} ${year}: ${euro(found.monthly)} im Monat.`,
        ],
      };
    },
  };
}

const rechengroesse = (year: string, key: 'bbgKvMonat' | 'bbgPvMonat' | 'bbgRvMonat') => {
  const value = RECHENGROESSEN[year]?.[key];
  return value === undefined ? undefined : cents(value);
};

/**
 * From 2027 the JAEG of those exempt and privately insured on 31.12.2026 (§ 6 Abs. 8 SGB V). The
 * Personalfragebogen asks it since its draft 1.1.0 (Tobias 2026-11-15, `y2026`); without an answer
 * („Weiß ich nicht“, or a form version that does not ask) a privately insured person outside the
 * 2002 group earning between this limit and the general one is decided by nobody for sure — this
 * band is returned. Undefined where it cannot matter.
 */
function jaegBestand2026(
  year: string,
  y2002: FieldValue | undefined,
  y2026?: FieldValue,
): number | undefined {
  if (y2002 !== 'nein' && y2002 !== 'unbekannt') return undefined;
  if (y2026 === 'ja' || y2026 === 'nein') return undefined;
  const value = RECHENGROESSEN[year]?.jaegBestand2026Jahr;
  return value === undefined ? undefined : cents(value);
}

/**
 * The JAEG that applies to the person: the special one of § 6 Abs. 7 SGB V for those privately
 * insured on 31.12.2002, from 2027 the one of § 6 Abs. 8 SGB V for those exempt and privately
 * insured on 31.12.2026, else the general one. `value` is undefined for a year without data.
 */
function jaegFor(
  year: string,
  y2002: FieldValue | undefined,
  y2026?: FieldValue,
): { value: number | undefined; label: string; special: boolean } {
  const of = (key: 'jaegJahr' | 'jaegBesondersJahr' | 'jaegBestand2026Jahr') => {
    const value = RECHENGROESSEN[year]?.[key];
    return value === undefined ? undefined : cents(value);
  };
  if (y2002 === 'ja') {
    return {
      value: of('jaegBesondersJahr'),
      label: 'besondere Jahresarbeitsentgeltgrenze (§ 6 Abs. 7 SGB V)',
      special: true,
    };
  }
  const bestand = y2026 === 'ja' ? of('jaegBestand2026Jahr') : undefined;
  if (bestand !== undefined) {
    return {
      value: bestand,
      label: 'Jahresarbeitsentgeltgrenze nach § 6 Abs. 8 SGB V',
      special: true,
    };
  }
  return { value: of('jaegJahr'), label: 'Jahresarbeitsentgeltgrenze', special: false };
}

/** Which JAEG the answers about 31.12.2002 and 31.12.2026 choose, for the catalogue (audit 2026-11-16). */
const whichJaeg = (y2002: string, y2026: string | undefined) =>
  y2026 === undefined
    ? `die besondere, wenn „${y2002}“ Ja ist; ab 2027 bei anderer Antwort zwischen der Grenze nach § 6 Abs. 8 SGB V und der allgemeinen: prüfen`
    : `die besondere, wenn „${y2002}“ Ja ist; ab 2027 die nach § 6 Abs. 8 SGB V, wenn „${y2026}“ Ja ist, und bei „Weiß ich nicht“ zwischen dieser und der allgemeinen: prüfen`;

/** A label of `jaegFor` after „über der“ (audit 2026-11-15: the Minijob texts named no section). */
const dative = (label: string) => label.replace(/^besondere /, 'besonderen ');

const BESTAND_2026_NOTE = (limit: number) =>
  `Über der Jahresarbeitsentgeltgrenze für Personen, die am 31.12.2026 wegen Überschreitens der Grenze versicherungsfrei und privat versichert waren (${euro(limit)} im Jahr, § 6 Abs. 8 SGB V): Traf das zu, ist die Person versicherungsfrei, sonst versicherungspflichtig – bitte prüfen.`;

/**
 * Yearly view of a regular monthly pay: twelve times the month plus the one-off payments the person
 * is entitled to (an amount column filtered by a yes/no column of the same table).
 */
function yearlyPay(monthly: number, oneOff: FieldValue, entitled: FieldValue) {
  const flags = Array.isArray(entitled) ? entitled : [];
  const amounts = Array.isArray(oneOff) ? oneOff : [];
  const extra = amounts.reduce<number>(
    (sum, amount, i) => (flags[i] === true ? sum + (cents(amount) ?? 0) : sum),
    0,
  );
  const yearly = monthly * 12 + extra;
  const facts = `12 × ${euro(monthly)}${extra > 0 ? ` + Einmalzahlungen mit Anspruch ${euro(extra)}` : ''} = ${euro(yearly)} im Jahr`;
  return { yearly, facts };
}

const UEBERGANGSBEREICH_OBERGRENZE_CENT = cents(UEBERGANGSBEREICH_OBERGRENZE) ?? 0;

/** The monthly pay: the fixed amount, else the expected one (only one is asked). */
const ownPay = (fixed: FieldValue | undefined, expected: FieldValue | undefined) =>
  cents(fixed ?? null) ?? cents(expected ?? null);

/** Trailing arguments of the pay tests: kind of bAV, the contracts' contribution and subsidy. */
const UMWANDLUNG_ARGS: readonly FieldType[] = ['choice', 'money', 'money'];

/** What a proposal says that rests on a contract without a stated subsidy ("beides"). */
const UNSTATED_SUBSIDY_NOTE =
  'Ein Vertrag ohne Angabe zum Zuschuss des Arbeitgebers ist dabei ganz als Entgeltumwandlung gerechnet; bitte prüfen, ob der Arbeitgeber ihn finanziert.';

/** What a proposal says that rests on one 4 % limit for all contracts, whatever their kind. */
const OWN_LIMIT_NOTE =
  'Unterstützungskasse und Direktzusage haben eine eigene Grenze von 4 %, und was der Arbeitgeber dort zahlt, ist kein Arbeitsentgelt; gerechnet ist mit einer gemeinsamen Grenze für alle Verträge – bitte den Durchführungsweg prüfen.';

/** What a proposal says when converted pay in several contracts may have two limits of 4 %. */
const TWO_LIMITS_NOTE =
  'Eine Entgeltumwandlung in eine Direktversicherung, eine Pensionskasse oder einen Pensionsfonds und eine in eine Unterstützungskasse oder Direktzusage haben jeweils eine eigene Grenze von 4 %; gerechnet ist mit einer gemeinsamen Grenze für alle Verträge – bitte den Durchführungsweg prüfen.';

/** What a proposal says whose rule in this (frozen) form version reads the gross pay only. */
export const WITHOUT_BAV_NOTE =
  'Das Entgelt ist hier ohne die betriebliche Altersversorgung gerechnet; mit ihr (umgewandeltes Entgelt ist bis 4 % der Beitragsbemessungsgrenze der Rentenversicherung kein Arbeitsentgelt, ein Beitrag des Arbeitgebers darüber schon) ergibt sich ein anderer Vorschlag – bitte prüfen.';

/**
 * What a 121 says for pay converted completely. No official text on it was found (research
 * 2026-12-24, docs/rechtliches.md § 11); the converted pay being no Arbeitsentgelt speaks for "ohne".
 */
const ALL_CONVERTED_NOTE =
  'Das Entgelt ist vollständig umgewandelt. Ist die Umwandlung wirksam, spricht mehr für „ohne Arbeitsentgelt“: dann 102 (Ausbildung, duales Studium) bzw. 105 (Praktikum) und Beitragsgruppen 0110 statt 121 und 1111. Bitte mit der Krankenkasse klären.';

/**
 * What the proposals of a Minijob or a short-term job say for one without any pay: insurance as an
 * employee needs pay (Rundschreiben Studenten und Praktikanten 23.11.2016, Tz. A 3.6 and overview 4).
 */
const UNPAID_NOTE =
  'Kein Arbeitsentgelt: Ohne Entgelt entsteht keine Versicherungspflicht als Arbeitnehmer, und es gibt weder einen Minijob noch eine kurzfristige Beschäftigung zu melden – bitte prüfen, ob überhaupt eine Meldung nötig ist.';

/** Where the answers about the bAV start among the arguments of a pay test; -1 without them. */
const umwandlungAt = (
  types: readonly FieldType[],
  args: readonly FieldValue[],
  kinds: readonly string[],
) =>
  args.findIndex(
    (value, i) =>
      typeof value === 'string' &&
      kinds.includes(value) &&
      UMWANDLUNG_ARGS.every((type, k) => types[i + k] === type),
  );

/** The arguments of a named test read another way, for answers that leave it open. */
export type Reading = (
  types: readonly FieldType[],
  args: readonly FieldValue[],
) => readonly FieldValue[];

/** A reading with more pay than the tests get: what it adds, and what a differing value says. */
export interface PayReading {
  read: Reading;
  /** German, for a list of what a proposal leaves out. */
  adds: string;
  /** The tests do count this pay, only another way. */
  counted?: true;
  note: (value: string) => string;
}

/** What a proposal says that only several such readings together change (audit 2026-12-25). */
export const TOGETHER_NOTE = (readings: readonly PayReading[], value: string) =>
  `${readings.some(({ counted }) => counted) ? 'Nicht oder anders gerechnet sind hier' : 'Nicht mitgerechnet sind'} ${readings.map(({ adds }) => adds).join(' und ')}; erst zusammen führen sie zu „${value}“ – bitte prüfen.`;

/**
 * The arguments of a pay test with every unstated subsidy of "beides" read the other way: the
 * employer pays the whole contract. Other tests and other kinds of bAV: unchanged.
 */
const employerFinanced: Reading = (types, args) => {
  const at = umwandlungAt(types, args, ['beides']);
  const [contributions, subsidies] = [args[at + 1], args[at + 2]];
  if (at < 0 || !Array.isArray(contributions) || !Array.isArray(subsidies)) return args;
  const paid = contributions.map((amount, i) => subsidies[i] ?? amount) as FieldValue;
  return args.map((value, i) => (i === at + 2 ? paid : value));
};

/**
 * `employerFinanced` among the pay the tests leave out: alone it has its note in `OTHER_READINGS`, here it
 * is joined with the others (audit 2026-12-25). Undefined where every contract of "beides" names its subsidy.
 */
export function unstatedSubsidy(
  definition: FormDefinition,
  values: Values,
): PayReading | undefined {
  const types: readonly FieldType[] = ['date', ...UMWANDLUNG_ARGS];
  const args = withBav(definition, values)(types, []);
  if (JSON.stringify(employerFinanced(types, args)) === JSON.stringify(args)) return undefined;
  return {
    read: employerFinanced,
    adds: 'der ganze Beitrag zur betrieblichen Altersversorgung als Leistung des Arbeitgebers, dessen Zuschuss nicht angegeben ist (dann wird nichts umgewandelt)',
    note: () => UNSTATED_SUBSIDY_NOTE,
  };
}

/**
 * The arguments of a pay test with the employer's part taken out of the limit, as for an
 * Unterstützungskasse or Direktzusage it pays: only converted pay counts against the 4 %. The forms
 * do not hand the Durchführungsweg to the tests (audit 2026-12-23).
 */
const ownLimit: Reading = (types, args) => {
  const at = umwandlungAt(types, args, ['arbeitgeber', 'umwandlung', 'beides']);
  if (at < 0) return args;
  if (args[at] === 'arbeitgeber') return args.map((value, i) => (i === at ? 'keine' : value));
  const [contributions, subsidies] = [args[at + 1], args[at + 2]];
  if (!Array.isArray(contributions) || !Array.isArray(subsidies)) return args;
  const converted = contributions.map((value, i) => {
    const amount = cents(value);
    if (amount === undefined) return value;
    return (Math.max(0, amount - (cents(subsidies[i] ?? null) ?? 0)) / 100).toFixed(2);
  }) as FieldValue;
  const none = contributions.map(() => '0.00') as FieldValue;
  return args.map((value, i) => (i === at + 1 ? converted : i === at + 2 ? none : value));
};

/** Kind of bAV that stands for converted pay with two limits of 4 %, only within `twoLimits`. */
const TWO_LIMITS = 'zweiGrenzen';

/**
 * The arguments of a pay test with two limits of 4 % for converted pay, as for a Direktversicherung
 * beside an Unterstützungskasse (§ 1 Abs. 1 S. 1 Nr. 9 SvEV, § 14 Abs. 1 S. 2 SGB IV; audit
 * 2026-12-23). One contract has one limit: unchanged.
 */
const twoLimits: Reading = (types, args) => {
  const at = umwandlungAt(types, args, ['umwandlung', 'beides']);
  const contributions = args[at + 1];
  if (at < 0 || !Array.isArray(contributions) || contributions.length < 2) return args;
  return args.map((value, i) => (i === at ? TWO_LIMITS : value));
};

/**
 * „Weiß ich nicht“ to „am 31.12.2002 privat versichert“ read as „Ja“ in the tests of the JAEG: the
 * tests count it as „Nein“ (audit of December 2026).
 */
const privat2002: Reading = (types, args) => {
  const at =
    types === massgeblicheJaeg.args
      ? JAEG_2002
      : types === WEITERER_MINIJOB_ARGS
        ? MINIJOB_ARGS.length
        : -1;
  return args[at] === 'unbekannt' ? args.map((value, i) => (i === at ? 'ja' : value)) : args;
};
const PRIVAT_2002_NOTE =
  'Ob die Person am 31.12.2002 wegen Überschreitens der Jahresarbeitsentgeltgrenze privat versichert war, ist offen. Traf das zu, gilt die besondere, niedrigere Grenze (§ 6 Abs. 7 SGB V), und der Vorschlag ist ein anderer – bitte klären.';

/**
 * The hours above 20 a week read as lying at the weekend, in the evening or at night, where this job
 * alone keeps within 20 and only another one exceeds them: then the form does not ask when they lie
 * (audit 2026-12-25). A job without an end or above 26 weeks stays without the privilege either way.
 */
const randzeitenOffen: Reading = (types, args) => {
  if (types !== werkstudentenprivileg.args && types !== werkstudentenprivilegMitZeiten.args) {
    return args;
  }
  const own = numberOrUndefined(args[1]);
  return own !== undefined && own <= WERKSTUDENT_STUNDEN && args[2] === null
    ? args.map((value, i) => (i === 2 ? true : value))
    : args;
};
const RANDZEITEN_NOTE =
  'Über 20 Wochenstunden kommt die Person erst mit einer anderen Beschäftigung; wann diese Stunden liegen, wird nicht gefragt. Liegen sie am Wochenende, abends oder nachts, kann das Werkstudentenprivileg gelten (106 · KV, AV und PV 0; Rundschreiben Studenten und Praktikanten Tz. A 1.2.4 a) – bitte mit der Person und der Krankenkasse klären.';

/**
 * Several other Minijobs begun on the same earliest day: only the one taken up first is left out of the
 * sum next to a main job (GfR 2026 B 2.2.2.2), and the answers do not tell which. The tests take the
 * first row; read with the one whose pay differs most, the rest of that day beginning a day later (audit
 * 2026-12-25).
 */
const andererMinijobZuerst: Reading = (types, args) => {
  const isJaeg = massgeblicheJaeg.args
    .slice(0, JAEG_SEIT + 1)
    .every((type, i) => types[i] === type);
  const table = types.findIndex(
    (type, i) =>
      type === 'choice' &&
      types[i + 1] === 'money' &&
      types[i + 2] === 'date' &&
      column(args[i]).includes('minijob'),
  );
  const [art, pay, seit] = isJaeg
    ? [JAEG_ART, JAEG_OTHERS, JAEG_SEIT]
    : [table, table + 1, table + 2];
  if (art < 0) return args;
  const since = column(args[seit]);
  const minijobs = column(args[art]).flatMap((kind, row) => {
    const day = isoOrUndefined(since[row]);
    return kind === 'minijob' && day !== undefined ? [{ row, day }] : [];
  });
  const earliest = minijobs.map(({ day }) => day).sort()[0];
  const sameDay = minijobs.filter(({ day }) => day === earliest).map(({ row }) => row);
  const [first] = sameDay;
  if (first === undefined || earliest === undefined) return args;
  const amount = (row: number) => cents(column(args[pay])[row] ?? null) ?? 0;
  const difference = (row: number) => Math.abs(amount(row) - amount(first));
  const other = sameDay.reduce((best, row) => (difference(row) > difference(best) ? row : best));
  if (other === first) return args;
  const later = since.map((day, row) =>
    sameDay.includes(row) && row !== other ? addDays(earliest, 1) : day,
  ) as FieldValue;
  return args.map((value, i) => (i === seit ? later : value));
};
const SAME_DAY_OTHERS_NOTE =
  'Mehrere andere Minijobs beginnen am selben Tag: Neben der Hauptbeschäftigung zählt nur der zuerst aufgenommene nicht mit (Geringfügigkeits-Richtlinien B 2.2.2.2), und welcher das ist, geht aus den Angaben nicht hervor; je nachdem ergibt sich ein anderes Ergebnis – bitte mit der Person klären.';

/**
 * A subsidy above the contribution it is part of cannot be: perhaps the contribution names only the
 * converted pay and the subsidy comes on top (audit 2026-12-26). The tests convert nothing there.
 */
const zuschussObendrauf: Reading = (types, args) => {
  const at = umwandlungAt(types, args, ['umwandlung', 'beides']);
  const [contributions, subsidies] = [args[at + 1], args[at + 2]];
  if (at < 0 || !Array.isArray(contributions) || !Array.isArray(subsidies)) return args;
  const total = contributions.map((value, i) => {
    const [amount, subsidy] = [cents(value), cents(subsidies[i] ?? null)];
    return amount === undefined || subsidy === undefined || subsidy <= amount
      ? value
      : ((amount + subsidy) / 100).toFixed(2);
  }) as FieldValue;
  return args.map((value, i) => (i === at + 1 ? total : value));
};
const SUBSIDY_ABOVE_NOTE =
  'Der Zuschuss des Arbeitgebers zur betrieblichen Altersversorgung ist höher angegeben als der ganze Beitrag, von dem er ein Teil ist. Kommt er zum Beitrag hinzu, ist mehr Entgelt umgewandelt, und der Vorschlag ist ein anderer – bitte die Beträge klären.';

/** The other ways to read open answers; a proposal that differs in one needs a check. */
export const OTHER_READINGS: readonly { read: Reading; note: string }[] = [
  { read: employerFinanced, note: UNSTATED_SUBSIDY_NOTE },
  { read: zuschussObendrauf, note: SUBSIDY_ABOVE_NOTE },
  { read: ownLimit, note: OWN_LIMIT_NOTE },
  { read: twoLimits, note: TWO_LIMITS_NOTE },
  { read: privat2002, note: PRIVAT_2002_NOTE },
  { read: randzeitenOffen, note: RANDZEITEN_NOTE },
  { read: andererMinijobZuerst, note: SAME_DAY_OTHERS_NOTE },
];

/**
 * Completes a pay test that got its start day and bAV arguments after a form version was frozen
 * (`optional`) with the fields the form's Minijob rule names; everything else stays as it is.
 */
export function withBav(definition: FormDefinition, values: Values): Reading {
  const ids = (definition.derivations ?? [])
    .flatMap((derivation) => derivation.rules ?? [])
    .find((rule) => rule.test?.fn === 'geringfuegigEntlohnt')?.test?.args;
  const added: readonly FieldType[] = ['date', ...UMWANDLUNG_ARGS];
  const start = MINIJOB_ARGS.indexOf('date');
  const bav = ids?.slice(MINIJOB_ARGS.length - UMWANDLUNG_ARGS.length, MINIJOB_ARGS.length) ?? [];
  return (types, args) => {
    // A test may already have the start day; what follows the bAV arguments stays out.
    const known = [0, 1].find((from) =>
      added.slice(from).every((type, k) => types[args.length + k] === type),
    );
    return ids === undefined || known === undefined
      ? args
      : [
          ...args,
          ...[ids[start], ...bav]
            .slice(known)
            .map((id) => (id === undefined ? null : values.argumentOf(id))),
        ];
  };
}

/** The field or table column that offers this answer; the forms name the ids, not the logic. */
const offering = (definition: FormDefinition, option: string) =>
  definition.sections
    .flatMap((section) => section.fields.flatMap((field) => [field, ...(field.columns ?? [])]))
    .find((field) => field.options?.some(({ id }) => id === option))?.id;
/** Where the fixed and the expected pay stand: first, in the short-term tests right before the one-off. */
const payAt = (types: readonly FieldType[]) =>
  readsShortTerm(types) ? KURZFRISTIG_ONE_OFF - 2 : 0;
/** Ways of a bAV with 4 % of their own, whatever the tax (§ 14 Abs. 1 S. 2 SGB IV). */
const EIGENE_GRENZE: ReadonlySet<FieldValue> = new Set<FieldValue>([
  'unterstuetzungskasse',
  'direktzusage',
]);

/**
 * The pay tests of a further job for the wage tax (class VI): contributions to a Direktversicherung,
 * a Pensionskasse or a Pensionsfonds are no Arbeitsentgelt only while free of tax under § 3 Nr. 63
 * EStG, which asks for the first one (§ 1 Abs. 1 S. 1 Nr. 9 SvEV; audit 2026-12-25). Read as pay, the
 * converted part is no longer deducted and the employer's is added. Undefined for the first one, and
 * where the form does not ask (flat-rate tax) without a main job beside it.
 */
export function taxedBav(definition: FormDefinition, values: Values): PayReading | undefined {
  const answerOf = (option: string): FieldValue => {
    const id = offering(definition, option);
    return id === undefined ? null : values.argumentOf(id);
  };
  const employment = answerOf('weiteres');
  const kinds = column(values.argumentOf(jobColumns(definition)?.art ?? ''));
  const beside = kinds.some(
    (art) => typeof art === 'string' && (HAUPTBESCHAEFTIGUNG.has(art) || art === 'beamter'),
  );
  if (employment !== 'weiteres' && (employment !== null || !beside)) return undefined;
  const taxed = column(answerOf('direktversicherung')).map((way) => !EIGENE_GRENZE.has(way));
  if (!taxed.includes(true)) return undefined;
  return {
    read: (types, args) => {
      const at = umwandlungAt(types, args, ['arbeitgeber', 'umwandlung', 'beides']);
      const [contributions, subsidies] = [args[at + 1], args[at + 2]];
      if (at < 0 || !Array.isArray(contributions)) return args;
      const employers = contributions.reduce<number>((sum, amount, i) => {
        const part = args[at] === 'arbeitgeber' ? amount : (column(subsidies)[i] ?? null);
        return taxed[i] ? sum + (cents(part) ?? 0) : sum;
      }, 0);
      const more = (pay: FieldValue) => {
        const value = cents(pay);
        return value === undefined ? pay : ((value + employers) / 100).toFixed(2);
      };
      const untaxed = (amounts: readonly FieldValue[]) =>
        amounts.map((amount, i) => (taxed[i] ? '0.00' : amount)) as FieldValue;
      const pay = payAt(types);
      return args.map((value, i) => {
        if (i === at + 1 || i === at + 2) return Array.isArray(value) ? untaxed(value) : value;
        if (i !== pay && i !== pay + 1) return value;
        return Array.isArray(value) ? (value.map(more) as FieldValue) : more(value);
      });
    },
    adds: 'die Beiträge zur Direktversicherung, zur Pensionskasse oder zum Pensionsfonds als Arbeitsentgelt in einem weiteren Dienstverhältnis (§ 1 Abs. 1 S. 1 Nr. 9 SvEV)',
    note: (value) =>
      `Die Beiträge zur Direktversicherung, Pensionskasse oder zum Pensionsfonds sind hier bis 4 % der Beitragsbemessungsgrenze kein Arbeitsentgelt. Das gilt nur, soweit sie nach § 3 Nr. 63 EStG steuerfrei sind (§ 1 Abs. 1 S. 1 Nr. 9 SvEV), also im ersten Dienstverhältnis. In einem weiteren (Steuerklasse VI) sind sie Arbeitsentgelt, und es ergibt sich „${value}“ – bitte prüfen.`,
  };
}

/**
 * The employer's share of the vermögenswirksame Leistungen, the same field in every form version (a field
 * id never changes its meaning, `checkFieldIdStability`).
 */
const VWL_ARBEITGEBER = 'agVwlArbeitgeber';

/**
 * The pay tests with the employer's monthly share of the vermögenswirksame Leistungen: it is
 * Arbeitsentgelt (§ 2 Abs. 6 5. VermBG), but no test gets it (audit 2026-12-25). Undefined without one.
 */
export function vwlAsPay(values: Values): PayReading | undefined {
  const share = cents(values.argumentOf(VWL_ARBEITGEBER)) ?? 0;
  if (share === 0) return undefined;
  const more = (pay: FieldValue) => {
    const value = cents(pay) ?? 0;
    return value === 0 ? pay : ((value + share) / 100).toFixed(2);
  };
  return {
    read: (types, args) => {
      const at = payAt(types);
      const isPay = (i: number) => (i === at || i === at + 1) && types[i] === 'money';
      return args.map((value, i) =>
        !isPay(i) ? value : Array.isArray(value) ? (value.map(more) as FieldValue) : more(value),
      );
    },
    adds: `der Arbeitgeberanteil der vermögenswirksamen Leistungen (${euro(share)} im Monat; § 2 Abs. 6 5. VermBG)`,
    note: (value) =>
      `Der Arbeitgeberanteil der vermögenswirksamen Leistungen (${euro(share)} im Monat) ist Arbeitsentgelt (§ 2 Abs. 6 5. VermBG), hier aber nicht mitgerechnet; mit ihm ergibt sich „${value}“ – bitte prüfen.`,
  };
}

/**
 * The pay tests of the Minijob limit and the Übergangsbereich for a job fixed in advance to less than
 * twelve months: its limit is that of its months (GfR 2026 B 2.2.1, example 7c), counted as calendar
 * months from the first of the starting one. Spreading a one-off payment over `months` instead of
 * twelve is the same comparison, so each amount is read as twelve times its share of a month. The
 * JAEG stays a yearly amount: its test is left alone. Undefined without such an end. The forms name
 * the end only in the short-term rules (audit 2026-12-24).
 */
export function shorterThanAYear(
  definition: FormDefinition,
  values: Values,
): PayReading | undefined {
  const ends: IsoDate[] = [];
  let start: IsoDate | undefined;
  for (const { test } of (definition.derivations ?? []).flatMap((d) => d.rules ?? [])) {
    if (test === undefined || !readsShortTerm(HINT_TESTS[test.fn]?.args)) continue;
    const [from, until] = test.args.slice(0, 2).map((id) => isoOrUndefined(values.argumentOf(id)));
    start ??= from;
    if (until !== undefined) ends.push(until);
  }
  const end = ends.sort()[0];
  if (start === undefined || end === undefined || end < start) return undefined;
  const index = (date: IsoDate) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  const months = index(end) - index(start) + 1;
  if (months >= 12) return undefined;
  const spread = (amount: FieldValue) => {
    const value = cents(amount);
    return value === undefined ? amount : ((value * 12) / months / 100).toFixed(2);
  };
  return {
    read: (types, args) => {
      const at = readsShortTerm(types)
        ? KURZFRISTIG_ONE_OFF
        : MINIJOB_START.every((type, i) => types[i] === type)
          ? MINIJOB_ONE_OFF
          : -1;
      const oneOff = args[at];
      return Array.isArray(oneOff)
        ? args.map((value, i) => (i === at ? oneOff.map(spread) : value))
        : args;
    },
    adds: `die Einmalzahlungen mit Anspruch, zu verteilen auf die Dauer der Beschäftigung (${months} ${months === 1 ? 'Monat' : 'Monate'}, Geringfügigkeits-Richtlinien B 2.2.1) statt auf zwölf Monate`,
    counted: true,
    note: (value) =>
      `Die Einmalzahlungen mit Anspruch sind hier über zwölf Monate gerechnet; auf die Monate der Beschäftigung verteilt (${months} ${months === 1 ? 'Monat' : 'Monate'}, Geringfügigkeits-Richtlinien B 2.2.1) ergibt sich „${value}“ – bitte prüfen.`,
  };
}

/** A reading of the short-term tests only, and what a value that differs under it says. */
type DaysReading = Pick<PayReading, 'read' | 'note'>;

/** What the readings of the working days change among the arguments of a short-term test. */
interface OtherDays {
  until?: IsoDate;
  days?: number | undefined;
  /** An earlier job, by its row. */
  earlier?: (row: EarlierRow) => Partial<EarlierRow>;
}
interface EarlierRow {
  art: FieldValue;
  from: IsoDate;
  until: IsoDate;
  days: number | undefined;
}

const daysReading = (
  note: (value: string) => string,
  other: (job: {
    from: IsoDate;
    until: IsoDate;
    stated: number | undefined;
    limits: { until: IsoDate; days: number };
  }) => OtherDays,
): DaysReading => ({
  note,
  read: (types, args) => {
    const [from, until] = args.slice(0, 2).map(isoOrUndefined);
    if (!readsShortTerm(types) || from === undefined || until === undefined || until < from) {
      return args;
    }
    const farm = args[KURZFRISTIG_LANDWIRTSCHAFT] === true;
    const stated = numberOrUndefined(args[KURZFRISTIG_TAGE]);
    const limits = {
      until: letzterTagDerZeitgrenze(from, farm),
      days: farm ? KURZFRISTIG_ARBEITSTAGE_LANDWIRTSCHAFT : KURZFRISTIG_ARBEITSTAGE,
    };
    const changed = other({ from, until, stated, limits });
    const read = [...args];
    if (changed.until !== undefined) read[1] = changed.until;
    if (changed.days !== undefined) read[KURZFRISTIG_TAGE] = String(changed.days);
    const [arts, starts, ends, days] = [KURZFRISTIG_VB_ART, 6, 7, KURZFRISTIG_VB_TAGE].map((at) => [
      ...column(args[at]),
    ]) as [FieldValue[], FieldValue[], FieldValue[], FieldValue[]];
    arts.forEach((art, i) => {
      const [first, last] = [isoOrUndefined(starts[i]), isoOrUndefined(ends[i])];
      if (first === undefined || last === undefined || last < first) return;
      const row = { art, from: first, until: last, days: numberOrUndefined(days[i]) };
      const next = { ...row, ...changed.earlier?.(row) };
      starts[i] = next.from;
      days[i] = next.days === undefined ? null : String(next.days);
    });
    read[6] = starts;
    read[KURZFRISTIG_VB_TAGE] = days;
    return JSON.stringify(read) === JSON.stringify(args) ? args : read;
  },
});

/**
 * The short-term tests with other working days (audit 2026-12-25): those of the agreed working time where the
 * employer states others or none; few and many for an earlier job entered without them, as the form
 * asks for a continuous one; and all of them in the year of the start for a job across the turn of
 * the year. The stated days keep deciding; a proposal that differs under one of these readings
 * names it. Only the readings that change something here.
 */
export function otherWorkingDays(
  definition: FormDefinition,
  values: Values,
): readonly DaysReading[] {
  const agreed = (from: IsoDate, until: IsoDate) => values.agreedDays(from, until)?.days;
  const length = (from: IsoDate, until: IsoDate) => dayNumber(until) - dayNumber(from) + 1;
  const UNKNOWN = 'Die Arbeitstage dieser oder einer früheren Beschäftigung sind nicht bekannt';
  const readings = [
    daysReading(
      (value) =>
        `Nach der vereinbarten Arbeitszeit sind es andere Arbeitstage als angegeben; mit ihnen ergibt sich „${value}“. Es zählen alle Tage mit Anspruch auf Arbeitsentgelt, auch bezahlter Urlaub (Geringfügigkeits-Richtlinien B 2.3) – bitte die Zahl der Arbeitstage klären.`,
      ({ from, until, stated }) => ({
        days: stated === undefined ? undefined : agreed(from, until),
      }),
    ),
    daysReading(
      (value) =>
        `Die Arbeitstage sind nur nach der vereinbarten Arbeitszeit geschätzt; mit ihnen ergibt sich „${value}“ – bitte prüfen.`,
      ({ from, until, stated }) => ({ days: stated ?? agreed(from, until) }),
    ),
    daysReading(
      (value) => `${UNKNOWN}; sind es wenige, ergibt sich „${value}“ – bitte klären.`,
      ({ from, until, stated }) => ({
        days: stated ?? agreed(from, until) ?? wenigsteArbeitstage('', length(from, until)),
        earlier: ({ art, days, ...row }) => ({
          days: days ?? wenigsteArbeitstage(art, length(row.from, row.until)),
        }),
      }),
    ),
    daysReading(
      (value) => `${UNKNOWN}; sind es viele, ergibt sich „${value}“ – bitte klären.`,
      ({ from, until, stated }) => ({
        days: stated ?? agreed(from, until) ?? length(from, until),
        earlier: ({ days, ...row }) => ({ days: days ?? length(row.from, row.until) }),
      }),
    ),
    daysReading(
      (value) =>
        `Eine Beschäftigung geht über den Jahreswechsel; fallen ihre Arbeitstage überwiegend in das Kalenderjahr des Beginns, ergibt sich „${value}“ – bitte klären.`,
      ({ from, until, stated, limits }) => {
        const [first, last] = ['01-01', '12-31'].map((day) => `${from.slice(0, 4)}-${day}`) as [
          IsoDate,
          IsoDate,
        ];
        const crosses = until > last && (until <= limits.until || (stated ?? 366) <= limits.days);
        const inside =
          stated === undefined ? agreed(from, last) : Math.min(stated, length(from, last));
        return {
          ...(crosses ? { until: last, days: inside } : {}),
          earlier: (row) =>
            row.from < first && row.until >= first && row.days !== undefined
              ? { from: first, days: Math.min(row.days, length(first, row.until)) }
              : {},
        };
      },
    ),
  ];
  const tests = new Map<string, { types: readonly FieldType[]; args: readonly FieldValue[] }>();
  for (const { test } of (definition.derivations ?? []).flatMap((d) => d.rules ?? [])) {
    const types = test && HINT_TESTS[test.fn]?.args;
    if (test === undefined || types === undefined || !readsShortTerm(types)) continue;
    const key = test.args.join();
    if (!tests.has(key)) tests.set(key, { types, args: testArguments(test, values) });
  }
  return readings.filter(({ read }) =>
    [...tests.values()].some(({ types, args }) => read(types, args) !== args),
  );
}

/**
 * Entgeltumwandlung (Geringfügigkeits-Richtlinien 2026, example 14): the converted pay — the
 * contribution minus the employer's subsidy — is no Arbeitsentgelt up to 4 % of the BBG RV
 * (§ 14 Abs. 1 S. 2 SGB IV, § 1 Abs. 1 S. 1 Nr. 9 SvEV) and lowers the pay for the Minijob limit, the
 * Übergangsbereich and the JAEG. The 4 % are one limit for all contributions together: what the
 * employer pays uses its share, so everything above it stays pay, and what the employer alone pays
 * above it is added to the pay (`cents` below 0; audit 2026-12-23). An Unterstützungskasse or
 * Direktzusage has a limit of its own: `ownLimit`, `twoLimits`. With "beides" a contract without a
 * stated subsidy may be the employer's own: it counts as converted, `employerFinanced` reads it the
 * other way. Those readings ask for a check only where they change the proposal (audit 2026-12-25);
 * here only a missing amount is uncertain.
 */
function umwandlung(
  kind: FieldValue | undefined,
  beitrag: FieldValue | undefined,
  zuschuss: FieldValue | undefined,
  on: FieldValue | undefined,
): { cents: number; uncertain: boolean; notes: string[] } {
  const employerOnly = kind === 'arbeitgeber';
  if (kind !== 'umwandlung' && kind !== 'beides' && kind !== TWO_LIMITS && !employerOnly) {
    return { cents: 0, uncertain: false, notes: [] };
  }
  const amounts = Array.isArray(beitrag) ? beitrag : [];
  const subsidies = Array.isArray(zuschuss) ? zuschuss : [];
  let converted = 0;
  let total = 0;
  let uncertain = false;
  let unstated = false;
  amounts.forEach((value, i) => {
    const amount = cents(value ?? null);
    if (amount === undefined) {
      uncertain = true;
      return;
    }
    const subsidy = cents(subsidies[i] ?? null);
    if (kind === 'beides' && subsidy === undefined && amount > 0) unstated = true;
    total += amount;
    if (!employerOnly) converted += Math.max(0, amount - (subsidy ?? 0));
  });
  const year = yearOf(on);
  const bbg = year === undefined ? undefined : cents(RECHENGROESSEN[year]?.bbgRvMonat ?? '');
  if (bbg === undefined) return { cents: 0, uncertain: true, notes: [] };
  const cap = Math.round(bbg * 0.04);
  const deducted =
    kind === TWO_LIMITS ? Math.min(converted, 2 * cap) : converted - Math.max(0, total - cap);
  const limit = `4 % der Beitragsbemessungsgrenze der Rentenversicherung (${euro(cap)}`;
  return {
    cents: deducted,
    // Only the employer's contributions: `ownLimit` tells where the excess decides.
    uncertain: !employerOnly && uncertain,
    notes: [
      ...(deducted > 0
        ? [
            `Entgeltumwandlung ${euro(deducted)} im Monat abgezogen: kein Arbeitsentgelt bis ${limit}; § 14 Abs. 1 S. 2 SGB IV, § 1 Abs. 1 S. 1 Nr. 9 SvEV; Geringfügigkeits-Richtlinien Beispiel 14).`,
          ]
        : []),
      ...(deducted < 0
        ? [
            `Beiträge des Arbeitgebers zur betrieblichen Altersversorgung ${euro(-deducted)} im Monat hinzugerechnet: Arbeitsentgelt über ${limit}; § 1 Abs. 1 S. 1 Nr. 9 SvEV).`,
          ]
        : []),
      ...(deducted !== 0 && unstated ? [UNSTATED_SUBSIDY_NOTE] : []),
      ...(deducted !== Math.min(converted, cap) ? [OWN_LIMIT_NOTE] : []),
    ],
  };
}

/** The monthly pay after an Entgeltumwandlung or an employer's excess, with its note. */
function payOf(
  fixed: FieldValue | undefined,
  expected: FieldValue | undefined,
  kind: FieldValue | undefined,
  beitrag: FieldValue | undefined,
  zuschuss: FieldValue | undefined,
  on: FieldValue | undefined,
): { cents: number | undefined; uncertain: boolean; notes: string[] } {
  const gross = ownPay(fixed, expected);
  if (gross === undefined) return { cents: undefined, uncertain: false, notes: [] };
  const off = umwandlung(kind, beitrag, zuschuss, on);
  return { cents: Math.max(0, gross - off.cents), uncertain: off.uncertain, notes: off.notes };
}

/**
 * This job's regular monthly pay in the yearly view — twelve months plus the one-off payments with
 * entitlement, divided by twelve (GfR B 2.2.1.1) — for adding it to the other Minijobs (audit
 * 2026-11-16, loop 6: the monthly amount alone left a Christmas bonus out). 0 when not answered.
 */
function ownMonthlyInYearlyView(
  fixed: FieldValue | undefined,
  expected: FieldValue | undefined,
  kind: FieldValue | undefined,
  beitrag: FieldValue | undefined,
  zuschuss: FieldValue | undefined,
  on: FieldValue | undefined,
  oneOff: FieldValue | undefined,
  entitled: FieldValue | undefined,
): number {
  const monthly = payOf(fixed, expected, kind, beitrag, zuschuss, on).cents;
  if (monthly === undefined) return 0;
  return Math.round(yearlyPay(monthly, oneOff ?? null, entitled ?? null).yearly / 12);
}

/** An amount, or the first row of a table column. */
const firstAmount = (pay: FieldValue | undefined) =>
  cents(Array.isArray(pay) ? (pay[0] ?? null) : (pay ?? null));

/**
 * The amount of a table that counts on a day: of the row valid last by then, before the first one of
 * the earliest (audit 2026-12-24: a trainee in the second year got the pay of the first). Without
 * the column of the dates, or without a date in it, the first row as before.
 */
function amountOn(
  pay: FieldValue | undefined,
  validFrom: FieldValue | undefined,
  on: FieldValue | undefined,
) {
  const day = isoOrUndefined(on ?? null);
  const rows = column(validFrom).flatMap((value, i) => {
    const from = isoOrUndefined(value);
    return from === undefined ? [] : [{ from, i }];
  });
  if (!Array.isArray(pay) || day === undefined || rows.length === 0) return firstAmount(pay);
  const begun = rows.filter((row) => row.from <= day);
  const row = (begun.length > 0 ? begun : rows).reduce((best, next) =>
    (begun.length > 0 ? next.from > best.from : next.from < best.from) ? next : best,
  );
  return cents(pay[row.i] ?? null);
}
const amountOnText = (pay: string, validFrom: string, on: string) =>
  `„${pay}“ (die Zeile, die laut „${validFrom}“ am „${on}“ gilt, vor der ersten die früheste)`;

const yearOf = (on: FieldValue | undefined) =>
  typeof on === 'string' && isIsoDate(on) ? on.slice(0, 4) : undefined;

/**
 * The arguments of `massgeblicheJaeg` with the training pay as the fixed one, where the form hands it
 * over and asks for no other pay (audit 2026-12-25: a trainee with an insured job above the JAEG
 * stayed KV-pflichtig; § 6 Abs. 3 Satz 1 SGB V).
 */
function withTrainingPay(values: readonly FieldValue[]): readonly FieldValue[] {
  const [pay, validFrom] = values.slice(JAEG_TRAINING);
  const training =
    ownPay(values[0], values[1]) === undefined
      ? amountOn(pay, validFrom, values[JAEG_ON])
      : undefined;
  return training === undefined
    ? values
    : values.map((value, i) => (i === 0 ? (training / 100).toFixed(2) : value));
}

/**
 * Regular yearly pay (§ 6 Abs. 1 Nr. 1 SGB V) of this and the other jobs (monthly column) plus
 * one-off payments with entitlement, against the Jahresarbeitsentgeltgrenze that applies: the
 * lower one (§ 6 Abs. 7) when the choice says "ja" (privately insured on 31.12.2002). A missing
 * year holds and says so. The last two, since the Personalfragebogen 1.4.0: the pay per training year
 * and from when each amount is valid.
 */
const massgeblicheJaeg: HintTest = {
  args: [
    'money',
    'money',
    'money',
    'money',
    'boolean',
    'choice',
    'date',
    'choice',
    'date',
    ...UMWANDLUNG_ARGS,
    'choice',
    'boolean',
    'money',
    'date',
  ],
  optional: 4,
  describe: ([
    fixed = '',
    expected = '',
    others = '',
    oneOff = '',
    entitled = '',
    y2002 = '',
    on = '',
    art = '',
    ,
    ,
    ,
    ,
    y2026,
    leave,
    training,
    validFrom = '',
  ]) =>
    y2026 === undefined
      ? `zwölfmal „${fixed}“ bzw. „${expected}“ und „${others}“ der laut „${art}“ versicherungspflichtigen anderen Beschäftigungen mit „${oneOff}“ (nur bei „${entitled}“) die Jahresarbeitsentgeltgrenze des Jahres von „${on}“ übersteigen – die besondere, wenn „${y2002}“ Ja ist; ab 2027 bei anderer Antwort zwischen der Grenze nach § 6 Abs. 8 SGB V und der allgemeinen: prüfen`
      : `zwölfmal „${fixed}“${training === undefined ? ' bzw. ' : ', '}„${expected}“${training === undefined ? '' : ` bzw. ${amountOnText(training, validFrom, on)}`} und „${others}“ der laut „${art}“ versicherungspflichtigen anderen Beschäftigungen${leaveText(leave)} mit „${oneOff}“ (nur bei „${entitled}“) die Jahresarbeitsentgeltgrenze des Jahres von „${on}“ übersteigen – die besondere, wenn „${y2002}“ Ja ist; ab 2027 die nach § 6 Abs. 8 SGB V, wenn „${y2026}“ Ja ist, und bei „Weiß ich nicht“ zwischen dieser und der allgemeinen: prüfen`,
  run: (values) => {
    const [fixed, expected, others, oneOff, entitled, y2002, on, arts, starts] =
      withTrainingPay(values);
    const [kind, beitrag, zuschuss, y2026, leave] = values.slice(9);
    const pay = payOf(fixed, expected, kind, beitrag, zuschuss, on);
    const mine = pay.cents;
    const year = yearOf(on);
    if (mine === undefined || year === undefined) return undefined;
    // In parental leave the main job at rest does not count (audit of December 2026).
    const rest = withoutResting(arts, others, leave);
    // The first Minijob next to a main job does not count (GfR B 2.2.2.8: only a "zweite oder
    // weitere" Minijob is added to the main job).
    const insured = insuredOtherPay(
      yearlyPay(mine, oneOff ?? null, entitled ?? null).yearly / 12,
      cents(RECHENGROESSEN[year]?.geringfuegigkeitsgrenzeMonat ?? '0') ?? 0,
      otherJobs(rest.arts, others ?? null, starts ?? null),
      'Geringfügigkeits-Richtlinien B 2.2.2.8',
    );
    const { yearly, facts } = yearlyPay(mine + insured.cents, oneOff ?? null, entitled ?? null);
    const { value: limit, label, special } = jaegFor(year, y2002, y2026);
    if (limit === undefined) {
      return {
        holds: true,
        uncertain: true,
        detail: [
          `Regelmäßiges Jahresarbeitsentgelt: ${facts}. Für ${year} ist die ${label} in der App nicht hinterlegt – bitte selbst prüfen.`,
        ],
      };
    }
    const bestand = special ? undefined : jaegBestand2026(year, y2002, y2026);
    if (bestand !== undefined && yearly > bestand && yearly <= limit) {
      return {
        holds: true,
        uncertain: true,
        detail: [
          `Regelmäßiges Jahresarbeitsentgelt: ${facts}; ${label} ${year}: ${euro(limit)}.`,
          BESTAND_2026_NOTE(bestand),
          ...pay.notes,
          ...rest.notes,
          ...insured.notes,
        ],
      };
    }
    return {
      holds: yearly > limit,
      ...(insured.uncertain || pay.uncertain || rest.uncertain ? { uncertain: true } : {}),
      detail: [
        `Regelmäßiges Jahresarbeitsentgelt: ${facts}; ${label} ${year}: ${euro(limit)}.`,
        ...pay.notes,
        ...rest.notes,
        ...insured.notes,
      ],
    };
  },
};

/**
 * The JAEG exceeded by one job alone — this one or another one subject to insurance (`einzeln`) — or
 * only by adding them up (`nurZusammen`; audit 2026-12-24). Alone, the person is free in the KV from
 * the first day in every job; added up, the obligation ends with the calendar year like after a raise
 * (§ 6 Abs. 4 SGB V; GKV-Spitzenverband, Grundsätzliche Hinweise zur Jahresarbeitsentgeltgrenze,
 * 04.12.2026, Nr. 4.1, 4.2). One job between the limit of § 6 Abs. 8 SGB V and the general one:
 * `einzeln`, uncertain. `andere`: `einzeln`, but by another job than this one, so a change here
 * decides nothing (Nr. 6.1). Arguments as `massgeblicheJaeg`.
 */
function jaegBeiMehreren(mode: 'einzeln' | 'andere' | 'nurZusammen'): HintTest {
  const einzeln = mode !== 'nurZusammen';
  const which = {
    einzeln: 'eine dieser Beschäftigungen liegt schon allein darüber',
    andere: 'eine der anderen Beschäftigungen liegt schon allein darüber',
    nurZusammen: 'keine dieser Beschäftigungen liegt allein darüber',
  }[mode];
  return {
    args: massgeblicheJaeg.args,
    optional: 4,
    describe: (labels) => `${massgeblicheJaeg.describe(labels)}; ${which}`,
    run: (values) => {
      const outcome = massgeblicheJaeg.run(values);
      if (!outcome?.holds) return outcome;
      const [fixed, expected, others, oneOff, entitled, y2002, on, arts, starts] =
        withTrainingPay(values);
      const [kind, beitrag, zuschuss, y2026, leave] = values.slice(9);
      const year = yearOf(on) ?? '';
      const { value: limit, label, special } = jaegFor(year, y2002, y2026);
      const none = { holds: false, detail: [] };
      if (limit === undefined) return mode === 'einzeln' ? outcome : none;
      const mine = payOf(fixed, expected, kind, beitrag, zuschuss, on).cents ?? 0;
      const highest = Math.max(
        mode === 'andere' ? 0 : yearlyPay(mine, oneOff ?? null, entitled ?? null).yearly,
        ...otherJobs(
          withoutResting(arts, others, leave).arts,
          others ?? null,
          starts ?? null,
        ).rows.map((row) => (row.art === 'svpflichtig' ? (row.cents ?? 0) * 12 : 0)),
      );
      if (highest > limit) return einzeln ? outcome : none;
      const bestand = special ? undefined : jaegBestand2026(year, y2002, y2026);
      if (bestand !== undefined && highest > bestand) {
        const note = BESTAND_2026_NOTE(bestand);
        const detail = outcome.detail.includes(note) ? outcome.detail : [...outcome.detail, note];
        return einzeln ? { holds: true, uncertain: true, detail } : none;
      }
      if (einzeln) return none;
      return {
        ...outcome,
        detail: [
          ...outcome.detail,
          `Keine der Beschäftigungen liegt allein über der ${dative(label)}: die höchste bei ${euro(highest)} im Jahr.`,
        ],
      };
    },
  };
}

/**
 * The JAEG exceeded only with the main job at rest, which the tests of the JAEG leave out although the
 * person earns something there: working on part-time in parental leave, or in an unpaid leave of up to a
 * month, it counts (GfR 2026 B 2.2.2.4, § 7 Abs. 3 S. 1 SGB IV; audit 2026-12-25). For a rule that asks
 * for a check. Arguments as `massgeblicheJaeg`, all of them but the training pay, which may be missing.
 */
const ruhendeBeschaeftigungUeberJaeg: HintTest = {
  args: massgeblicheJaeg.args,
  optional: 2,
  describe: (labels) =>
    `die Hauptbeschäftigung laut „${labels[JAEG_OWN] ?? ''}“ ruht, dort trotzdem Entgelt angegeben ist und erst mit ihm ${massgeblicheJaeg.describe(labels.slice(0, JAEG_OWN))}`,
  run: (values) => {
    const [arts, pays, leave] = [values[JAEG_ART], values[2], values[JAEG_OWN]];
    const resting = column(withoutResting(arts, pays, leave).arts).indexOf(RUHEND);
    const paid = cents(column(pays)[resting] ?? null);
    const without = massgeblicheJaeg.run(values);
    const withIt = massgeblicheJaeg.run(values.map((v, i) => (i === JAEG_OWN ? false : v)));
    if (without === undefined || withIt === undefined) return undefined;
    return paid !== undefined && paid > 0 && !without.holds && withIt.holds
      ? {
          holds: true,
          detail: [
            `Mit der ruhenden Beschäftigung (${euro(paid)} im Monat): ${withIt.detail.join(' ')}`,
          ],
        }
      : { holds: false, detail: [] };
  },
};

/**
 * Minijob limit in the yearly view (Geringfügigkeits-Richtlinien): twelve months plus one-off
 * payments with entitlement against twelve times the monthly limit of the start year. `within`
 * chooses the direction; a year without data holds, uncertain. So does a job without any pay: it is
 * within the limit, but no Minijob (audit 2026-12-24).
 */
function geringfuegigkeit(within: boolean): HintTest {
  return {
    args: ['money', 'money', 'money', 'boolean', 'date', ...UMWANDLUNG_ARGS],
    describe: ([fixed = '', expected = '', oneOff = '', entitled = '', on = '', kind = '']) =>
      `zwölfmal „${fixed}“ bzw. „${expected}“ (nach Abzug einer Entgeltumwandlung laut „${kind}“) mit „${oneOff}“ (nur bei „${entitled}“) ${within ? 'höchstens das Zwölffache der' : 'mehr als das Zwölffache der'} Geringfügigkeitsgrenze des Jahres von „${on}“ beträgt`,
    run: ([fixed, expected, oneOff, entitled, on, kind, beitrag, zuschuss]) => {
      const pay = payOf(fixed, expected, kind, beitrag, zuschuss, on);
      const amount = pay.cents;
      const year = yearOf(on);
      if (amount === undefined || year === undefined) return undefined;
      const { yearly, facts } = yearlyPay(amount, oneOff ?? null, entitled ?? null);
      const limit = RECHENGROESSEN[year]?.geringfuegigkeitsgrenzeMonat;
      if (limit === undefined) {
        return {
          holds: true,
          uncertain: true,
          detail: [
            `${facts}. Für ${year} ist die Geringfügigkeitsgrenze in der App nicht hinterlegt – bitte selbst prüfen.`,
          ],
        };
      }
      const max = (cents(limit) ?? 0) * 12;
      const unpaid = within && yearly === 0;
      return {
        holds: within ? yearly <= max : yearly > max,
        ...(pay.uncertain || unpaid ? { uncertain: true } : {}),
        detail: [
          `${facts}; Geringfügigkeitsgrenze ${year}: 12 × ${euro(max / 12)} = ${euro(max)}.`,
          ...pay.notes,
          ...(unpaid ? [UNPAID_NOTE] : []),
        ],
      };
    },
  };
}

/**
 * Kinds of other jobs that count as a main employment next to a Minijob (§ 8 Abs. 2 SGB IV; the
 * Freiwilligendienst: GfR 2026 B 2.2.2.2, an answer since the Personalfragebogen 1.4.0).
 */
const HAUPTBESCHAEFTIGUNG = new Set(['svpflichtig', 'ausbildung', 'freiwilligendienst']);

interface OtherJobs {
  /** Index rows of the table of other jobs: kind, monthly pay in cents, start. */
  rows: { art: string; cents: number | undefined; seit: string | undefined }[];
  haupt: boolean;
}

function otherJobs(arts: FieldValue, pays: FieldValue, starts: FieldValue): OtherJobs {
  const kinds = Array.isArray(arts) ? arts : [];
  const amounts = Array.isArray(pays) ? pays : [];
  const since = Array.isArray(starts) ? starts : [];
  const rows = kinds.map((art, i) => {
    const seit = since[i];
    return {
      art: typeof art === 'string' ? art : '',
      cents: cents(amounts[i] ?? null),
      seit: typeof seit === 'string' && isIsoDate(seit) ? seit : undefined,
    };
  });
  return { rows, haupt: rows.some((row) => HAUPTBESCHAEFTIGUNG.has(row.art)) };
}

/** The kinds of a job at rest (`ruht` in `jobColumns`) read like parental leave elsewhere. */
const UNBEZAHLTER_URLAUB = 'unbezahlterUrlaub';
const RUHT: ReadonlySet<FieldValue> = new Set<FieldValue>(['elternzeitHier', UNBEZAHLTER_URLAUB]);
/** The argument „in parental leave“: Ja, or in its place the kind of a job at rest (`argumentOf`). */
const inLeave = (leave: FieldValue | undefined) => leave === true || RUHT.has(leave ?? null);

/**
 * The kinds of the other jobs with the main one at rest left out: in parental leave there is no main
 * employment a Minijob could stand beside (GfR 2026 B 2.2.2.4). The person may still work there, so
 * pay in that row asks for a check; for Minijobs added up it is always asked, whatever the pay
 * (`pays` null, Tobias 2026-12-25); with two main jobs it is open which one rests: both stay. In
 * unpaid leave the main job still counts for up to a month (§ 7 Abs. 3 S. 1 SGB IV); the form does not
 * ask how long it lasts, so that always asks for a check (audit 2026-12-25).
 */
function withoutResting(
  arts: FieldValue | undefined,
  pays: FieldValue | undefined,
  leave: FieldValue | undefined,
): { arts: FieldValue; notes: string[]; uncertain: boolean } {
  const kinds = column(arts);
  const mains = kinds.flatMap((art, i) =>
    typeof art === 'string' && HAUPTBESCHAEFTIGUNG.has(art) ? [i] : [],
  );
  const [at] = mains;
  if (!inLeave(leave) || at === undefined) {
    return { arts: arts ?? null, notes: [], uncertain: false };
  }
  const unpaidLeave = leave === UNBEZAHLTER_URLAUB;
  if (mains.length > 1) {
    return {
      arts: arts ?? null,
      notes: [
        `In ${unpaidLeave ? 'unbezahltem Urlaub' : 'Elternzeit'} mit mehreren Hauptbeschäftigungen: Welche ruht, ist offen – bitte prüfen.`,
      ],
      uncertain: true,
    };
  }
  const resting = kinds.map((art, i) => (i === at ? RUHEND : art)) as FieldValue;
  if (unpaidLeave) {
    return {
      arts: resting,
      notes: [
        'Die Hauptbeschäftigung ruht im unbezahlten Urlaub und zählt hier nicht mit. Das gilt erst, wenn er länger als einen Monat dauert: Bis dahin besteht sie fort (§ 7 Abs. 3 S. 1 SGB IV) und wird mitgezählt – bitte die Dauer klären und prüfen.',
      ],
      uncertain: true,
    };
  }
  const paid = cents(column(pays)[at] ?? null) !== 0;
  return {
    arts: resting,
    notes: [
      `Die Hauptbeschäftigung ruht in der Elternzeit und zählt nicht mit (Geringfügigkeits-Richtlinien B 2.2.2.4)${paid ? '; arbeitet die Person dort in Teilzeit weiter, zählt sie – bitte prüfen' : ''}.`,
    ],
    uncertain: paid,
  };
}

const MINIJOB_ARGS: readonly FieldType[] = [
  'money',
  'money',
  'money',
  'boolean',
  'date',
  'choice',
  'money',
  'date',
  ...UMWANDLUNG_ARGS,
];
/** Where the one-off amounts stand, in every test that begins like `MINIJOB_START`. */
const MINIJOB_ONE_OFF = 2;
/** Fixed and expected pay, one-off amounts and entitlement, start: the JAEG tests begin otherwise. */
const MINIJOB_START = MINIJOB_ARGS.slice(0, 5);
/** With „privately insured on 31.12.2002“ and „… on 31.12.2026“ behind them. */
const WEITERER_MINIJOB_ARGS: readonly FieldType[] = [...MINIJOB_ARGS, 'choice', 'choice'];
/** With „in parental leave“ as the last, optional argument (since the Personalfragebogen 1.4.0). */
const MINIJOB_LEAVE_ARGS: readonly FieldType[] = [...MINIJOB_ARGS, 'boolean'];
const leaveText = (leave: string | undefined) =>
  leave === undefined
    ? ''
    : ` (bei „${leave}“ oder einer anderen Ruhenszeit zählt die ruhende Hauptbeschäftigung nicht)`;

/**
 * Whether another Minijob was taken up before this job (GfR 2026 B 2.2.2.2: only the first one next
 * to a main job stays free). A job that only changes was taken up on its first entry, not on the day
 * of the change (audit of December 2026).
 */
const beganEarlier = (minijobs: OtherJobs['rows'], start: string, takenUp?: IsoDate) =>
  minijobs.some((row) => row.seit !== undefined && row.seit < (takenUp ?? start));

/** Another Minijob taken up on the same day: which one came first, the answers do not tell. */
const beganSameDay = (minijobs: OtherJobs['rows'], start: string, takenUp?: IsoDate) =>
  minijobs.some((row) => row.seit !== undefined && row.seit === (takenUp ?? start));
const SAME_DAY_NOTE =
  'Ein anderer Minijob beginnt am selben Tag: Nur einer von beiden bleibt neben der Hauptbeschäftigung frei, der andere wird mit ihr zusammengerechnet (101 statt 109, § 8 Abs. 2 SGB IV) – bitte mit der Person und der Minijob-Zentrale klären, welcher zuerst aufgenommen wurde.';

/** The form does not ask whether the job was a Minijob before the change. */
const CHANGED_MINIJOB_NOTE = (takenUp: IsoDate, start: string) =>
  `Laut Ersteintritt besteht diese Beschäftigung seit ${formatGermanDate(takenUp)}, vor dem anderen Minijob; geändert wird sie am ${formatGermanDate(start as IsoDate)}. War sie bis dahin kein Minijob, kann der andere der zuerst aufgenommene sein – bitte prüfen.`;

/**
 * Whether this job is a Minijob once the other jobs are counted (Tobias 2026-11-01: "es sollen am
 * Ende die korrekten Schlüsse gezogen werden"; § 8 Abs. 2 SGB IV, Geringfügigkeits-Richtlinien B
 * 2.2): its own pay in the yearly view within the limit, and — next to a main employment — it is
 * the first Minijob taken up (the others are added to the main employment), or — without one — all
 * Minijobs together stay within the limit. Unknown pay or start of another job: uncertain.
 */
const geringfuegigEntlohnt: HintTest = {
  args: MINIJOB_LEAVE_ARGS,
  optional: 1,
  describe: ([
    fixed = '',
    expected = '',
    oneOff = '',
    entitled = '',
    on = '',
    art = '',
    pay = '',
    ,
    ,
    ,
    ,
    leave,
  ]) =>
    `zwölfmal „${fixed}“ bzw. „${expected}“ mit „${oneOff}“ (nur bei „${entitled}“) höchstens das Zwölffache der Geringfügigkeitsgrenze des Jahres von „${on}“ beträgt und – laut „${art}“ und „${pay}“ – neben einer Hauptbeschäftigung kein anderer Minijob früher begann bzw. ohne Hauptbeschäftigung alle Minijobs zusammen die Grenze einhalten${leaveText(leave)}`,
  run: (
    [fixed, expected, oneOff, entitled, on, arts, pays, starts, kind, beitrag, zuschuss, leave],
    takenUp,
  ) => {
    const own = geringfuegigkeit(true).run(
      [fixed, expected, oneOff, entitled, on, kind, beitrag, zuschuss].map(
        (value) => value ?? null,
      ),
    );
    // The own pay in the yearly view, one-off payments included (GfR B 2.2.1.1; audit 2026-11-16).
    // Only within the limit do the other jobs decide; an open conversion of the pay is carried along,
    // nothing is added up in a year without Rechengrößen or without pay (audit of December 2026).
    const amount = ownMonthlyInYearlyView(
      fixed,
      expected,
      kind,
      beitrag,
      zuschuss,
      on,
      oneOff,
      entitled,
    );
    const limitValue = RECHENGROESSEN[yearOf(on) ?? '']?.geringfuegigkeitsgrenzeMonat;
    if (!own?.holds || limitValue === undefined || amount === 0) return own;
    const open = own.uncertain === true;
    const rest = withoutResting(arts, null, leave);
    const jobs = otherJobs(rest.arts, pays ?? null, starts ?? null);
    const minijobs = jobs.rows.filter((row) => row.art === 'minijob');
    if (minijobs.length === 0) return own;
    const start = typeof on === 'string' ? on : '';
    if (jobs.haupt) {
      const unknown = minijobs.some((row) => row.seit === undefined);
      const earlier = beganEarlier(minijobs, start, takenUp);
      const changed = !earlier && beganEarlier(minijobs, start);
      const sameDay = !earlier && beganSameDay(minijobs, start, takenUp);
      return {
        holds: !earlier,
        uncertain: open || unknown || rest.uncertain || changed || sameDay,
        detail: [
          ...own.detail,
          ...rest.notes,
          ...(changed && takenUp !== undefined ? [CHANGED_MINIJOB_NOTE(takenUp, start)] : []),
          earlier
            ? 'Neben der Hauptbeschäftigung begann ein anderer Minijob früher; nur der zuerst aufgenommene bleibt frei, dieser wird mit der Hauptbeschäftigung zusammengerechnet (§ 8 Abs. 2 SGB IV).'
            : sameDay
              ? SAME_DAY_NOTE
              : 'Neben der Hauptbeschäftigung ist dies der zuerst aufgenommene Minijob; er bleibt frei.',
        ],
      };
    }
    const unknown = minijobs.some((row) => row.cents === undefined);
    const together = amount + minijobs.reduce((sum, row) => sum + (row.cents ?? 0), 0);
    const limit = cents(limitValue) ?? 0;
    return {
      holds: together <= limit,
      uncertain: open || unknown || rest.uncertain,
      detail: [
        ...own.detail,
        ...rest.notes,
        `Minijobs zusammen ${euro(together)} im Monat; ${together <= limit ? 'innerhalb' : 'über'} der Geringfügigkeitsgrenze von ${euro(limit)} – sie werden zusammengerechnet (§ 8 Abs. 2 SGB IV).`,
      ],
    };
  },
};

/** Within the Minijob limit on its own, but no Minijob with the other jobs (§ 8 Abs. 2 SGB IV). */
const nurZusammenKeinMinijob: HintTest = {
  args: MINIJOB_LEAVE_ARGS,
  optional: 1,
  describe: (labels) =>
    `das Entgelt allein die Geringfügigkeitsgrenze einhält, aber nicht zutrifft, dass ${geringfuegigEntlohnt.describe(labels)}`,
  run: (values, takenUp) => {
    const own = geringfuegigkeit(true).run([...values.slice(0, 5), ...values.slice(8, 11)]);
    const outcome = geringfuegigEntlohnt.run(values, takenUp);
    return own && outcome && { ...outcome, holds: own.holds && !outcome.holds };
  },
};

/** Whether another current job is a Minijob, and exempt from the RV where that is asked for. */
const andererMinijob = (arts: FieldValue | undefined, exempt?: FieldValue) =>
  column(arts).some(
    (art, i) => art === 'minijob' && (exempt === undefined || column(exempt)[i] === 'ja'),
  );

/**
 * A Minijob next to other Minijobs, without a main job among them: only added up (GfR 2026
 * B 2.2.2.3). A training or a Dienst named as the main status alone would change it (B 2.2.2.2).
 */
const geringfuegigEntlohntNurNebenMinijobs: HintTest = {
  args: MINIJOB_LEAVE_ARGS,
  optional: 1,
  describe: (labels) =>
    `${geringfuegigEntlohnt.describe(labels)} und laut „${labels[MINIJOB_ARGS.indexOf('choice')] ?? ''}“ ein anderer Minijob, aber keine Hauptbeschäftigung besteht`,
  run: (values, takenUp) => {
    const outcome = geringfuegigEntlohnt.run(values, takenUp);
    if (!outcome?.holds) return outcome;
    const arts = values[MINIJOB_ARGS.indexOf('choice')];
    const holds =
      andererMinijob(arts) &&
      !column(arts).some((art) => typeof art === 'string' && HAUPTBESCHAEFTIGUNG.has(art));
    return holds ? outcome : { holds: false, detail: [] };
  },
};

/**
 * A Minijob test with the exemption from the RV in the other Minijobs: `nebenBefreitem` — one of them
 * is exempt, which works for every Minijob taken up later; `ohneAnderen` — there is none, so an
 * exemption of an earlier one has ended (GfR 2026 B 2.2.4.1, 2.2.4.4). `artAt`, `befreitAt`: where
 * the columns stand among the arguments.
 */
function mitAnderemMinijob(
  test: HintTest,
  args: readonly FieldType[],
  mode: 'nebenBefreitem' | 'ohneAnderen',
  artAt: number,
  befreitAt: number,
): HintTest {
  return {
    args,
    describe: (labels) =>
      `${test.describe(labels.slice(0, befreitAt))} und ${mode === 'nebenBefreitem' ? `laut „${labels[befreitAt] ?? ''}“ ein anderer Minijob von der Rentenversicherung befreit ist` : `laut „${labels[artAt] ?? ''}“ kein anderer Minijob besteht`}`,
    run: (values, takenUp) => {
      const outcome = test.run(values.slice(0, befreitAt), takenUp);
      if (!outcome?.holds) return outcome;
      const holds =
        mode === 'nebenBefreitem'
          ? andererMinijob(values[artAt], values[befreitAt] ?? null)
          : !andererMinijob(values[artAt]);
      return holds ? outcome : { holds: false, detail: [] };
    },
  };
}
const minijobMitAnderem = (mode: 'nebenBefreitem' | 'ohneAnderen') =>
  mitAnderemMinijob(
    geringfuegigEntlohnt,
    [...MINIJOB_LEAVE_ARGS, 'choice'],
    mode,
    MINIJOB_ARGS.indexOf('choice'),
    MINIJOB_LEAVE_ARGS.length,
  );

/** A test and one more date behind its arguments `args`, compared with the start day. */
const mitDatum = (
  test: HintTest,
  args: readonly FieldType[],
  holds: (date: FieldValue, on: FieldValue) => boolean,
  describe: (date: string, on: string) => string,
  note?: (date: FieldValue) => string,
): HintTest => ({
  args: [...args, 'date'],
  describe: (labels) =>
    `${test.describe(labels.slice(0, -1))} und ${describe(labels.at(-1) ?? '', labels[args.indexOf('date')] ?? '')}`,
  run: (values, takenUp) => {
    const outcome = test.run(values.slice(0, args.length), takenUp);
    if (!outcome?.holds) return outcome;
    const date = values[args.length] ?? null;
    if (!holds(date, values[args.indexOf('date')] ?? null)) return { holds: false, detail: [] };
    return note === undefined ? outcome : { ...outcome, detail: [...outcome.detail, note(date)] };
  },
});
/** A Minijob test with one more date (audit 2026-12-24). */
const minijobMitDatum = (
  holds: (date: FieldValue, on: FieldValue) => boolean,
  describe: (date: string, on: string) => string,
) => mitDatum(geringfuegigEntlohnt, MINIJOB_LEAVE_ARGS, holds, describe);

/**
 * The waiver of the freedom from the RV works only for the future (§ 5 Abs. 4 S. 3 SGB VI;
 * Geringfügigkeits-Richtlinien 2026 B 2.2.4.2): received after the first day, it leaves the time up
 * to then free. The day counts, not the month as for the exemption (`inSpaeteremMonat`). Received on
 * the first day it works from the day after; that one day is left out.
 */
const verzichtNote = (received: FieldValue) =>
  `Eingang der Verzichtserklärung: ${formatGermanDate(String(received))}.`;
const isLater = (date: FieldValue, on: FieldValue) =>
  typeof date === 'string' &&
  typeof on === 'string' &&
  isIsoDate(date) &&
  isIsoDate(on) &&
  date > on;
const verzichtNachBeginn: HintTest = {
  args: ['date', 'date'],
  describe: ([received = '', on = '']) => `„${received}“ nach „${on}“ liegt`,
  run: ([received = null, on = null]) => {
    if (received === null || on === null) return undefined;
    const holds = isLater(received, on);
    return { holds, detail: holds ? [verzichtNote(received)] : [] };
  },
};
/** The same together with a test that says whether the job is a Minijob. */
const mitVerzichtNachBeginn = (test: HintTest, args: readonly FieldType[]) =>
  mitDatum(
    test,
    args,
    isLater,
    (received, on) => verzichtNachBeginn.describe([received, on]),
    verzichtNote,
  );

const WIRKT_AB = (received: string) =>
  `Wirkt ab ${formatGermanDate(`${received.slice(0, 7)}-01` as IsoDate)}.`;

/**
 * E.g. the RV exemption request reaches the employer after the month the job began: it works from
 * the start of that month (§ 6 Abs. 4 S. 2 SGB VI; Geringfügigkeits-Richtlinien B 2.2.4.1).
 */
const inSpaeteremMonat: HintTest = {
  args: ['date', 'date'],
  describe: ([later = '', earlier = '']) =>
    `„${later}“ in einem späteren Kalendermonat als „${earlier}“ liegt`,
  run: ([later, earlier]) => {
    if (typeof later !== 'string' || typeof earlier !== 'string') return undefined;
    if (!isIsoDate(later) || !isIsoDate(earlier)) return undefined;
    const month = later.slice(0, 7);
    const holds = month > earlier.slice(0, 7);
    return { holds, detail: holds ? [WIRKT_AB(later)] : [] };
  },
};

/** A test that says whether the job is a Minijob, with a request received in a later month. */
const mitBefreiungVerspaetet = (test: HintTest, args: readonly FieldType[]) =>
  mitDatum(
    test,
    args,
    (received, on) => inSpaeteremMonat.run([received, on])?.holds === true,
    (received, on) => inSpaeteremMonat.describe([received, on]),
    (received) => WIRKT_AB(String(received)),
  );

/**
 * A Minijob next to a main employment: free in the unemployment insurance even when it is added to
 * the main employment in the other branches (§ 27 Abs. 2 SGB III). A main job resting in parental
 * leave is none.
 */
const minijobNebenHauptbeschaeftigung: HintTest = {
  args: MINIJOB_LEAVE_ARGS,
  optional: 1,
  describe: ([fixed = '', expected = '', , , on = '', art = '', , , , , , leave]) =>
    `„${fixed}“ bzw. „${expected}“ höchstens bei der Geringfügigkeitsgrenze des Jahres von „${on}“ liegt und laut „${art}“ eine Hauptbeschäftigung besteht${leaveText(leave)}`,
  run: ([
    fixed,
    expected,
    oneOff,
    entitled,
    on,
    arts,
    pays,
    starts,
    kind,
    beitrag,
    zuschuss,
    leave,
  ]) => {
    const own = geringfuegigkeit(true).run(
      [fixed, expected, oneOff, entitled, on, kind, beitrag, zuschuss].map(
        (value) => value ?? null,
      ),
    );
    if (!own) return undefined;
    const rest = withoutResting(arts, pays, leave);
    const { haupt } = otherJobs(rest.arts, pays ?? null, starts ?? null);
    return {
      holds: own.holds && haupt,
      ...(own.uncertain || rest.uncertain ? { uncertain: true } : {}),
      detail: [...own.detail, ...rest.notes],
    };
  },
};

/** Next to the only main job, resting in parental leave: the person may still work there. */
const minijobNebenRuhenderHauptbeschaeftigung: HintTest = {
  args: MINIJOB_ARGS,
  describe: (labels) =>
    `${minijobNebenHauptbeschaeftigung.describe(labels)}, die in Elternzeit ruht`,
  run: (values) => {
    const running = minijobNebenHauptbeschaeftigung.run(values);
    const resting = minijobNebenHauptbeschaeftigung.run([...values, true]);
    const { uncertain } = withoutResting(values[5], null, true);
    return (
      running &&
      resting && {
        holds: running.holds && !resting.holds && uncertain,
        detail: [],
      }
    );
  },
};

/**
 * The monthly pay of the other jobs that is added to this one, itself subject to insurance, for the
 * Übergangsbereich (Rundschreiben Übergangsbereich 20.12.2022, Tz. 4.2.2): only jobs subject to
 * insurance — not a civil servant's, not a short-term job, not the Minijob taken up first next to a
 * main employment (§ 20 Abs. 2a S. 1 SGB IV); Minijobs that are added up count. This job is a main
 * employment unless `own`, its regular monthly pay with the one-off payments (yearly view / 12), is
 * within the Minijob limit. A job abroad or a missing amount or start leaves the sum uncertain.
 */
function insuredOtherPay(
  own: number,
  limit: number,
  jobs: OtherJobs,
  source = 'Rundschreiben Übergangsbereich Tz. 4.2.2',
) {
  const haupt = own > limit || jobs.haupt;
  const minijobs = jobs.rows.filter((row) => row.art === 'minijob');
  const first = haupt
    ? [...minijobs].sort((a, b) => (a.seit ?? '').localeCompare(b.seit ?? ''))[0]
    : undefined;
  let sum = 0;
  let uncertain = first !== undefined && minijobs.some((row) => row.seit === undefined);
  const left: string[] = [];
  for (const row of jobs.rows) {
    if (row.art === 'svpflichtig' || (row.art === 'minijob' && row !== first)) {
      if (row.cents === undefined) uncertain = true;
      else sum += row.cents;
    } else if (row.art === 'ausland') {
      uncertain = true;
      left.push('Beschäftigung im Ausland (bitte prüfen)');
    } else if (row.art === 'minijob') {
      left.push('der zuerst aufgenommene Minijob neben der Hauptbeschäftigung');
    } else if (row.art === 'beamter') {
      left.push('Bezüge als Beamtin oder Beamter');
    } else if (row.art === 'kurzfristig') {
      left.push('kurzfristige Beschäftigung');
    }
  }
  const notes =
    jobs.rows.length === 0
      ? []
      : [
          `Mitgerechnet aus anderen Beschäftigungen: ${euro(sum)} im Monat${left.length > 0 ? `; nicht mitgerechnet: ${[...new Set(left)].join(', ')}` : ''} (${source}).`,
        ];
  return { cents: sum, uncertain, notes };
}

/**
 * Übergangsbereich (§ 20 Abs. 2 SGB IV): the regular monthly pay — yearly view divided by twelve —
 * with the pay of the other jobs subject to insurance (`insuredOtherPay`) above the Minijob limit
 * and at most 2.000 €. A year without data holds, uncertain. So does a job that gets above the Minijob
 * limit only with the short-term ones: the forms' earlier rules sort out Minijobs and short-term jobs,
 * so here both are subject to insurance (GfR 2026 B 2.3.3, example 4d; audit 2026-12-24).
 */
const uebergangsbereich = uebergangsbereichTest(false);
/** The same only where the pay of another job counts in it (audit 2026-12-25). */
const uebergangsbereichMitAnderen = uebergangsbereichTest(true);

function uebergangsbereichTest(onlyWithOthers: boolean): HintTest {
  return {
    args: MINIJOB_LEAVE_ARGS,
    optional: 1,
    describe: ([
      fixed = '',
      expected = '',
      oneOff = '',
      entitled = '',
      on = '',
      art = '',
      pay = '',
      ,
      ,
      ,
      ,
      leave,
    ]) =>
      `„${fixed}“ bzw. „${expected}“ mit „${oneOff}“ (nur bei „${entitled}“) und „${pay}“ der laut „${art}“ versicherungspflichtigen anderen Beschäftigungen im Monat über der Geringfügigkeitsgrenze des Jahres von „${on}“ und höchstens bei 2.000 € liegen${onlyWithOthers ? ' und das Entgelt einer anderen Beschäftigung mitzählt' : ''}${leaveText(leave)}`,
    run: ([
      fixed,
      expected,
      oneOff,
      entitled,
      on,
      arts,
      pays,
      starts,
      kind,
      beitrag,
      zuschuss,
      leave,
    ]) => {
      const pay = payOf(fixed, expected, kind, beitrag, zuschuss, on);
      const mine = pay.cents;
      const year = yearOf(on);
      if (mine === undefined || year === undefined) return undefined;
      const lower = RECHENGROESSEN[year]?.geringfuegigkeitsgrenzeMonat;
      if (lower === undefined) {
        return {
          holds: true,
          uncertain: true,
          detail: [
            `Für ${year} ist die Geringfügigkeitsgrenze in der App nicht hinterlegt – bitte selbst prüfen.`,
          ],
        };
      }
      const limit = cents(lower) ?? 0;
      const own = yearlyPay(mine, oneOff ?? null, entitled ?? null).yearly / 12;
      const addedUp = own <= limit && andererMinijob(arts);
      const rest = withoutResting(arts, addedUp ? null : pays, leave);
      const jobs = otherJobs(rest.arts, pays ?? null, starts ?? null);
      const others = insuredOtherPay(own, limit, jobs);
      if (onlyWithOthers && others.cents === 0) return { holds: false, detail: [] };
      const { yearly, facts } = yearlyPay(mine + others.cents, oneOff ?? null, entitled ?? null);
      const monthly = yearly / 12;
      const shortTerm = jobs.rows.reduce(
        (sum, row) => (row.art === 'kurzfristig' ? sum + (row.cents ?? 0) : sum),
        0,
      );
      const together = monthly + shortTerm;
      const reaches = (value: number) =>
        value > limit && value <= UEBERGANGSBEREICH_OBERGRENZE_CENT;
      // Of several main jobs in parental leave one may be counted that rests: without it the pay may
      // come back into the range (audit 2026-12-25).
      const withoutOneAtRest =
        rest.uncertain &&
        monthly > UEBERGANGSBEREICH_OBERGRENZE_CENT &&
        jobs.rows.some((row, at) => {
          if (!HAUPTBESCHAEFTIGUNG.has(row.art)) return false;
          const running = jobs.rows.map((other, i) =>
            i === at ? { ...other, art: RUHEND } : other,
          );
          const counted = insuredOtherPay(own, limit, { rows: running, haupt: true }).cents;
          return reaches(yearlyPay(mine + counted, oneOff ?? null, entitled ?? null).yearly / 12);
        });
      if (monthly <= limit && together > limit && together <= UEBERGANGSBEREICH_OBERGRENZE_CENT) {
        return {
          holds: true,
          uncertain: true,
          detail: [
            `${facts}, im Monat ${euro(Math.round(monthly))}; einschließlich kurzfristiger Beschäftigungen ${euro(Math.round(together))} im Monat; Übergangsbereich ${year}: über ${euro(limit)} bis ${euro(UEBERGANGSBEREICH_OBERGRENZE_CENT)}. Das gilt, solange auch diese versicherungspflichtig sind (Geringfügigkeits-Richtlinien B 2.3.3, Beispiel 4d).`,
            ...pay.notes,
            ...rest.notes,
          ],
        };
      }
      return {
        holds: reaches(monthly),
        // Above 2.000 € nothing left out could bring the pay back into it.
        ...(((others.uncertain || pay.uncertain || rest.uncertain) &&
          monthly <= UEBERGANGSBEREICH_OBERGRENZE_CENT) ||
        withoutOneAtRest
          ? { uncertain: true }
          : {}),
        detail: [
          `${facts}, im Monat ${euro(Math.round(monthly))}; Übergangsbereich ${year}: über ${euro(limit)} bis ${euro(UEBERGANGSBEREICH_OBERGRENZE_CENT)}.`,
          ...pay.notes,
          ...rest.notes,
          ...others.notes,
        ],
      };
    },
  };
}

/**
 * Arguments of the short-term tests: the employer's start, end, working days, framework agreement
 * and fixed term; the person's earlier jobs (kind, from, until, working days, monthly pay); the pay
 * (fixed, expected, one-off amounts and entitlement); the other current jobs (kind, monthly pay,
 * start, fixed until); the bAV (kind, contribution, subsidy); agricultural business; the person's kind
 * of pension, its start and the day the person left working life. Since the Personalfragebogen 1.4.0,
 * optional: the first entry with this employer, new or changed employment, parental leave and the
 * exemption from the RV in the other current jobs, the kind of a pension from abroad, the start of a
 * Pension wegen Alters, the person's main status and the kind of a job at rest.
 */
const KURZFRISTIG_ARGS: readonly FieldType[] = [
  'date',
  'date',
  'number',
  'boolean',
  'boolean',
  'choice',
  'date',
  'date',
  'number',
  'money',
  'money',
  'money',
  'money',
  'boolean',
  'choice',
  'money',
  'date',
  'date',
  ...UMWANDLUNG_ARGS,
  'boolean',
  'choice',
  'date',
  'date',
  'date',
  'choice',
  'boolean',
  'choice',
  'choice',
  'date',
  'choice',
  'choice',
];
const KURZFRISTIG_OPTIONAL = 8;
/** The same with one more date behind them (`mitDatum`). */
const KURZFRISTIG_DATUM_ARGS: readonly FieldType[] = [...KURZFRISTIG_ARGS, 'date'];
/** The same with full or part time and the weekly hours on call behind them (`kurzfristigJeNachArbeitstagen`). */
const KURZFRISTIG_STUNDEN_ARGS: readonly FieldType[] = [...KURZFRISTIG_ARGS, 'choice', 'number'];
/** Whether a test names the job and the others like the short-term tests, at the same places. */
const readsShortTerm = (args: readonly FieldType[] | undefined) =>
  args === KURZFRISTIG_ARGS || args === KURZFRISTIG_DATUM_ARGS || args === KURZFRISTIG_STUNDEN_ARGS;
/** Where these eight begin among `KURZFRISTIG_ARGS`. */
const KURZFRISTIG_LATER = KURZFRISTIG_ARGS.length - KURZFRISTIG_OPTIONAL;
/** Where the working days of the job, the kinds and the working days of the earlier ones stand among `KURZFRISTIG_ARGS`. */
const KURZFRISTIG_TAGE = 2;
const KURZFRISTIG_VB_ART = 5;
const KURZFRISTIG_VB_TAGE = 8;
/** Where the agricultural business stands among `KURZFRISTIG_ARGS`. */
const KURZFRISTIG_LANDWIRTSCHAFT = KURZFRISTIG_LATER - 4;
/** Where the fixed and, behind it, the expected pay stand among `KURZFRISTIG_ARGS`. */
const KURZFRISTIG_ENTGELT = 10;
/** Where the one-off amounts stand among `KURZFRISTIG_ARGS`. */
const KURZFRISTIG_ONE_OFF = 12;
/** Where the kinds of the other current jobs stand among `KURZFRISTIG_ARGS`. */
const KURZFRISTIG_JOB_ART = 14;

const isoOrUndefined = (value: FieldValue | undefined) =>
  typeof value === 'string' && isIsoDate(value) ? value : undefined;
const numberOrUndefined = (value: FieldValue | undefined) =>
  typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? Number(value) : undefined;
const column = (value: FieldValue | undefined): readonly FieldValue[] =>
  Array.isArray(value) ? value : [];

interface ShortTermFacts {
  job: ShortTermJob;
  limit: number;
  /** This job's regular monthly pay (yearly view / 12), undefined when not answered. */
  own: number | undefined;
  /** Pay of other short-term jobs running at the same time (B 2.3.3). */
  parallel: number;
  facts: string;
}

function shortTermFacts(values: readonly FieldValue[]): ShortTermFacts | 'noYear' | undefined {
  const [beginn, bis, tage, rahmen, befristet, vbArt, vbVon, vbBis, vbTage, vbEntgelt] = values;
  const [
    fixed,
    expected,
    oneOff,
    entitled,
    jobArt,
    jobEntgelt,
    jobSeit,
    jobBis,
    kind,
    beitrag,
    zuschuss,
    landwirtschaft,
    rentenart,
    renteSeit,
    ausgeschiedenSeit,
  ] = values.slice(10);
  const [auslandsrenteArt, pensionSeit] = values.slice(KURZFRISTIG_LATER + 4);
  const start = isoOrUndefined(beginn);
  if (start === undefined) return undefined;
  const limitValue = RECHENGROESSEN[start.slice(0, 4)]?.geringfuegigkeitsgrenzeMonat;
  if (limitValue === undefined) return 'noYear';
  const altersrente =
    rentenart === 'altersvoll' ||
    rentenart === 'versorgungswerkAlter' ||
    auslandsrenteArt === 'altersvoll';
  const job: ShortTermJob = {
    beginn: start,
    bis: isoOrUndefined(bis),
    arbeitstage: numberOrUndefined(tage),
    rahmenvereinbarung: typeof rahmen === 'boolean' ? rahmen : undefined,
    befristet: typeof befristet === 'boolean' ? befristet : undefined,
    frueher: column(vbArt).map((art, i) => ({
      art: typeof art === 'string' ? art : '',
      von: isoOrUndefined(column(vbVon)[i]),
      bis: isoOrUndefined(column(vbBis)[i]),
      arbeitstage: numberOrUndefined(column(vbTage)[i]),
      entgelt: cents(column(vbEntgelt)[i] ?? null),
    })),
    laufend: column(jobArt).flatMap((art, i) =>
      art === 'kurzfristig'
        ? [{ von: isoOrUndefined(column(jobSeit)[i]), bis: isoOrUndefined(column(jobBis)[i]) }]
        : [],
    ),
    landwirtschaft: landwirtschaft === true,
    // Out of working life (GfR B 2.3.3.3, "z. B. Bezieher einer Vollrente wegen Alters"): since the
    // start of an old-age pension — not a partial one —, or since the day a person in the household
    // names.
    ausscheiden:
      [altersrente ? renteSeit : undefined, pensionSeit]
        .flatMap((value) => isoOrUndefined(value) ?? [])
        .sort()[0] ?? isoOrUndefined(ausgeschiedenSeit),
  };
  const mine = payOf(fixed, expected, kind, beitrag, zuschuss, beginn).cents;
  const yearly = mine === undefined ? undefined : yearlyPay(mine, oneOff ?? null, entitled ?? null);
  const end = job.bis ?? start;
  const parallel = column(jobArt).reduce<number>((sum, art, i) => {
    const seit = isoOrUndefined(column(jobSeit)[i]);
    const until = isoOrUndefined(column(jobBis)[i]);
    const running = (seit === undefined || seit <= end) && (until === undefined || until >= start);
    return art === 'kurzfristig' && running
      ? sum + (cents(column(jobEntgelt)[i] ?? null) ?? 0)
      : sum;
  }, 0);
  return {
    job,
    limit: cents(limitValue) ?? 0,
    own: yearly === undefined ? undefined : Math.round(yearly.yearly / 12),
    parallel,
    facts: yearly?.facts ?? '',
  };
}

const FORTSETZUNG_NOTE =
  'Schließt die Aushilfe an einen Minijob oder eine versicherungspflichtige Beschäftigung bei ihm an, ist zu vermuten, dass diese fortgesetzt wird – dann ist sie nicht kurzfristig, sondern bis zur Geringfügigkeitsgrenze ein Minijob (109) und darüber versicherungspflichtig (101). Anders, wenn mindestens zwei Monate dazwischen liegen oder es eine völlig andere Tätigkeit ist (Geringfügigkeits-Richtlinien B 2.4): bitte klären.';

/**
 * Earlier time with this same employer that nobody entered: it counts for the time limit like any
 * other of the calendar year, and an extension goes on from the first day (GfR 2026 B 2.3.2, B 3.2).
 * The first entry tells of it — for a new employment only within the year of the start, for a change
 * always —, but neither its days nor whether it was short-term. Covered once an earlier job of the
 * person holds that day. A Minijob or insured job with this employer less than two months before
 * speaks for its continuation instead (B 2.4): asked where the person names one, which may have been
 * elsewhere, and for a new employment in January and February, because the form asks only for the year
 * of the start. `seitErsteintritt`: a changed job measured from its first entry, whose time before the
 * change is no other job.
 */
function fruehereZeitHier(
  job: ShortTermJob,
  ersteintritt: FieldValue | undefined,
  anlass: FieldValue | undefined,
  seitErsteintritt: boolean,
): string | undefined {
  const first = isoOrUndefined(ersteintritt);
  if (first === undefined || first >= job.beginn) return undefined;
  const year = job.beginn.slice(0, 4);
  const newYear = `${year}-01-01`;
  if (!seitErsteintritt) {
    const change = anlass === 'aenderung';
    const justBefore = job.frueher.some(
      (row) =>
        (row.art === 'minijob' || row.art === 'mehr') &&
        (row.von === undefined || row.von < job.beginn) &&
        (row.bis === undefined || endOfMonths(addDays(row.bis, 1), 2) >= job.beginn),
    );
    const lastYear = !change && first < newYear;
    if (justBefore || (lastYear && endOfMonths(newYear, 2) >= job.beginn)) {
      return `Die Person war laut Ersteintritt (${formatGermanDate(first)}) schon bei diesem Arbeitgeber beschäftigt. ${FORTSETZUNG_NOTE}`;
    }
    if (lastYear) return undefined;
  }
  const day = first > newYear ? first : newYear;
  const entered = job.frueher.some(
    (row) => row.von !== undefined && row.von <= day && (row.bis === undefined || row.bis >= day),
  );
  return entered
    ? undefined
    : `Laut Ersteintritt war die Person schon ab ${formatGermanDate(first)} bei diesem Arbeitgeber beschäftigt; diese Zeit steht nicht bei den früheren Beschäftigungen. War sie kurzfristig, zählt sie für die Zeitgrenze mit, ebenso bei einer Verlängerung die Zeit seit dem Beginn (Geringfügigkeits-Richtlinien B 2.3.2, B 3.2).${seitErsteintritt ? '' : ` ${FORTSETZUNG_NOTE}`}`;
}

/** Main occupations by status: self-employed, civil servant, a voluntary or military service. */
const HAUPTTAETIGKEIT: readonly FieldValue[] = ['selbstaendig', 'beamter', 'dienst'];
const ARBEITNEHMER: FieldValue = 'arbeitnehmer';
const NEBEN_HAUPTTAETIGKEIT_NOTE =
  'Die Aushilfe läuft neben einer Hauptbeschäftigung, einer selbständigen Tätigkeit oder einem Dienst: grundsätzlich nicht berufsmäßig, auch nach früheren Beschäftigungen im Kalenderjahr (Geringfügigkeits-Richtlinien B 2.3.3.1).';
/** An Arbeitnehmer by status without a main job on the first day: 110 above the limit is open. */
const OHNE_HAUPTBERUF_NOTE =
  'Die Person ist nach ihrem Status Arbeitnehmerin oder Arbeitnehmer, nennt aber keine andere Beschäftigung, die am ersten Tag als Hauptbeschäftigung läuft; ein Minijob ist keine. Neben einer Hauptbeschäftigung wäre diese in der Regel nicht berufsmäßig (Geringfügigkeits-Richtlinien B 2.3.3.1); ohne eine solche kann sie von mehr als untergeordneter wirtschaftlicher Bedeutung sein (B 2.3.3) und wäre dann über der Geringfügigkeitsgrenze versicherungspflichtig (101). Bitte nachfragen, wovon die Person sonst lebt, was sie danach vorhat und ob sie arbeitsuchend gemeldet ist.';
/** Berufsmäßig by status or benefit, but a main job is running: the two do not go together. */
const HAUPTBERUF_LAEUFT_NOTE =
  'Eine Angabe spricht für Berufsmäßigkeit (zum Beispiel arbeitslos, Grundsicherungsgeld oder das Vorhaben nach der Schule), daneben läuft aber eine Hauptbeschäftigung, eine selbständige Tätigkeit oder ein Dienst: Neben ihr ist eine kurzfristige Beschäftigung in der Regel nicht berufsmäßig, auch über der Geringfügigkeitsgrenze (Geringfügigkeits-Richtlinien B 2.3.3.1, Beispiel 39). Berufsmäßig und dann versicherungspflichtig (101) ist, wer beschäftigungslos und arbeit- oder ausbildungsuchend gemeldet ist (B 2.3.3.5). Bitte klären, ob die Hauptbeschäftigung noch besteht.';

/**
 * Whether a main occupation runs beside a job on its first day: then a short-term job is of minor
 * economic importance, and neither earlier jobs of the year nor a benefit makes it berufsmäßig (B
 * 2.3.3.1, example 39). A main job at rest in parental leave or unpaid leave is none (B 2.3.3.4).
 */
function hauptberufLaeuft(
  start: IsoDate,
  arts: FieldValue | undefined,
  starts: FieldValue | undefined,
  leave: FieldValue | undefined,
  status: FieldValue | undefined,
): boolean {
  if (inLeave(leave)) return false;
  const since = column(starts);
  return (
    HAUPTTAETIGKEIT.includes(status ?? null) ||
    column(arts).some(
      (art, i) =>
        typeof art === 'string' &&
        (HAUPTBESCHAEFTIGUNG.has(art) || art === 'beamter') &&
        (isoOrUndefined(since[i]) ?? start) <= start,
    )
  );
}

/** The same with the arguments of the short-term tests. */
const nebenHaupttaetigkeit = (values: readonly FieldValue[], start: IsoDate) =>
  hauptberufLaeuft(
    start,
    values[KURZFRISTIG_JOB_ART],
    values[KURZFRISTIG_JOB_ART + 2],
    values[KURZFRISTIG_LATER + 2],
    values[KURZFRISTIG_LATER + 6],
  );

/** A short-term job is fixed in advance (GfR B 2.3, 2.4); "befristet: Nein" rules it out. */
const nichtImVorausBefristet = (job: ShortTermJob) =>
  job.befristet === false && job.rahmenvereinbarung !== true;

/**
 * Whether the job chosen as short-term is one (Geringfügigkeits-Richtlinien 2026 B 2.3): within the
 * time limit, not regular and — where Berufsmäßigkeit matters — not above the pay limit counting the
 * short-term jobs running at the same time or in the same month (B 2.3.3, examples 4c, 4d).
 * `gegeben`: for a person who is not berufsmäßig by status — berufsmäßig only from earlier jobs
 * (B 2.3.3.3), and not next to a main occupation (B 2.3.3.1). `bisGrenze`: for a person berufsmäßig
 * by status — only within the pay limit, or, uncertain, next to a running main occupation. An
 * Arbeitnehmer by status without one is uncertain above the limit; both only where a form hands over
 * the status (audit 2026-12-25). Open facts: holds, uncertain (the employer's choice stands,
 * with a check); so does a job without any pay (audit 2026-12-25). `werkstudent`: a Werkstudent
 * job with a fixed term of at most three months, in an agricultural business 15 weeks (B 2.3.4), is
 * also short-term and then reported as 110 (Rundschreiben Studenten und Praktikanten Tz. C 1); one that
 * only changes has run since its first entry (B 2.4, B 3.2; audit 2026-12-25); the
 * working days are not asked there, so only that time counts, and with earlier jobs its fixed weekdays. `werkstudentBisGrenze`: the same for a
 * person berufsmäßig by status.
 */
function kurzfristigkeit(
  mode: 'gegeben' | 'bisGrenze' | 'werkstudent' | 'werkstudentBisGrenze',
): HintTest {
  const dreiMonate = mode === 'werkstudent' || mode === 'werkstudentBisGrenze';
  const bisGrenze = mode === 'bisGrenze' || mode === 'werkstudentBisGrenze';
  return {
    args: KURZFRISTIG_ARGS,
    optional: KURZFRISTIG_OPTIONAL,
    describe: ([beginn = '', bis = '', tage = '', rahmen = '', , vbArt = '', ...rest]) =>
      `die Aushilfe von „${beginn}“ bis „${bis}“ (mit „${tage}“, „${rahmen}“, den früheren Beschäftigungen laut „${vbArt}“ und den laufenden Aushilfen laut „${rest[8] ?? ''}“${rest[19] === undefined ? '' : `; eine nicht genannte Zeit bei diesem Arbeitgeber seit „${rest[19]}“ ist zu prüfen, ebenso, ob eine Beschäftigung dort nur fortgesetzt wird`}) die Zeitgrenze von drei Monaten oder 70 Arbeitstagen einhält, nicht regelmäßig ist und ${bisGrenze ? 'mit den gleichzeitigen oder im selben Monat liegenden Aushilfen höchstens die Geringfügigkeitsgrenze erreicht' + (rest[25] === undefined ? '' : ' (neben einer laufenden Hauptbeschäftigung, einer selbständigen Tätigkeit oder einem Dienst auch mehr, dann ist es zu prüfen)') : 'nicht nach den früheren Beschäftigungen berufsmäßig mit einem Entgelt über der Geringfügigkeitsgrenze ist'}${dreiMonate ? '; sie dauert höchstens drei Monate, im landwirtschaftlichen Betrieb 15 Wochen' : ''}${dreiMonate && rest[19] !== undefined ? `, bei einer Änderung gerechnet ab „${rest[19]}“` : ''}`,
    run: (values) => {
      const facts = shortTermFacts(values);
      if (facts === undefined) return undefined;
      if (facts === 'noYear') {
        return {
          holds: true,
          uncertain: true,
          detail: ['Für dieses Jahr ist die Geringfügigkeitsgrenze in der App nicht hinterlegt.'],
        };
      }
      const { job, limit, own, parallel } = facts;
      const [ersteintritt, anlass] = values.slice(KURZFRISTIG_LATER);
      const first = isoOrUndefined(ersteintritt);
      const seitErsteintritt = dreiMonate && anlass === 'aenderung';
      const from =
        seitErsteintritt && first !== undefined && first < job.beginn ? first : job.beginn;
      const last = letzterTagDerZeitgrenze(from, job.landwirtschaft === true);
      if (dreiMonate && (job.bis === undefined || job.bis > last)) {
        return { holds: false, detail: [] };
      }
      const time = zeitgrenze(job);
      const regular = regelmaessig(job);
      const total = own === undefined ? undefined : own + parallel + entgeltImSelbenMonat(job);
      const payOver = total !== undefined && total > limit;
      const detail = [...time.detail];
      if (dreiMonate && job.bis !== undefined && job.bis > endOfMonths(from, 3)) {
        detail.push(
          'Im landwirtschaftlichen Betrieb gelten 15 Wochen statt drei Monaten (Geringfügigkeits-Richtlinien B 2.3.4).',
        );
      }
      if (regular) {
        detail.push(
          'Rahmenvereinbarung ohne Befristung oder über mehr als ein Jahr: regelmäßig, keine kurzfristige Beschäftigung (Geringfügigkeits-Richtlinien B 2.3).',
        );
      }
      if (total !== undefined && own !== undefined && total !== own) {
        detail.push(
          `Mit den gleichzeitig laufenden oder im selben Monat liegenden Aushilfen ${euro(total)} im Monat (Geringfügigkeits-Richtlinien B 2.3.3).`,
        );
      }
      const open = !dreiMonate && nichtImVorausBefristet(job);
      if (open) {
        detail.push(
          'Nicht im Voraus befristet: keine kurzfristige Beschäftigung (Geringfügigkeits-Richtlinien B 2.3, 2.4).',
        );
      }
      let notShortTerm = time.status === 'ueberschritten' || regular || open;
      let uncertain = time.status === 'offen';
      const hier = fruehereZeitHier(job, ersteintritt, anlass, seitErsteintritt);
      if (hier !== undefined && !notShortTerm) {
        uncertain = true;
        detail.push(hier);
      }
      let berufsmaessig = false;
      if (!bisGrenze) {
        const vorher = berufsmaessigNachVorbeschaeftigungen(job, limit);
        const earlier =
          (vorher.holds || vorher.uncertain) && nebenHaupttaetigkeit(values, job.beginn)
            ? { holds: false, uncertain: false, detail: [NEBEN_HAUPTTAETIGKEIT_NOTE] }
            : vorher;
        if (payOver || own === undefined) detail.push(...earlier.detail);
        if (earlier.holds && payOver) berufsmaessig = true;
        if (earlier.holds && own === undefined) uncertain = true;
        if (earlier.uncertain && payOver) uncertain = true;
        if (
          values[KURZFRISTIG_LATER + 6] === ARBEITNEHMER &&
          // Retired with a Pension wegen Alters, whatever the status says (Tobias 2026-12-25).
          isoOrUndefined(values[KURZFRISTIG_LATER + 5]) === undefined &&
          (payOver || own === undefined) &&
          !berufsmaessig &&
          !notShortTerm &&
          !nebenHaupttaetigkeit(values, job.beginn)
        ) {
          uncertain = true;
          detail.push(OHNE_HAUPTBERUF_NOTE);
        }
      } else {
        const readsStatus = values.length > KURZFRISTIG_LATER + 6;
        if (payOver && readsStatus && nebenHaupttaetigkeit(values, job.beginn)) {
          uncertain = true;
          detail.push(HAUPTBERUF_LAEUFT_NOTE);
        } else if (payOver) {
          // The pay alone settles it, whatever the days are.
          berufsmaessig = true;
          uncertain = false;
        }
        if (own === undefined) uncertain = true;
      }
      if (berufsmaessig && total !== undefined) {
        notShortTerm = true;
        detail.push(
          `Berufsmäßig und mit ${euro(total)} im Monat über der Geringfügigkeitsgrenze von ${euro(limit)}: keine kurzfristige Beschäftigung (Geringfügigkeits-Richtlinien B 2.3.3).`,
        );
      }
      if (own === 0 && !notShortTerm) {
        uncertain = true;
        detail.push(UNPAID_NOTE);
      }
      return { holds: !notShortTerm, ...(uncertain ? { uncertain: true } : {}), detail };
    },
  };
}

/**
 * Short-term by its end, its working days and the earlier jobs, only the answer „befristet: Nein“
 * speaks against it: the two contradict each other (audit 2026-12-25).
 */
const kurzfristigBisAufBefristung: HintTest = {
  args: KURZFRISTIG_ARGS,
  optional: KURZFRISTIG_OPTIONAL,
  describe: (labels) =>
    `„${labels[4] ?? ''}“ mit „nein“ beantwortet ist, sonst aber ${kurzfristigkeit('gegeben').describe(labels)}`,
  run: (values) =>
    values[4] === false
      ? kurzfristigkeit('gegeben').run(values.map((value, i) => (i === 4 ? true : value)))
      : { holds: false, detail: [] },
};

/** The days of the week as the form names them, Monday first. */
const WOCHENTAGE = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];

/** The average working days a week: as stated, else over a shift cycle or a year. */
function arbeitstageJeWoche([proWoche, imZyklus, zyklusWochen, imJahr]: readonly (
  FieldValue | undefined
)[]): number | undefined {
  const [cycle, weeks, year] = [imZyklus, zyklusWochen, imJahr].map(numberOrUndefined);
  return (
    numberOrUndefined(proWoche) ??
    (cycle !== undefined && weeks ? cycle / weeks : year === undefined ? undefined : year / 52)
  );
}

/**
 * The working days from one day to another after the agreed working time: the fixed weekdays counted, or
 * the days a week, in a shift cycle or a year spread over it. Paid leave counts (GfR B 2.3). Undefined
 * where the working time names no days (hours on call, another model).
 */
function arbeitstageLautArbeitszeit(
  from: IsoDate,
  until: IsoDate,
  [fest, ...durchschnitt]: readonly (FieldValue | undefined)[],
): number | undefined {
  const total = dayNumber(until) - dayNumber(from) + 1;
  const weekdays = column(fest);
  if (weekdays.length > 0) {
    const first = weekday(from);
    return Array.from({ length: total }, (_, i) => WOCHENTAGE[(first + i) % 7] ?? '').filter(
      (day) => weekdays.includes(day),
    ).length;
  }
  const perWeek = arbeitstageJeWoche(durchschnitt);
  return perWeek === undefined ? undefined : Math.round((total * perWeek) / 7);
}

const ARBEITSTAGE_UNBEKANNT_NOTE =
  'Wie viele Arbeitstage es werden, geht aus der vereinbarten Arbeitszeit nicht hervor.';
const FRUEHERE_ARBEITSTAGE_NOTE =
  'Die Arbeitstage einer früheren Beschäftigung des Jahres fehlen; hier ist mit den wenigsten möglichen gerechnet – bitte klären.';
/** The arguments of a short-term test with the fewest working days of the earlier jobs entered without them. */
function withFewEarlierDays(job: readonly FieldValue[]): FieldValue[] {
  const [arts, starts, ends, days] = [KURZFRISTIG_VB_ART, 6, 7, KURZFRISTIG_VB_TAGE].map((at) =>
    column(job[at]),
  ) as [readonly FieldValue[], readonly FieldValue[], readonly FieldValue[], readonly FieldValue[]];
  const least = arts.map((art, i) => {
    const [from, until] = [isoOrUndefined(starts[i]), isoOrUndefined(ends[i])];
    return numberOrUndefined(days[i]) !== undefined || from === undefined || until === undefined
      ? (days[i] ?? null)
      : String(wenigsteArbeitstage(art, dayNumber(until) - dayNumber(from) + 1));
  });
  return job.map((value, i) => (i === KURZFRISTIG_VB_TAGE ? least : value));
}

/**
 * A job nobody chose as an Aushilfe, fixed to at most a year, is short-term with at most 70 (in an
 * agricultural business 90) working days, whatever its calendar days (GfR 2026 B 2.3.1, B 2.3.4). They
 * are not asked there, so the agreed working time gives them: only for a doubt, never for a key (audit
 * 2026-12-25) — except fixed weekdays within three months, which can be counted. Up to three months
 * (15 weeks) `kurzfristigBefristetBisDreiMonate` decides; only where it finds the job berufsmäßig from earlier jobs, for want of the working days by the calendar days alone,
 * the same doubt remains, there also with an unknown number. Over a year the job is regular (B 2.3).
 * The end given is one fixed in advance, whatever „befristet“ says. Arguments: fixed weekdays, days a
 * week, days and weeks of a shift cycle, days a year, then those of the short-term tests.
 */
const kurzfristigNachArbeitstagen: HintTest = {
  args: ['multiChoice', 'number', 'number', 'number', 'number', ...KURZFRISTIG_ARGS],
  optional: KURZFRISTIG_OPTIONAL,
  describe: ([fest = '', proWoche = '', imZyklus = '', , imJahr = '', ...labels]) =>
    `von „${labels[0] ?? ''}“ bis „${labels[1] ?? ''}“ mehr als drei Monate, aber höchstens ein Jahr liegt, nach „${fest}“, „${proWoche}“, „${imZyklus}“ oder „${imJahr}“ höchstens 70 Arbeitstage hineinfallen (bei „${labels[KURZFRISTIG_LANDWIRTSCHAFT] ?? ''}“ mehr als 15 Wochen und höchstens 90 Arbeitstage) und die Beschäftigung auch mit den früheren und laufenden Aushilfen kurzfristig wäre; bis zu drei Monaten (15 Wochen) nur, wenn sie allein nach den Kalendertagen früherer Beschäftigungen berufsmäßig ist  (dort auch, wenn die Arbeitstage nicht bekannt sind)`,
  run: (values) => {
    const at = kurzfristigNachArbeitstagen.args.length - KURZFRISTIG_ARGS.length;
    const job = values.slice(at).map((value, i) => (i === 4 ? true : value));
    const from = isoOrUndefined(job[0]);
    const until = isoOrUndefined(job[1]);
    if (from === undefined || until === undefined) return undefined;
    const farm = job[KURZFRISTIG_LANDWIRTSCHAFT] === true;
    const inTime = until <= letzterTagDerZeitgrenze(from, farm);
    // There the short-term rules count the fixed weekdays themselves (`testArguments`).
    if (inTime && column(values[0]).length > 0) return { holds: false, detail: [] };
    const shortTerm = (days: FieldValue) =>
      kurzfristigkeit('gegeben').run(job.map((value, i) => (i === 2 ? days : value)));
    if (until > endOfMonths(from, 12) || (inTime && shortTerm(null)?.holds !== false)) {
      return { holds: false, detail: [] };
    }
    const days = arbeitstageLautArbeitszeit(from, until, values.slice(0, at));
    if (days === undefined) {
      // Read as none: the known days of the earlier jobs may be more than 70 by themselves.
      return inTime && shortTerm('0')?.holds
        ? { holds: true, detail: [ARBEITSTAGE_UNBEKANNT_NOTE] }
        : undefined;
    }
    const judged = shortTerm(String(days));
    // Without the working days of an earlier job the short-term rules judge by the calendar days: perhaps
    // there are few of them (audit 2026-12-25).
    const few =
      judged?.holds === false
        ? kurzfristigkeit('gegeben').run(
            withFewEarlierDays(job).map((value, i) => (i === 2 ? String(days) : value)),
          )
        : undefined;
    const outcome = few?.holds
      ? { ...few, detail: [FRUEHERE_ARBEITSTAGE_NOTE, ...few.detail] }
      : judged;
    return (
      outcome && {
        ...outcome,
        detail: [
          `Rund ${days} Arbeitstage bis zum ${formatGermanDate(until)} nach der vereinbarten Arbeitszeit.`,
          ...outcome.detail,
        ],
      }
    );
  },
};

/** Weekly hours from which a job counts as full time in the hints; what is usual in the business nobody asks. */
const VOLLZEIT_STUNDEN = 35;
/** The longest working day (§ 3 ArbZG). */
const STUNDEN_JE_TAG = 10;

/**
 * The same for a job on call or in „anderes Modell“, whose working days nobody asked for: it may be
 * short-term with few enough, if its hours fit into them (audit 2026-12-25). Hours that are not known count
 * as 35 a week in full time, else as none. A form asks this only for those models; elsewhere the days are
 * known. Arguments: those of the short-term tests, full or part time, the weekly hours on call.
 */
const kurzfristigJeNachArbeitstagen: HintTest = {
  args: KURZFRISTIG_STUNDEN_ARGS,
  describe: (labels) =>
    `von „${labels[0] ?? ''}“ bis „${labels[1] ?? ''}“ mehr als drei Monate (bei „${labels[KURZFRISTIG_LANDWIRTSCHAFT] ?? ''}“ mehr als 15 Wochen), aber höchstens ein Jahr liegt und die Beschäftigung mit so wenigen Arbeitstagen, wie ihre Stunden laut „${labels[KURZFRISTIG_ARGS.length + 1] ?? ''}“ zulassen (höchstens zehn am Tag; ohne Angabe zählt „${labels[KURZFRISTIG_ARGS.length] ?? ''}“ Vollzeit mit 35 in der Woche), auch mit den früheren und laufenden Aushilfen zusammen, kurzfristig wäre`,
  run: (all) => {
    const values = all.slice(0, KURZFRISTIG_ARGS.length);
    const [form, onCall] = all.slice(KURZFRISTIG_ARGS.length);
    const [from, until] = values.slice(0, 2).map(isoOrUndefined);
    if (from === undefined || until === undefined) return undefined;
    const farm = values[KURZFRISTIG_LANDWIRTSCHAFT] === true;
    if (until <= letzterTagDerZeitgrenze(from, farm) || until > endOfMonths(from, 12)) {
      return { holds: false, detail: [] };
    }
    const weekly = numberOrUndefined(onCall) ?? (form === 'vollzeit' ? VOLLZEIT_STUNDEN : 0);
    const weeks = (dayNumber(until) - dayNumber(from) + 1) / 7;
    const days = String(Math.floor((weekly * weeks) / STUNDEN_JE_TAG));
    const fewest = values.map((value, i) =>
      i === KURZFRISTIG_TAGE ? days : i === 4 ? true : value,
    );
    return { holds: kurzfristigkeit('gegeben').run(fewest)?.holds === true, detail: [] };
  },
};

/**
 * The opposite of a test, with the same facts — e.g. why a job chosen as short-term is none, so a
 * 101 proposal names the limit that failed (Tobias 2026-11-08). Undecided stays undecided.
 */
function negated(test: HintTest): HintTest {
  return {
    args: test.args,
    ...(test.optional === undefined ? {} : { optional: test.optional }),
    describe: (labels) => `nicht zutrifft, dass ${test.describe(labels)}`,
    run: (values, takenUp) => {
      const outcome = test.run(values, takenUp);
      return outcome && { ...outcome, holds: !outcome.holds };
    },
  };
}

const WERKSTUDENT_STUNDEN = 20;
const WERKSTUDENT_TAGE = 26 * 7;
const UEBER_26_WOCHEN_NOTE =
  '; in den letzten 12 Monaten schon mehr als 20 Wochenstunden – mehr als 26 Wochen im Jahr beenden es (Tz. A 1.2.4 d), bitte prüfen';
/** The exception for the hours above 20 is written for one job; the sum of several is not named. */
const MEHRERE_UEBER_20_NOTE =
  'Die 20 Stunden sind erst mit einer anderen Beschäftigung überschritten oder werden durch sie noch weiter überschritten; die Ausnahme für das Wochenende, abends und nachts beschreibt das Rundschreiben für eine Beschäftigung (Tz. A 1.2.4 a). Ob die Person noch überwiegend studiert, bitte mit der Krankenkasse klären.';
const hours = (value: number) => String(value).replace('.', ',');

/**
 * The Werkstudentenprivileg (§ 6 Abs. 1 Nr. 3 SGB V, § 27 Abs. 4 Nr. 2 SGB III; Rundschreiben
 * Studenten und Praktikanten 23.11.2016, Tz. A 1.2.4, checked in the text 2026-11-02): only in the
 * semester breaks, or at most 20 hours a week in the lecture period with the other jobs together;
 * above that only with the hours beyond 20 at weekends, evenings or nights (example 1: 18 + 7 at the
 * weekend) and fixed to at most 26 weeks (examples 1, 2, 4). Holds, uncertain: missing hours of this
 * job, or of another one while the sum stays within 20; a missing end; more than 20 hours elsewhere
 * in the last 12 months next to a job above 20 hours or only in the semester breaks (the 26-week
 * rule, Tz. A 1.2.4 b, d); hours above 20 with another job. Where this job alone keeps within 20, nobody
 * is asked when the hours lie: `randzeitenOffen`. Arguments: semester breaks only, hours, the hours beyond 20 at weekends,
 * evenings or nights, fixed term, start, fixed until, more than 20 hours in the last 12 months, hours
 * of the other jobs (column).
 */
const werkstudentenprivileg: HintTest = {
  args: ['boolean', 'number', 'boolean', 'boolean', 'date', 'date', 'boolean', 'number'],
  describe: ([ferien = '', stunden = '', randzeiten = '', , , , , andere = '']) =>
    `nach „${ferien}“, „${stunden}“ (mit „${andere}“) und „${randzeiten}“ das Werkstudentenprivileg gilt`,
  run: ([ferien, stunden, randzeiten, befristet, beginn, bis, ueber20, andere]) => {
    if (ferien === true) {
      return {
        holds: true,
        ...(ueber20 === true ? { uncertain: true } : {}),
        detail: [
          `Nur in der vorlesungsfreien Zeit: Werkstudentenprivileg unabhängig von den Stunden (Rundschreiben Studenten und Praktikanten Tz. A 1.2.4 b)${ueber20 === true ? UEBER_26_WOCHEN_NOTE : ''}.`,
        ],
      };
    }
    const own = numberOrUndefined(stunden);
    if (own === undefined) {
      return {
        holds: true,
        uncertain: true,
        detail: ['Die Wochenstunden in der Vorlesungszeit fehlen – bitte prüfen.'],
      };
    }
    const others = column(andere).reduce<number>(
      (sum, value) => sum + (numberOrUndefined(value) ?? 0),
      0,
    );
    const total = own + others;
    const sum =
      others > 0
        ? `${hours(own)} + ${hours(others)} Stunden anderer Beschäftigungen = ${hours(total)} Wochenstunden`
        : `${hours(total)} Wochenstunden`;
    if (total <= WERKSTUDENT_STUNDEN) {
      const unknown = column(andere).some((value) => numberOrUndefined(value) === undefined);
      return {
        holds: true,
        ...(unknown ? { uncertain: true } : {}),
        detail: [
          `${sum}: höchstens 20 (Rundschreiben Studenten und Praktikanten Tz. A 1.2.4 a).`,
          ...(unknown
            ? [
                'Die Stunden einer anderen Beschäftigung fehlen; sie zählen mit – bitte nachfragen und prüfen.',
              ]
            : []),
        ],
      };
    }
    if (randzeiten !== true) {
      return {
        holds: false,
        detail: [
          own > WERKSTUDENT_STUNDEN
            ? `${sum} in der Vorlesungszeit, die Stunden über 20 nicht am Wochenende, abends oder nachts: kein Werkstudentenprivileg (Tz. A 1.2.4 a, Beispiele 2 und 4).`
            : `${sum} in der Vorlesungszeit: kein Werkstudentenprivileg (Tz. A 1.2.4 a, Beispiele 2 und 4).`,
        ],
      };
    }
    const start = isoOrUndefined(beginn);
    const end = isoOrUndefined(bis);
    const tooLong =
      befristet === false ||
      (start !== undefined &&
        end !== undefined &&
        dayNumber(end) - dayNumber(start) + 1 > WERKSTUDENT_TAGE);
    if (tooLong) {
      return {
        holds: false,
        detail: [
          `${sum}, unbefristet oder länger als 26 Wochen: kein Werkstudentenprivileg (Tz. A 1.2.4 a, Beispiel 1).`,
        ],
      };
    }
    const open = befristet !== true || start === undefined || end === undefined;
    return {
      holds: true,
      ...(open || ueber20 === true || others > 0 ? { uncertain: true } : {}),
      detail: [
        `${sum}, die Stunden über 20 am Wochenende, abends oder nachts, höchstens 26 Wochen befristet: Werkstudentenprivileg (Tz. A 1.2.4 a)${ueber20 === true ? UEBER_26_WOCHEN_NOTE : ''}.`,
        ...(others > 0 ? [MEHRERE_UEBER_20_NOTE] : []),
      ],
    };
  },
};

/**
 * The days above 20 hours a week in the year up to `end`: this job from `start` on and the earlier
 * periods (columns), overlaps once. `complete`: every period has its days and hours.
 */
function daysAbove20(
  von: FieldValue | undefined,
  bis: FieldValue | undefined,
  stunden: FieldValue | undefined,
  start: IsoDate,
  end: IsoDate,
): { days: number; complete: boolean } {
  const last = dayNumber(end);
  // The same day a year earlier no longer lies in the year.
  const first = last - 364;
  const untils = column(bis);
  const rates = column(stunden);
  const periods = column(von).map((value, i) => ({
    from: isoOrUndefined(value),
    until: isoOrUndefined(untils[i]),
    rate: numberOrUndefined(rates[i]),
  }));
  const spans = periods
    .flatMap(({ from, until, rate }) =>
      from === undefined ||
      until === undefined ||
      (rate !== undefined && rate <= WERKSTUDENT_STUNDEN)
        ? []
        : [[dayNumber(from), dayNumber(until)] as const],
    )
    .concat([[dayNumber(start), last]])
    .sort(([a], [b]) => a - b);
  let days = 0;
  let counted = first - 1;
  for (const [from, until] of spans) {
    const begin = Math.max(from, counted + 1);
    const stop = Math.min(until, last);
    if (stop < begin) continue;
    days += stop - begin + 1;
    counted = stop;
  }
  return {
    days,
    complete:
      periods.length > 0 &&
      periods.every((p) => p.from !== undefined && p.until !== undefined && p.rate !== undefined),
  };
}

/**
 * The Werkstudentenprivileg with the earlier periods above 20 hours a week counted (Tz. A 1.2.4 d):
 * within 26 weeks together with this job they leave nothing to check. This job counts with all its
 * days, whatever its hours; without its end or with a gap in the periods the check stays (audit of
 * December 2026). Arguments: those of `werkstudentenprivileg`, then start, end and weekly hours of the
 * periods (columns).
 */
const werkstudentenprivilegMitZeiten: HintTest = {
  args: [...werkstudentenprivileg.args, 'date', 'date', 'number'],
  describe: (labels) =>
    `${werkstudentenprivileg.describe(labels)}; die Zeiten mit über 20 Wochenstunden von „${labels[8] ?? ''}“ bis „${labels[9] ?? ''}“ dürfen mit dieser Beschäftigung im Jahr bis zu ihrem Ende 26 Wochen nicht überschreiten`,
  run: (values) => {
    const base = values.slice(0, werkstudentenprivileg.args.length);
    const checked = werkstudentenprivileg.run(base);
    const plain = werkstudentenprivileg.run(base.map((value, i) => (i === 6 ? false : value)));
    const [von, bis, stunden] = values.slice(werkstudentenprivileg.args.length);
    const start = isoOrUndefined(base[4]);
    const end = isoOrUndefined(base[5]);
    if (!plain || checked?.detail[0] === plain.detail[0]) return checked;
    if (start === undefined || end === undefined || end < start) return checked;
    const { days, complete } = daysAbove20(von, bis, stunden, start, end);
    if (!complete || days > WERKSTUDENT_TAGE) return checked;
    return {
      ...plain,
      detail: [
        ...plain.detail,
        `Zeiten mit über 20 Wochenstunden im Jahr bis ${formatGermanDate(end)}, diese Beschäftigung ganz mitgezählt: zusammen ${days} Kalendertage, erlaubt sind ${WERKSTUDENT_TAGE} (Tz. A 1.2.4 d).`,
      ],
    };
  },
};

/**
 * More than 26 weeks (182 days) above 20 hours a week within a year, counted back from the end of
 * this job, which counts with its own days (Rundschreiben Studenten und Praktikanten Tz. A 1.2.4 d,
 * example 3): then no Werkstudentenprivileg, not even in the semester breaks. Only for a job itself
 * above 20 hours: full-time, or by its hours in the lecture period. A prescribed Zwischenpraktikum
 * does not count and may be among the periods, so it always asks for a check. Arguments: start and
 * end of the earlier periods and their weekly hours (columns), start and end of this job, full-time
 * or part-time, hours in the lecture period.
 */
const mehrAls26WochenUeber20Stunden: HintTest = {
  args: ['date', 'date', 'number', 'date', 'date', 'choice', 'number'],
  describe: ([von = '', bis = '', , beginn = '', ende = '', form = '', stunden = '']) =>
    `die Zeiten mit über 20 Wochenstunden von „${von}“ bis „${bis}“ und diese Beschäftigung von „${beginn}“ bis „${ende}“ (laut „${form}“ oder „${stunden}“ selbst über 20 Wochenstunden) in dem Jahr bis zu ihrem Ende zusammen mehr als 26 Wochen ergeben`,
  run: ([von, bis, stunden, beginn, ende, form, eigene]) => {
    const start = isoOrUndefined(beginn);
    const end = isoOrUndefined(ende);
    if (start === undefined || end === undefined || end < start) return undefined;
    const own = numberOrUndefined(eigene);
    const over = own === undefined ? form === 'vollzeit' : own > WERKSTUDENT_STUNDEN;
    if (!over) return { holds: false, detail: [] };
    const { days } = daysAbove20(von, bis, stunden, start, end);
    return {
      holds: days > WERKSTUDENT_TAGE,
      uncertain: true,
      detail: [
        `Zusammen ${days} Kalendertage mit mehr als 20 Wochenstunden im Jahr bis ${formatGermanDate(end)}, erlaubt sind ${WERKSTUDENT_TAGE} (Rundschreiben Studenten und Praktikanten Tz. A 1.2.4 d); ein vorgeschriebenes Zwischenpraktikum zählt nicht mit.`,
      ],
    };
  },
};

const WOCHEN_JE_MONAT = 52 / 12;

/**
 * Weekly hours of this job from the working-time answers, unrounded; undefined where the model gives
 * none.
 */
function exactWeeklyHours(
  model: FieldValue | undefined,
  values: readonly FieldValue[],
  shifts: readonly (FieldValue | undefined)[] = [],
) {
  const [woche, mo, di, mi, don, fr, sa, so, abruf, monat, jahr] = values.map(numberOrUndefined);
  const [zyklus, wochen] = shifts.map(numberOrUndefined);
  switch (model) {
    case 'wechselnd':
    case 'gleitzeit':
    case 'vertrauen':
      return woche;
    case 'festeTage': {
      const days = [mo, di, mi, don, fr, sa, so];
      return days.every((day) => day === undefined)
        ? undefined
        : days.reduce<number>((sum, day) => sum + (day ?? 0), 0);
    }
    case 'abruf':
      return abruf;
    case 'monatsstunden':
      return monat === undefined ? undefined : monat / WOCHEN_JE_MONAT;
    case 'jahresarbeitszeit':
      return jahr === undefined ? undefined : jahr / 52;
    // The average over a shift cycle, for a form that hands over its hours and weeks.
    case 'schicht':
      return zyklus === undefined || !wochen ? undefined : zyklus / wochen;
    default:
      return undefined;
  }
}

const twoDecimals = (value: number) => Math.round(value * 100) / 100;
/** The same with two decimals, as the hour limits compare them and the texts name them. */
function weeklyHours(...answers: Parameters<typeof exactWeeklyHours>) {
  const exact = exactWeeklyHours(...answers);
  return exact === undefined ? undefined : twoDecimals(exact);
}

/**
 * A student in a job the employer chose as Minijob or "sv-pflichtig" that is not a Minijob, alone or
 * added to the other Minijobs (§ 8 Abs. 2 SGB IV): the Werkstudentenprivileg with the weekly hours of
 * the working-time answers and the other jobs (TK Fachinformation Studierende 2026, Beispiel 6;
 * Rundschreiben Studenten und Praktikanten Tz. A 1.2.4 a). Whether hours above 20 lie at weekends is
 * not asked here, so above 20 there is no privilege; without hours no proposal (undefined). The
 * last two arguments, hours and weeks of a shift cycle, came with the Personalfragebogen 1.4.0.
 */
const werkstudentenprivilegNachArbeitszeit: HintTest = {
  args: [
    'choice',
    ...Array<FieldType>(11).fill('number'),
    'boolean',
    'date',
    'date',
    'boolean',
    'number',
    'number',
    'number',
  ],
  optional: 2,
  describe: ([modell = '', ...rest]) =>
    `nach den Wochenstunden laut „${modell}“ (mit „${rest[15] ?? ''}“) höchstens 20 Wochenstunden vorliegen und damit das Werkstudentenprivileg gilt`,
  run: (values) => {
    const [modell, ...rest] = values;
    const own = weeklyHours(modell, rest.slice(0, 11), rest.slice(16));
    if (own === undefined) return undefined;
    const [befristet, beginn, bis, ueber20, andere] = rest.slice(11, 16);
    return werkstudentenprivileg.run(
      [false, String(own), false, befristet, beginn, bis, ueber20, andere].map(
        (value) => value ?? null,
      ),
    );
  },
};

/** The same, also where the hours of this job are not known and the others leave room: it may apply. */
const werkstudentenprivilegNachArbeitszeitMoeglich: HintTest = {
  ...werkstudentenprivilegNachArbeitszeit,
  describe: (labels) =>
    `${werkstudentenprivilegNachArbeitszeit.describe(labels)} oder die Wochenstunden nicht bekannt sind`,
  run: (values) => {
    const known = werkstudentenprivilegNachArbeitszeit.run(values);
    if (known) return known;
    const others = werkstudentenprivileg.run([false, '0', false, ...values.slice(12, 17)]);
    return { holds: others?.holds === true, detail: [] };
  },
};

const ARBEITSLOS_STUNDEN = 15;

/**
 * Less than 15 hours a week, together with the other jobs: only then the claim to Arbeitslosengeld
 * remains and with it the exemption in the Arbeitslosenversicherung (§ 27 Abs. 5, § 138 Abs. 3
 * SGB III; Geringfügigkeits-Richtlinien 2026 B 4). Missing hours of another job ask for a check;
 * without the hours of this job no result, unless the others reach the limit alone. Arguments: the
 * working-time model with its hours as in `werkstudentenprivilegNachArbeitszeit`, the hours of the
 * other jobs (column), hours and weeks of a shift cycle.
 */
const wenigerAls15Wochenstunden: HintTest = {
  args: ['choice', ...Array<FieldType>(14).fill('number')],
  describe: ([modell = '', ...rest]) =>
    `nach den Wochenstunden laut „${modell}“ (mit „${rest[11] ?? ''}“) weniger als 15 Wochenstunden vorliegen`,
  run: ([modell, ...rest]) => {
    const own = weeklyHours(modell, rest.slice(0, 11), rest.slice(12));
    const jobs = column(rest[11]).map(numberOrUndefined);
    const others = jobs.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    if (own === undefined && others < ARBEITSLOS_STUNDEN) return undefined;
    const total = Math.round(((own ?? 0) + others) * 100) / 100;
    const holds = total < ARBEITSLOS_STUNDEN;
    const unknown = holds && jobs.includes(undefined);
    return {
      holds,
      ...(unknown ? { uncertain: true } : {}),
      detail: [
        others > 0
          ? `${own === undefined ? '' : `${hours(own)} + `}${hours(others)} Stunden anderer Beschäftigungen = ${hours(total)} Wochenstunden.`
          : `${hours(total)} Wochenstunden.`,
        ...(unknown
          ? ['Die Stunden einer anderen Beschäftigung fehlen; sie zählen mit – bitte nachfragen.']
          : []),
      ],
    };
  },
};

/**
 * The weekly hours of this job by its working-time answers, against what is usual for full or part
 * time (December 2026): for hints only, the usual full time of a business is not asked. Hours a month or
 * a year are rounded to a tenth of an hour a week: 151,55 a month (35 × 4,33) are a week of 35 hours. Arguments:
 * the working-time model with its hours as in `werkstudentenprivilegNachArbeitszeit`, hours and weeks of
 * a shift cycle.
 */
function wochenstunden(bound: string, holds: (hours: number) => boolean): HintTest {
  return {
    args: ['choice', ...Array<FieldType>(13).fill('number')],
    describe: ([modell = '']) => `nach den Wochenstunden laut „${modell}“ ${bound} vorliegen`,
    run: ([modell, ...rest]) => {
      const exact = exactWeeklyHours(modell, rest.slice(0, 11), rest.slice(11));
      if (exact === undefined) return undefined;
      const converted = modell === 'monatsstunden' || modell === 'jahresarbeitszeit';
      const own = converted ? Math.round(exact * 10) / 10 : twoDecimals(exact);
      return { holds: holds(own), detail: [`${hours(own)} Wochenstunden.`] };
    },
  };
}

const STUNDEN_DES_TAGES = 24;

/** The form takes the days a week with one decimal: 1.85 becomes 1.8 (audit 2026-12-26). */
const RUNDUNG_TAGE_JE_WOCHE = 0.05;

/**
 * More than 24 hours on each working day, by the agreed hours and working days (audit 2026-12-26): one of
 * the two is wrong, unless only the rounding of the days a week makes it so. Arguments: the working-time
 * model with its hours as in `wochenstunden`, then the working days a week, in a shift cycle and in a year.
 */
const mehrAls24StundenJeArbeitstag: HintTest = {
  args: ['choice', ...Array<FieldType>(16).fill('number')],
  describe: ([modell = '', ...rest]) =>
    `die Arbeitszeit laut „${modell}“ mehr als 24 Stunden je Arbeitstag ergibt („${rest[13] ?? ''}“, auch wenn der Wert gerundet ist, „${rest[14] ?? ''}“ oder „${rest[15] ?? ''}“)`,
  run: ([modell, ...rest]) => {
    const week = exactWeeklyHours(modell, rest.slice(0, 11), rest.slice(11, 13));
    const days = arbeitstageJeWoche([rest[13], rest[14], rest[12], rest[15]]);
    if (week === undefined || !days) return undefined;
    const atMost = numberOrUndefined(rest[13]) === undefined ? days : days + RUNDUNG_TAGE_JE_WOCHE;
    return {
      holds: twoDecimals(week / atMost) > STUNDEN_DES_TAGES,
      detail: [`Rechnerisch ${hours(twoDecimals(week / days))} Stunden je Arbeitstag.`],
    };
  },
};

/**
 * A part higher than the whole it is part of (audit 2026-12-26). Arguments: the part and the whole, two
 * amounts or two columns of a table, where the first such row is named.
 */
const teilUeberGesamtbetrag: HintTest = {
  args: ['money', 'money'],
  describe: ([teil = '', gesamt = '']) => `„${teil}“ höher ist als „${gesamt}“`,
  run: ([teil, gesamt]) => {
    const wholes = Array.isArray(gesamt) ? gesamt : [gesamt];
    const known = (Array.isArray(teil) ? teil : [teil]).flatMap((value, i) => {
      const [part, whole] = [cents(value ?? null), cents(wholes[i] ?? null)];
      return part === undefined || whole === undefined ? [] : [{ part, whole }];
    });
    if (known.length === 0) return undefined;
    const wrong = known.find(({ part, whole }) => part > whole);
    return {
      holds: wrong !== undefined,
      detail: wrong ? [`${euro(wrong.part)} von insgesamt ${euro(wrong.whole)}.`] : [],
    };
  },
};

/**
 * More working days than calendar days from the first to the last day of a job (December 2026).
 * Arguments: the days, the start and the end — of this job, which counts from its first entry when it
 * only changes, or as columns of a table, where the first such row is named.
 */
const mehrArbeitstageAlsKalendertage: HintTest = {
  args: ['number', 'date', 'date'],
  describe: ([tage = '', von = '', bis = '']) =>
    `„${tage}“ mehr ist als die Zahl der Kalendertage von „${von}“ bis „${bis}“`,
  run: ([tage, von, bis], takenUp) => {
    const rows: [FieldValue | undefined, FieldValue | undefined, FieldValue | undefined][] =
      Array.isArray(tage)
        ? tage.map((days, i) => [days, column(von)[i], column(bis)[i]])
        : [[tage, takenUp ?? von, bis]];
    const known = rows.flatMap(([days, from, until]) => {
      const [worked, start, end] = [
        numberOrUndefined(days),
        isoOrUndefined(from),
        isoOrUndefined(until),
      ];
      return worked === undefined || start === undefined || end === undefined || end < start
        ? []
        : [{ worked, start, end, days: dayNumber(end) - dayNumber(start) + 1 }];
    });
    if (known.length === 0) return undefined;
    const wrong = known.find((job) => job.worked > job.days);
    return {
      holds: wrong !== undefined,
      detail: wrong
        ? [
            `${wrong.worked} Arbeitstage vom ${formatGermanDate(wrong.start)} bis ${formatGermanDate(wrong.end)}, das sind ${wrong.days} Kalendertage.`,
          ]
        : [],
    };
  },
};

/** Where the pay stands among the arguments of `rechtsanspruchUeber`, after the hourly wage. */
const CLAIM_PAY = 15;

/**
 * The monthly pay the agreed hours give a claim to, at the hourly wage and at least the minimum wage, next to
 * the stated one. Arguments as in `rechtsanspruchUeber`; undefined where they do not tell.
 */
function claimByHours([modell, ...rest]: readonly FieldValue[]) {
  // Unrounded: hours a month at exactly the limit must not exceed it (audit 2026-12-25).
  const own = exactWeeklyHours(modell, rest.slice(0, 11), rest.slice(11, 13));
  const [wage, fixed, expected, , , on] = rest.slice(13);
  const gross = ownPay(fixed, expected);
  const minimum = cents(RECHENGROESSEN[yearOf(on) ?? '']?.mindestlohnStunde ?? null);
  if (own === undefined || gross === undefined || minimum === undefined) return undefined;
  const rate = Math.max(cents(wage ?? null) ?? 0, minimum);
  return { own, rate, minimum, gross, claim: Math.round(own * rate * WOCHEN_JE_MONAT) };
}

/**
 * The agreed weekly hours give a claim above a limit of the monthly pay although the stated pay keeps
 * it: at least the pay the person is legally entitled to counts, not a lower one paid (Geringfügigkeits-
 * Richtlinien 2026 B 2.2.1; for the Übergangsbereich docs/rechtliches.md § 12). The hours are paid with the
 * hourly wage, where one is stated, and at least with the minimum wage. Both sides in the yearly view, with
 * the one-off payments and the bAV; other jobs are left out. The exceptions of § 22 MiLoG are not known: for
 * hints only. Arguments: the working-time model with its hours as in
 * `werkstudentenprivilegNachArbeitszeit`, hours and weeks of a shift cycle, the hourly wage, then those of
 * `hoechstensGeringfuegigkeitsgrenze`.
 */
function rechtsanspruchUeber(bound: 'minijob' | 'uebergangsbereich'): HintTest {
  const pay = geringfuegigkeit(true);
  const name = bound === 'minijob' ? 'Geringfügigkeitsgrenze' : 'Obergrenze des Übergangsbereichs';
  return {
    args: ['choice', ...Array<FieldType>(13).fill('number'), 'money', ...pay.args],
    describe: ([modell = '', ...rest]) =>
      `die Wochenstunden laut „${modell}“ mit „${rest[13] ?? ''}“ oder dem Mindestlohn einen Anspruch über der ${name} ergeben, das angegebene Entgelt („${rest[14] ?? ''}“ bzw. „${rest[15] ?? ''}“) aber ${bound === 'minijob' ? '' : 'über der Geringfügigkeitsgrenze und '}nicht darüber liegt`,
    run: (values) => {
      const found = claimByHours(values);
      if (!found) return undefined;
      const { own, rate, minimum, claim, gross } = found;
      const [, , oneOff = null, entitled = null, on, kind, beitrag, zuschuss] =
        values.slice(CLAIM_PAY);
      const lower = cents(RECHENGROESSEN[yearOf(on) ?? '']?.geringfuegigkeitsgrenzeMonat ?? null);
      if (lower === undefined) return undefined;
      const limit = bound === 'minijob' ? lower : UEBERGANGSBEREICH_OBERGRENZE_CENT;
      const converted = umwandlung(kind, beitrag, zuschuss, on).cents;
      const monthly = (amount: number) =>
        yearlyPay(Math.max(0, amount - converted), oneOff, entitled).yearly / 12;
      const paid = monthly(gross);
      const counted = Math.round(monthly(claim));
      return {
        holds: paid <= limit && (bound === 'minijob' || paid > lower) && monthly(claim) > limit,
        detail: [
          `Angegeben: ${euro(gross)} im Monat. ${hours(twoDecimals(own))} Wochenstunden × ${euro(rate)}${rate === minimum ? ' (gesetzlicher Mindestlohn)' : ''} × 13 : 3 = ${euro(claim)} im Monat${counted === claim ? '' : `, mit Einmalzahlungen und betrieblicher Altersversorgung gerechnet ${euro(counted)}`}; ${name}: ${euro(limit)}.`,
        ],
      };
    },
  };
}

/** The days from Monday to Friday between two days, both included. */
function mondayToFriday(from: IsoDate, until: IsoDate): number {
  const days = dayNumber(until) - dayNumber(from) + 1;
  const rest = Array.from({ length: days % 7 }, (_, i) => (weekday(from) + i) % 7 < 5);
  return Math.floor(days / 7) * 5 + rest.filter(Boolean).length;
}

/**
 * The pay is below the minimum wage of the year this job (or its change) starts in (§ 1 MiLoG; audit
 * 2026-12-26: 1,39 € for 13,90 € went unnoticed): a stated hourly wage by itself, otherwise the monthly pay
 * by the agreed hours. The hours of a month as people work them out — 13 : 3 or 4,33 weeks, or rounded to
 * full hours — all pass. An internship for orientation or next to studies is exempt up to three months
 * (§ 22 Abs. 1 Satz 2 Nr. 2, 3 MiLoG); the other exceptions are not known: for hints only. In a job of less
 * than a month people state the pay of the whole job (example 4a of the Geringfügigkeits-Richtlinien 2026:
 * 800 € for 20 days): only its whole weeks count then, and under a week nothing is said; in a job of exactly
 * one month its days from Monday to Friday, 20 in February (review 2026-12-26). Without a table
 * column, so that the employer sees the hint while filling in. Arguments: hourly wage, fixed and expected pay,
 * start, kind and end of an internship, end of an Aushilfe and of a fixed term, then the working-time model
 * with its hours as in `rechtsanspruchUeber`.
 */
const unterMindestlohn: HintTest = {
  args: [
    'money',
    'money',
    'money',
    'date',
    'choice',
    'date',
    'date',
    'date',
    'choice',
    ...Array<FieldType>(13).fill('number'),
  ],
  describe: ([wage = '', fixed = '', expected = '', on = '', kind = '', until = '', ...rest]) => {
    const [helper = '', fixedTerm = '', modell = ''] = rest;
    return `„${wage}“ oder, ohne ihn, „${fixed}“ bzw. „${expected}“ für die Wochenstunden laut „${modell}“ unter dem gesetzlichen Mindestlohn des Jahres von „${on}“ liegt (nicht bei einem Praktikum zur Orientierung oder neben dem Studium laut „${kind}“ von höchstens drei Monaten bis „${until}“; endet die Beschäftigung laut „${until}“, „${helper}“ oder „${fixedTerm}“ vor Ablauf eines Monats, zählen nur ihre ganzen Wochen, nach genau einem Monat dessen Tage von Montag bis Freitag)`;
  },
  run: ([wage, fixed, expected, on, kind, until, helper, fixedTerm, modell, ...times]) => {
    const start = isoOrUndefined(on);
    const year = yearOf(start);
    const minimum = cents(RECHENGROESSEN[year ?? '']?.mindestlohnStunde ?? null);
    if (start === undefined || year === undefined || minimum === undefined) return undefined;
    if (kind === 'orientierung' || kind === 'begleitend') {
      const end = isoOrUndefined(until);
      if (end === undefined) return undefined;
      if (end <= endOfMonths(start, 3)) return { holds: false, detail: [] };
    }
    const floor = `gesetzlicher Mindestlohn ${year}: ${euro(minimum)}.`;
    const rate = cents(wage ?? null);
    if (rate !== undefined) {
      return { holds: rate < minimum, detail: [`Stundenlohn ${euro(rate)}; ${floor}`] };
    }
    const gross = ownPay(fixed, expected);
    const own = exactWeeklyHours(modell, times.slice(0, 11), times.slice(11));
    if (gross === undefined || !own) return undefined;
    const monthly = own * WOCHEN_JE_MONAT;
    const [end] = [until, helper, fixedTerm]
      .map(isoOrUndefined)
      .filter((day) => day !== undefined && day >= start)
      .sort();
    const month = endOfMonths(start, 1);
    if (end !== undefined && end <= month) {
      const weeks =
        end < month
          ? Math.floor((dayNumber(end) - dayNumber(start) + 1) / 7)
          : mondayToFriday(start, end) / 5;
      const worked = own * weeks;
      return {
        holds: gross < Math.floor(worked * minimum + 1e-6),
        detail:
          worked === 0
            ? []
            : [
                `${euro(gross)} für ${hours(twoDecimals(own))} Wochenstunden vom ${formatGermanDate(start)} bis ${formatGermanDate(end)} sind höchstens rund ${euro(Math.round(gross / worked))} je Stunde; ${floor}`,
              ],
      };
    }
    const fewest = Math.min(own * 4.33, Math.round(monthly));
    return {
      // Whole cents, and no cent lost to the binary fraction.
      holds: gross < Math.floor(fewest * minimum + 1e-6),
      detail: [
        `${euro(gross)} im Monat für ${hours(twoDecimals(own))} Wochenstunden sind rund ${euro(Math.round(gross / monthly))} je Stunde (Wochenstunden × 13 : 3); ${floor}`,
      ],
    };
  },
};

/** The hints on such a claim: their conditions say for which jobs it counts. */
const CLAIM_TESTS: ReadonlySet<string> = new Set([
  'rechtsanspruchUeberGeringfuegigkeitsgrenze',
  'rechtsanspruchUeberUebergangsbereich',
  'rechtsanspruchUeberGeringfuegigkeitsgrenzeOhneKurzfristige',
  'rechtsanspruchUeberUebergangsbereichOhneKurzfristige',
]);

/**
 * The pay tests with the pay the agreed hours give a claim to, where more is due than stated (GfR 2026
 * B 2.2.1; audit 2026-12-25). Alone, above the Minijob limit or 2.000 €, the form's hints name it
 * (`told`); joined with other pay the tests leave out they do not. Undefined without such a claim and in
 * a form without these hints.
 */
export function claimAsPay(
  definition: FormDefinition,
  values: Values,
): (PayReading & { told: boolean }) | undefined {
  const hint = (definition.checkHints ?? []).find(
    ({ when, test }) =>
      test !== undefined &&
      CLAIM_TESTS.has(test.fn) &&
      (when === undefined || evaluateCondition(when, values.valueOf)),
  );
  if (!hint?.test) return undefined;
  const args = testArguments(hint.test, values);
  const found = claimByHours(args);
  if (!found || found.claim <= found.gross) return undefined;
  const { claim } = found;
  const atLeast = (pay: FieldValue) => {
    const value = cents(pay);
    return value === undefined || value >= claim ? pay : (claim / 100).toFixed(2);
  };
  return {
    read: (types, given) => {
      const at = payAt(types);
      return given.map((value, i) =>
        (i === at || i === at + 1) && types[i] === 'money' && !Array.isArray(value)
          ? atLeast(value)
          : value,
      );
    },
    told: (['minijob', 'uebergangsbereich'] as const).some(
      (bound) => rechtsanspruchUeber(bound).run(args)?.holds === true,
    ),
    adds: `das Entgelt, auf das die vereinbarten Stunden einen Anspruch geben (${euro(claim)} im Monat; Geringfügigkeits-Richtlinien B 2.2.1)`,
    note: (value) =>
      `Die vereinbarten Stunden ergeben in der Regel einen Anspruch auf ${euro(claim)} im Monat, mehr als angegeben; mindestens dieser zählt (Geringfügigkeits-Richtlinien B 2.2.1). Mit ihm ergibt sich „${value}“ – bitte Stunden und Verdienst klären.`,
  };
}

/** The first of a month: what a person enters whose papers do not name the day (or month) of birth. */
const monatserster: HintTest = {
  args: ['date'],
  describe: ([day = '']) => `„${day}“ der Erste eines Monats ist`,
  run: ([day]) =>
    typeof day === 'string' && isIsoDate(day)
      ? { holds: day.endsWith('-01'), detail: [] }
      : undefined,
};

/** `geringfuegigEntlohnt` with the arguments of the short-term tests. */
const geringfuegigEntlohntLaut = (values: readonly FieldValue[], takenUp?: IsoDate) => {
  const [on] = values;
  const [fixed, expected, oneOff, entitled, arts, pays, starts, , kind, beitrag, zuschuss] =
    values.slice(10);
  const leave = values[KURZFRISTIG_LATER + 2];
  return geringfuegigEntlohnt.run(
    [fixed, expected, oneOff, entitled, on, arts, pays, starts, kind, beitrag, zuschuss, leave].map(
      (value) => value ?? null,
    ),
    takenUp,
  );
};

/**
 * A job chosen as short-term that is not one, but a Minijob next to the other jobs
 * (`geringfuegigEntlohnt`). The pay of other short-term jobs running at the same time counts only where
 * nothing but the Berufsmäßigkeit speaks against a short-term job (B 2.3.3, example 4d): beyond the
 * time limit, regular or not fixed in advance the job is no short-term one, and short-term jobs are not
 * added to a Minijob (B 2.2.2, example 16; audit 2026-12-25).
 */
const geringfuegigNebenKurzfristigen: HintTest = {
  args: KURZFRISTIG_ARGS,
  optional: KURZFRISTIG_OPTIONAL,
  describe: ([beginn = '']) =>
    `die Beschäftigung neben den anderen ein Minijob ist und, wenn sie sonst kurzfristig wäre, das Entgelt mit den gleichzeitig laufenden Aushilfen die Geringfügigkeitsgrenze des Jahres von „${beginn}“ einhält`,
  run: (values, takenUp) => {
    const facts = shortTermFacts(values);
    if (facts === undefined || facts === 'noYear' || facts.own === undefined) return undefined;
    const { job } = facts;
    const added =
      zeitgrenze(job).status !== 'ueberschritten' &&
      !regelmaessig(job) &&
      !nichtImVorausBefristet(job);
    if (added && facts.own + facts.parallel > facts.limit) {
      return {
        holds: false,
        detail: [
          `Mit den gleichzeitig laufenden Aushilfen ${euro(facts.own + facts.parallel)} im Monat: über der Geringfügigkeitsgrenze, kein Minijob (Geringfügigkeits-Richtlinien B 2.3.3, Beispiel 4d).`,
        ],
      };
    }
    return geringfuegigEntlohntLaut(values, takenUp);
  },
};

/**
 * A Minijob as the proposals read it: the pay of other short-term jobs running at the same time can
 * count for an Aushilfe only (`geringfuegigNebenKurzfristigen`; audit 2026-12-25). `job`: the arguments of the short-term
 * tests.
 */
const minijobNachArt = (art: FieldValue, job: readonly FieldValue[], takenUp?: IsoDate) =>
  art === 'kurzfristig' || art === 'pruefen'
    ? geringfuegigNebenKurzfristigen.run(job, takenUp)
    : geringfuegigEntlohntLaut(job, takenUp);

/**
 * Limited in advance to three months from the start — of a changed job from its first entry —, by the
 * fixed term or the end of an internship;
 * optionally to 15 weeks in an agricultural business (GfR B 2.3.4).
 */
const hoechstensDreiMonate: HintTest = {
  args: ['date', 'date', 'date', 'boolean'],
  optional: 1,
  describe: ([from = '', until = '', internship = '', farm]) =>
    `„${until}“ oder „${internship}“ höchstens drei Monate${farm === undefined ? '' : ` (bei „${farm}“ 15 Wochen)`} nach „${from}“ liegt`,
  run: ([from, until, internship, farm], takenUp) => {
    const start = takenUp ?? isoOrUndefined(from);
    if (start === undefined) return undefined;
    const ends = [until, internship];
    const last = letzterTagDerZeitgrenze(start, farm === true);
    return { holds: ends.some((end) => (isoOrUndefined(end) ?? '9999-12-31') <= last), detail: [] };
  },
};

/**
 * For the 25 % flat tax of a Werkstudent job or internship (§ 40a Abs. 1 S. 2 EStG): four weeks from
 * the start already hold the 18 consecutive working days it allows, whatever the working week.
 */
const nichtHoechstensVierWochen: HintTest = {
  args: ['date', 'date', 'date'],
  describe: ([from = '', until = '', internship = '']) =>
    `weder „${until}“ noch „${internship}“ höchstens vier Wochen nach „${from}“ liegt`,
  run: ([from, until, internship]) => {
    const start = isoOrUndefined(from);
    if (start === undefined) return undefined;
    const last = addDays(start, 4 * 7 - 1);
    const within = (end: FieldValue | undefined) => (isoOrUndefined(end) ?? '9999-12-31') <= last;
    return { holds: !within(until) && !within(internship), detail: [] };
  },
};

const underAWeek = (from: IsoDate, until: IsoDate) => dayNumber(until) - dayNumber(from) + 1 < 7;

/**
 * Less than a week from the start to one of the ends: the fixed term, since the Personalfragebogen
 * 1.4.0 also the end of an internship or an Aushilfe, which limit the job as well (audit 2026-12-25).
 */
const kuerzerAlsEineWoche: HintTest = {
  args: ['date', 'date', 'date', 'date'],
  optional: 2,
  describe: ([from = '', ...ends]) =>
    `von „${from}“ bis ${ends.map((end) => `„${end}“`).join(' oder ')} weniger als eine Woche liegt`,
  run: ([from, ...ends], takenUp) => {
    const start = isoOrUndefined(from);
    const untils = ends.flatMap((end) => isoOrUndefined(end) ?? []);
    return start === undefined || untils.length === 0
      ? undefined
      : { holds: untils.some((until) => underAWeek(takenUp ?? start, until)), detail: [] };
  },
};

/**
 * A test only where no main occupation runs beside this job on its first day (`hauptberufLaeuft`):
 * for the hints that call a short-term job berufsmäßig (audit 2026-12-25). Arguments: the start, kind
 * and start of the other jobs, parental leave and the person's status, then those of the test.
 */
function ohneHauptberuf(test: HintTest): HintTest {
  const own: readonly FieldType[] = ['date', 'choice', 'date', 'boolean', 'choice'];
  return {
    args: [...own, ...test.args],
    ...(test.optional === undefined ? {} : { optional: test.optional }),
    describe: ([on = '', art = '', , , status = '', ...labels]) =>
      `${test.args.length === 0 ? '' : `${test.describe(labels)} und `}laut „${art}“ und „${status}“ am „${on}“ weder eine Hauptbeschäftigung noch eine selbständige Tätigkeit oder ein Dienst läuft (eine ruhende Beschäftigung zählt nicht)`,
    run: ([on, arts, starts, leave, status, ...values], takenUp) => {
      const start = isoOrUndefined(on);
      return start !== undefined && hauptberufLaeuft(start, arts, starts, leave, status)
        ? { holds: false, detail: [] }
        : test.run(values, takenUp);
    },
  };
}

/**
 * An unständige Beschäftigung (Personengruppen 117, 118) chosen as short-term: fixed to less than a
 * week, but neither short-term nor a Minijob, so subject to insurance. Undecided does not hold. Also
 * for a Werkstudent job or an internship nobody prescribes: under a week the time limit of the
 * short-term test is theirs (GfR 2026 B 2.4). The stated end of the job or the internship (last
 * argument) limits it in advance, also where the employer says „befristet: Nein“ (audit 2026-12-25).
 */
function unstaendigStattKurzfristig(mode: 'gegeben' | 'bisGrenze'): HintTest {
  const kurzfristig = kurzfristigkeit(mode);
  return {
    args: KURZFRISTIG_DATUM_ARGS,
    optional: 1,
    describe: (labels) => {
      const internship = labels[KURZFRISTIG_ARGS.length];
      return `die Beschäftigung weniger als eine Woche dauert${internship === undefined ? '' : ` (das frühere Ende laut „${labels[1] ?? ''}“ oder „${internship}“)`}, aber, im Voraus befristet gerechnet, nicht zutrifft, dass ${kurzfristig.describe(labels)}, und auch kein Minijob vorliegt`;
    },
    run: ([...given], takenUp) => {
      const from = takenUp ?? isoOrUndefined(given[0]);
      const until = [given[1], given[KURZFRISTIG_ARGS.length]]
        .flatMap((end) => isoOrUndefined(end) ?? [])
        .sort()[0];
      if (from === undefined || until === undefined) return undefined;
      const values = given
        .slice(0, KURZFRISTIG_ARGS.length)
        .map((value, i) => (i === 1 ? until : i === 4 ? true : value));
      const shortTerm = kurzfristig.run(values);
      const holds =
        underAWeek(from, until) &&
        shortTerm?.holds === false &&
        geringfuegigNebenKurzfristigen.run(values, takenUp)?.holds !== true;
      return { holds, detail: holds ? shortTerm.detail : [] };
    },
  };
}

/** A job chosen as short-term that is one or, instead, a Minijob: both know the household scheme. */
function kurzfristigOderGeringfuegig(mode: 'gegeben' | 'bisGrenze'): HintTest {
  const kurzfristig = kurzfristigkeit(mode);
  return {
    args: KURZFRISTIG_ARGS,
    optional: KURZFRISTIG_OPTIONAL,
    describe: (labels) =>
      `${kurzfristig.describe(labels)}, oder ${geringfuegigNebenKurzfristigen.describe(labels)}`,
    run: (values, takenUp) => {
      const shortTerm = kurzfristig.run(values);
      return shortTerm?.holds ? shortTerm : geringfuegigNebenKurzfristigen.run(values, takenUp);
    },
  };
}

/**
 * A test of the Werkstudentenregel only where it decides: not for a Minijob or a short-term job, which
 * go first (Rundschreiben Studenten und Praktikanten Tz. C 1). Arguments: those of the test, the kind of
 * this job, the end of an internship (instead of the fixed term, where given), then those of the
 * short-term tests.
 */
function weitergehendeBeschaeftigung(test: HintTest, mode: 'gegeben' | 'werkstudent'): HintTest {
  const at = test.args.length;
  return {
    args: [...test.args, 'choice', 'date', ...KURZFRISTIG_ARGS],
    optional: KURZFRISTIG_OPTIONAL,
    describe: (labels) =>
      `${test.describe(labels.slice(0, at))} und die Beschäftigung weder ein Minijob noch kurzfristig ist`,
    run: (values, takenUp) => {
      const [art = null, internshipEnd = null, start = null, end = null, ...rest] =
        values.slice(at);
      const shortTerm = [start, internshipEnd ?? end, ...rest];
      const decided = kurzfristigkeit(mode).run(shortTerm);
      return (decided?.holds && !decided.uncertain) ||
        minijobNachArt(art, shortTerm, takenUp)?.holds
        ? { holds: false, detail: [] }
        : test.run(values.slice(0, at), takenUp);
    },
  };
}

/** A monthly pay above the Minijob limit of every year. */
const HOHES_ENTGELT = '9999.00';

/**
 * A test about the pay of a Werkstudent job or an internship nobody prescribes only where that job is not
 * short-term: up to three months the pay decides nothing (audit 2026-12-25; for someone berufsmäßig by
 * status it does, which the form knows). `mitGrenze`: a test about pay that may lie above the Minijob
 * limit after all also counts where the job is short-term only up to that limit — berufsmäßig from
 * earlier jobs of the year (GfR B 2.3.3.3; audit 2026-12-26). Arguments: those of the test, the end of
 * an internship (instead of the fixed term, where given), then those of the short-term tests.
 */
function ohneKurzfristige(test: HintTest, mitGrenze?: 'mitGrenze'): HintTest {
  const at = test.args.length;
  return {
    args: [...test.args, 'date', ...KURZFRISTIG_ARGS],
    optional: KURZFRISTIG_OPTIONAL,
    describe: (labels) =>
      `${test.describe(labels.slice(0, at))}, und die Beschäftigung (Ende laut „${labels[at] ?? ''}“ oder „${labels[at + 2] ?? ''}“) nicht kurzfristig ist${mitGrenze ? ' oder es über der Geringfügigkeitsgrenze nicht wäre' : ''}`,
    run: (values, takenUp) => {
      const [internshipEnd = null, start = null, end = null, ...rest] = values.slice(at);
      const job = [start, internshipEnd ?? end, ...rest];
      const surely = (facts: readonly FieldValue[]) => {
        const shortTerm = kurzfristigkeit('werkstudent').run(facts);
        return shortTerm?.holds === true && !shortTerm.uncertain;
      };
      return surely(job) &&
        (!mitGrenze ||
          surely(job.map((value, i) => (i === KURZFRISTIG_ENTGELT ? HOHES_ENTGELT : value))))
        ? { holds: false, detail: [] }
        : test.run(values.slice(0, at), takenUp);
    },
  };
}

/**
 * A Minijob that is not short-term, so that an exemption from the RV or a flat-rate wage tax can matter
 * (§ 6 Abs. 1b SGB VI, § 40a Abs. 2, 2a EStG; audit 2026-12-25). An open time limit does not rule it
 * out, a job without any pay does. Arguments: the kind of the job, the end of an internship and the
 * fixed term, read for a job that is no Aushilfe — a Werkstudent job or an internship nobody
 * prescribes, short-term up to three months —, then those of the short-term tests.
 */
const minijobStattKurzfristig: HintTest = {
  args: ['choice', 'date', 'date', ...KURZFRISTIG_ARGS],
  optional: KURZFRISTIG_OPTIONAL,
  describe: ([, internship = '', until = '', ...labels]) =>
    `${geringfuegigNebenKurzfristigen.describe(labels)}, aber nicht kurzfristig (Ende laut „${labels[1] ?? ''}“, „${internship}“ oder „${until}“; gleichzeitige Aushilfen zählen nur bei einer Aushilfe mit)`,
  run: ([art = null, internship = null, until = null, ...values], takenUp) => {
    const [start = null, , ...rest] = values;
    const shortTerm =
      art === 'kurzfristig'
        ? kurzfristigkeit('gegeben').run(values)
        : kurzfristigkeit('werkstudent').run([start, internship ?? until, ...rest]);
    const facts = shortTermFacts(values);
    const unpaid = facts !== undefined && facts !== 'noYear' && facts.own === 0;
    return unpaid || (shortTerm?.holds && !shortTerm.uncertain)
      ? { holds: false, detail: [] }
      : minijobNachArt(art, values, takenUp);
  },
};

/**
 * A Minijob next to another one, so that an exemption from the RV has to be the same in both (§ 6 Abs. 1b
 * SGB VI; audit 2026-12-25). A job chosen as Minijob is read by its pay alone: it stays one with a short
 * fixed term. Arguments as `minijobStattKurzfristig`.
 */
const minijobNebenAnderemMinijob: HintTest = {
  args: minijobStattKurzfristig.args,
  optional: KURZFRISTIG_OPTIONAL,
  describe: (labels) =>
    `${minijobStattKurzfristig.describe(labels)} – oder als Minijob vorgesehen – und laut „${labels[3 + KURZFRISTIG_JOB_ART] ?? ''}“ ein anderer Minijob besteht`,
  run: (values, takenUp) => {
    const [art, , , ...job] = values;
    if (!andererMinijob(job[KURZFRISTIG_JOB_ART])) return { holds: false, detail: [] };
    return art === 'minijob'
      ? geringfuegigEntlohntLaut(job, takenUp)
      : minijobStattKurzfristig.run(values, takenUp);
  },
};

const kurzfristigAlsMinijobMitAnderem = (mode: 'nebenBefreitem' | 'ohneAnderen') =>
  mitAnderemMinijob(
    geringfuegigNebenKurzfristigen,
    KURZFRISTIG_ARGS,
    mode,
    KURZFRISTIG_JOB_ART,
    KURZFRISTIG_LATER + 3,
  );

/**
 * The highest yearly pay among several main jobs: only one above the JAEG on its own is free in the
 * KV; where only their sum exceeds it, the obligation goes on until the end of the calendar year
 * (§ 6 Abs. 4 SGB V; see `jaegBeiMehreren`).
 */
const highestYearly = (rows: OtherJobs['rows']) =>
  Math.max(0, ...rows.map((row) => row.cents ?? 0)) * 12;

/**
 * A second or further Minijob next to a main job whose pay is above the Jahresarbeitsentgeltgrenze
 * (Geringfügigkeits-Richtlinien 2026, examples 25 and 26): the main job is free in the KV, so the
 * Minijob is not added to it there. `bisGrenze`: the Minijobs together also stay within the limit —
 * then no PV from this job, the employer pays the KV flat rate with a report of its own to the
 * Minijob-Zentrale (101 · 6000). Arguments as `geringfuegigEntlohnt` without the parental leave
 * (`MINIJOB_ARGS`), then "privately insured on 31.12.2002" and, optionally, the same on 31.12.2026
 * (§ 6 Abs. 8 SGB V).
 */
function weitererMinijobNebenJaegFrei(bisGrenze: boolean): HintTest {
  return {
    args: WEITERER_MINIJOB_ARGS,
    optional: 1,
    describe: ([fixed = '', expected = '', , , on = '', art = '', , , , , , y2002 = '', y2026]) =>
      `„${fixed}“ bzw. „${expected}“ höchstens bei der Geringfügigkeitsgrenze des Jahres von „${on}“ liegt und laut „${art}“ ein früherer Minijob neben einer Hauptbeschäftigung über der Jahresarbeitsentgeltgrenze (${whichJaeg(y2002, y2026)}) besteht${bisGrenze ? ' und die Minijobs zusammen die Geringfügigkeitsgrenze einhalten' : ''}`,
    run: (
      [
        fixed,
        expected,
        oneOff,
        entitled,
        on,
        arts,
        pays,
        starts,
        kind,
        beitrag,
        zuschuss,
        y2002,
        y2026,
      ],
      takenUp,
    ) => {
      const own = geringfuegigkeit(true).run(
        [fixed, expected, oneOff, entitled, on, kind, beitrag, zuschuss].map(
          (value) => value ?? null,
        ),
      );
      if (!own || !own.holds) return own;
      const year = yearOf(on);
      const start = typeof on === 'string' ? on : '';
      const jobs = otherJobs(arts ?? null, pays ?? null, starts ?? null);
      const mains = jobs.rows.filter((row) => HAUPTBESCHAEFTIGUNG.has(row.art));
      const minijobs = jobs.rows.filter((row) => row.art === 'minijob');
      const earlier = beganEarlier(minijobs, start, takenUp);
      if (mains.length === 0 || !earlier || year === undefined) {
        return { holds: false, detail: [] };
      }
      const { value: jaeg, label, special } = jaegFor(year, y2002, y2026);
      const main = highestYearly(mains);
      // A main job between the limit of § 6 Abs. 8 SGB V and the general one may be free as well.
      const bestand = special ? undefined : jaegBestand2026(year, y2002, y2026);
      const inBand = bestand !== undefined && jaeg !== undefined && main > bestand && main <= jaeg;
      const unknown = jaeg === undefined || mains.some((row) => row.cents === undefined) || inBand;
      if (!unknown && main <= (jaeg ?? 0)) return { holds: false, detail: [] };
      if (jaeg === undefined) {
        return {
          holds: true,
          uncertain: true,
          detail: [
            `Hauptbeschäftigung ${euro(main)} im Jahr. Für ${year} sind die Rechengrößen in der App nicht hinterlegt – bitte selbst prüfen, ob sie über der Jahresarbeitsentgeltgrenze liegt und dieser weitere Minijob die Geringfügigkeitsgrenze einhält.`,
          ],
        };
      }
      const limit = cents(RECHENGROESSEN[year]?.geringfuegigkeitsgrenzeMonat ?? '0') ?? 0;
      const together =
        ownMonthlyInYearlyView(fixed, expected, kind, beitrag, zuschuss, on, oneOff, entitled) +
        minijobs.reduce((sum, row) => sum + (row.cents ?? 0), 0);
      const within = together <= limit;
      if (bisGrenze && !within) return { holds: false, detail: [] };
      return {
        holds: true,
        ...(unknown ? { uncertain: true } : {}),
        detail: [
          ...(inBand && bestand !== undefined
            ? [
                `Hauptbeschäftigung ${euro(main)} im Jahr: über der Grenze nach § 6 Abs. 8 SGB V, nicht über der allgemeinen Jahresarbeitsentgeltgrenze von ${euro(jaeg)}.`,
                BESTAND_2026_NOTE(bestand),
                'Ist die Hauptbeschäftigung krankenversicherungsfrei, wird dieser weitere Minijob in der KV nicht mit ihr zusammengerechnet (Geringfügigkeits-Richtlinien, Beispiele 25 und 26).',
              ]
            : [
                `Hauptbeschäftigung ${euro(main)} im Jahr: über der ${dative(label)}, krankenversicherungsfrei – dieser weitere Minijob wird in der KV nicht mit ihr zusammengerechnet (Geringfügigkeits-Richtlinien, Beispiele 25 und 26).`,
              ]),
          within
            ? `Minijobs zusammen ${euro(together)} im Monat: innerhalb der Grenze – zusätzlich Meldung an die Minijob-Zentrale mit Personengruppe 101 und Beitragsgruppen 6000 (Pauschalbeitrag zur KV).`
            : `Minijobs zusammen ${euro(together)} im Monat: über der Grenze.`,
        ],
      };
    },
  };
}

/**
 * A second or further Minijob that lifts a main job below the JAEG above it (Geringfügigkeits-
 * Richtlinien 2026 B 2.2.2.8, examples 27; TK example): it is added to the main job and is at first
 * subject to KV; the KV obligation ends with the calendar year only if the JAEG is also exceeded in
 * the next one. Arguments as `weitererMinijobNebenJaegFreierHauptbeschaeftigung`.
 */
const weitererMinijobUeberJaeg: HintTest = {
  args: WEITERER_MINIJOB_ARGS,
  optional: 1,
  describe: ([fixed = '', expected = '', , , on = '', art = '', , , , , , y2002 = '', y2026]) =>
    `„${fixed}“ bzw. „${expected}“ höchstens bei der Geringfügigkeitsgrenze des Jahres von „${on}“ liegt, laut „${art}“ ein früherer Minijob neben einer Hauptbeschäftigung unter der Jahresarbeitsentgeltgrenze (${whichJaeg(y2002, y2026)}) besteht und erst dieser weitere Minijob die Grenze überschreitet`,
  run: (
    [
      fixed,
      expected,
      oneOff,
      entitled,
      on,
      arts,
      pays,
      starts,
      kind,
      beitrag,
      zuschuss,
      y2002,
      y2026,
    ],
    takenUp,
  ) => {
    const own = geringfuegigkeit(true).run(
      [fixed, expected, oneOff, entitled, on, kind, beitrag, zuschuss].map(
        (value) => value ?? null,
      ),
    );
    if (!own || !own.holds) return own;
    const year = yearOf(on);
    const start = typeof on === 'string' ? on : '';
    const jobs = otherJobs(arts ?? null, pays ?? null, starts ?? null);
    const mains = jobs.rows.filter((row) => HAUPTBESCHAEFTIGUNG.has(row.art));
    const minijobs = [...jobs.rows.filter((row) => row.art === 'minijob')].sort((a, b) =>
      (a.seit ?? '').localeCompare(b.seit ?? ''),
    );
    const earlier = beganEarlier(minijobs, start, takenUp);
    if (mains.length === 0 || !earlier || year === undefined) return { holds: false, detail: [] };
    const { value: jaeg, label, special } = jaegFor(year, y2002, y2026);
    if (jaeg === undefined) return { holds: false, uncertain: true, detail: [] };
    const main = mains.reduce((sum, row) => sum + (row.cents ?? 0), 0) * 12;
    if (main > jaeg) return { holds: false, detail: [] };
    const later = minijobs.slice(1).reduce((sum, row) => sum + (row.cents ?? 0), 0) * 12;
    // With the one-off payments, as in the JAEG test that would follow (audit 2026-12-24).
    const monthly = payOf(fixed, expected, kind, beitrag, zuschuss, on).cents ?? 0;
    const mine = yearlyPay(monthly, oneOff ?? null, entitled ?? null).yearly;
    const total = main + later + mine;
    if (total <= jaeg) return { holds: false, detail: [] };
    // Above the limit of § 6 Abs. 8 SGB V the main job may already be free (see jaegBestand2026).
    const bestand = special ? undefined : jaegBestand2026(year, y2002, y2026);
    return {
      holds: true,
      ...(mains.some((row) => row.cents === undefined) || (bestand !== undefined && main > bestand)
        ? { uncertain: true }
        : {}),
      detail: [
        `Hauptbeschäftigung ${euro(main)} und weitere Minijobs zusammen ${euro(total)} im Jahr: erst mit diesem Minijob über der ${dative(label)} von ${euro(jaeg)} – zunächst krankenversicherungspflichtig; die Pflicht endet mit Ablauf des Kalenderjahres, wenn die Grenze auch im nächsten Jahr überschritten wird (Geringfügigkeits-Richtlinien B 2.2.2.8).`,
        ...(bestand !== undefined && main > bestand ? [BESTAND_2026_NOTE(bestand)] : []),
      ],
    };
  },
};

/**
 * A second or further Minijob next to a main job not above the JAEG, whether or not it lifts the main
 * job above it (audit 2026-11-16): for a privately insured person the KV proposal must not change at
 * that point (§ 7 Abs. 1 Satz 2 SGB V asks only whether the main job is subject to KV). A main job
 * above the JAEG, or between the limit of § 6 Abs. 8 SGB V and the general one, or a year without
 * Rechengrößen, is left to `weitererMinijobNebenJaegFreierHauptbeschaeftigung` (loop 6: the PV rule
 * fired there and said 1 where the KV said 0). Arguments as `weitererMinijobUeberJaeg`.
 */
const weitererMinijobNebenHauptbeschaeftigung: HintTest = {
  args: WEITERER_MINIJOB_ARGS,
  describe: ([fixed = '', expected = '', , , on = '', art = '', , , , , , y2002 = '', y2026]) =>
    `„${fixed}“ bzw. „${expected}“ höchstens bei der Geringfügigkeitsgrenze des Jahres von „${on}“ liegt und laut „${art}“ ein früherer Minijob neben einer Hauptbeschäftigung besteht, die nicht über der Jahresarbeitsentgeltgrenze (${whichJaeg(y2002, y2026)}) liegt`,
  run: (values, takenUp) => {
    const [fixed, expected, oneOff, entitled, on, arts, pays, starts, kind, beitrag, zuschuss] =
      values;
    const [y2002, y2026] = values.slice(11);
    const own = geringfuegigkeit(true).run(
      [fixed, expected, oneOff, entitled, on, kind, beitrag, zuschuss].map(
        (value) => value ?? null,
      ),
    );
    if (!own || !own.holds) return own;
    const start = typeof on === 'string' ? on : '';
    const jobs = otherJobs(arts ?? null, pays ?? null, starts ?? null);
    const minijobs = jobs.rows.filter((row) => row.art === 'minijob');
    const earlier = beganEarlier(minijobs, start, takenUp);
    if (!jobs.haupt || !earlier) return { holds: false, detail: [] };
    const year = yearOf(on);
    if (year === undefined) return { holds: false, detail: [] };
    const { value: jaeg, special } = jaegFor(year, y2002, y2026);
    const mains = jobs.rows.filter((row) => HAUPTBESCHAEFTIGUNG.has(row.art));
    const main = highestYearly(mains);
    const bestand = special ? undefined : jaegBestand2026(year, y2002, y2026);
    if (jaeg === undefined || main > (bestand ?? jaeg)) return { holds: false, detail: [] };
    const lifted = weitererMinijobUeberJaeg.run(values, takenUp);
    return {
      holds: true,
      ...(minijobs.some((row) => row.seit === undefined) ||
      mains.some((row) => row.cents === undefined) ||
      lifted?.uncertain
        ? { uncertain: true }
        : {}),
      detail:
        lifted?.holds === true
          ? lifted.detail
          : [
              'Neben der Hauptbeschäftigung begann ein anderer Minijob früher; dieser wird mit ihr zusammengerechnet, wenn sie krankenversicherungspflichtig ist (§ 7 Abs. 1 Satz 2 SGB V; Geringfügigkeits-Richtlinien B 2.2.2.2).',
            ],
    };
  },
};

/**
 * How many arguments of `massgeblicheJaeg` stand before parental leave, and where the kinds, the pay and
 * the start of the other jobs do.
 */
const JAEG_OWN = 13;
const JAEG_ART = 7;
const JAEG_OTHERS = 2;
const JAEG_SEIT = 8;
/** Where „privately insured on 31.12.2002“, this job's start and the training pay stand among them. */
const JAEG_2002 = 5;
const JAEG_ON = 6;
const JAEG_TRAINING = 14;

/** Kinds of this employment that are no Minijob whatever the pay (§ 7 Abs. 1 Satz 1 Nr. 1–3 SGB V). */
const NIE_MINIJOB = new Set(['ausbildung', 'dualesStudium', 'freiwilligendienst', 'vorruhestand']);
/** Prescribed internships: part of a training, not a Minijob (Rundschreiben Studenten Tz. B). */
const PFLICHTPRAKTIKUM = new Set(['pflichtStudium', 'pflichtVorNach']);
/** Whether this kind of job can be a Minijob, if its pay is small enough. */
const minijobMoeglich = (art: FieldValue | undefined, praktikumArt: FieldValue | undefined) =>
  !NIE_MINIJOB.has(typeof art === 'string' ? art : '') &&
  !(
    art === 'praktikum' &&
    PFLICHTPRAKTIKUM.has(typeof praktikumArt === 'string' ? praktikumArt : '')
  );

/** A Werkstudent job or an internship nobody prescribes: short-term up to three months (Tz. C 1). */
const werkstudentOderPraktikum = (
  art: FieldValue | undefined,
  praktikumArt: FieldValue | undefined,
) => art === 'werkstudent' || (art === 'praktikum' && minijobMoeglich(art, praktikumArt));

/**
 * Whether this job is short-term, by its kind: a Werkstudent job or an internship nobody prescribes with
 * its own end, everything else as an Aushilfe with the end of one, so that no other kind counts as one.
 */
const kurzfristigNachArt = (
  art: FieldValue,
  praktikumArt: FieldValue | undefined,
  end: FieldValue,
  job: readonly FieldValue[],
) => {
  const [start = null, , ...rest] = job;
  return werkstudentOderPraktikum(art, praktikumArt)
    ? kurzfristigkeit('werkstudent').run([start, end, ...rest])
    : kurzfristigkeit('gegeben').run(job);
};

/**
 * The JAEG as the employer of this job reads it (audit 2026-11-16): `massgeblicheJaeg` always adds
 * this job's own pay — right for a main job, wrong where this job is a Minijob in the KV. A Minijob
 * is free there (§ 7 Abs. 1 Satz 1 SGB V) and owes no Beitragszuschuss (§ 257 Abs. 1, 2 SGB V ask for
 * freedom by the JAEG); it counts only where it is added up (Geringfügigkeits-Richtlinien B 2.2.2.2,
 * 2.2.2.8, examples 25–27): a further Minijob next to a main job subject to KV (first KV-pflichtig,
 * freedom and subsidy only from the next year), or — next to a main job free in the KV or without one — when the
 * Minijobs together exceed the limit (then none is a Minijob, each employer pays its share of the
 * subsidy, § 257 Abs. 1 Satz 3). The first Minijob next to a main job subject to KV never counts. A
 * short-term job fixed in advance is left out (free; whether it is one, the Personengruppe decides);
 * one not fixed in advance is none (GfR B 2.3) and is read by its pay. Left out in the same way, where
 * their ends are given: a Werkstudent job and an internship nobody prescribes of up to three months,
 * in an agricultural business 15 weeks (Rundschreiben Studenten und Praktikanten Tz. C 1; audit
 * 2026-12-25). Arguments: those of `massgeblicheJaeg`, then the employer's kind of employment,
 * working-time model, kind of internship, fixed term and framework agreement, and optionally parental
 * leave, the fixed term's end, the end of the internship, the agricultural business and the training
 * pay with its first days.
 */
const jaegDieserBeschaeftigung: HintTest = {
  args: [
    ...massgeblicheJaeg.args.slice(0, JAEG_OWN),
    'choice',
    'choice',
    'choice',
    'boolean',
    'boolean',
    'boolean',
    'date',
    'date',
    'boolean',
    'money',
    'date',
  ],
  optional: 6,
  describe: (labels) => {
    const [art = '', modell = '', praktikum = '', befristet = '', rahmen = '', ...more] =
      labels.slice(JAEG_OWN);
    const [leave, until, end, farm, ...training] = more;
    return `${massgeblicheJaeg.describe([...labels.slice(0, JAEG_OWN), ...(leave === undefined ? [] : [leave, ...training])])}; ist diese Beschäftigung laut „${art}“, „${modell}“ und „${praktikum}“ ein Minijob, zählt sie nur, wo sie zusammengerechnet wird (ein weiterer Minijob neben einer krankenversicherungspflichtigen Hauptbeschäftigung, sonst wenn die Minijobs zusammen die Geringfügigkeitsgrenze übersteigen); eine kurzfristige Aushilfe, die laut „${befristet}“ und „${rahmen}“ im Voraus befristet ist, zählt nicht${until === undefined || end === undefined ? '' : `, ebenso wenig eine Tätigkeit als Werkstudent oder ein nicht vorgeschriebenes Praktikum bis höchstens drei Monate${farm === undefined ? '' : `, bei „${farm}“ 15 Wochen`} (laut „${until}“ und „${end}“)`}`;
  },
  run: (values, takenUp) => {
    const [, , others, oneOff, entitled, y2002, on, , starts, , , , y2026] = values;
    const [art, modell, praktikumArt, befristet, rahmen, leave = null, ...more] =
      values.slice(JAEG_OWN);
    const [until, internshipEnd, farm = null, ...training] = more;
    const base = withTrainingPay([...values.slice(0, JAEG_OWN), leave, ...training]);
    if (art === 'kurzfristig' && !(befristet === false && rahmen !== true)) {
      return { holds: false, detail: [] };
    }
    const end = art === 'werkstudent' ? until : internshipEnd;
    if (
      werkstudentOderPraktikum(art, praktikumArt) &&
      hoechstensDreiMonate.run([on ?? null, end ?? null, null, farm], takenUp)?.holds
    ) {
      return { holds: false, detail: [] };
    }
    const [fixed, expected, , , , , , , , kind, beitrag, zuschuss] = base;
    const pay = payOf(fixed, expected, kind, beitrag, zuschuss, on);
    const mine = pay.cents;
    const year = yearOf(on);
    if (mine === undefined || year === undefined) return undefined;
    const limitValue = RECHENGROESSEN[year]?.geringfuegigkeitsgrenzeMonat;
    const { value: jaeg, label, special } = jaegFor(year, y2002, y2026);
    const minijobKind = minijobMoeglich(art, praktikumArt) && modell !== 'altersteilzeit';
    if (limitValue === undefined || jaeg === undefined || !minijobKind) {
      return massgeblicheJaeg.run(base);
    }
    const limit = cents(limitValue) ?? 0;
    const own = yearlyPay(mine, oneOff ?? null, entitled ?? null);
    if (own.yearly > limit * 12) return massgeblicheJaeg.run(base);

    // This job is a Minijob on its own.
    const kinds = values[JAEG_ART];
    const rest = withoutResting(kinds, andererMinijob(kinds) ? null : others, leave);
    const jobs = otherJobs(rest.arts, others ?? null, starts ?? null);
    const mains = jobs.rows.filter((row) => HAUPTBESCHAEFTIGUNG.has(row.art));
    const minijobs = [...jobs.rows.filter((row) => row.art === 'minijob')].sort((a, b) =>
      (a.seit ?? '').localeCompare(b.seit ?? ''),
    );
    const start = typeof on === 'string' ? on : '';
    const sum = (rows: typeof minijobs) => rows.reduce((total, row) => total + (row.cents ?? 0), 0);
    // This job's regular monthly pay in the yearly view, one-off payments included (GfR B 2.2.1.1).
    const ownMonthly = Math.round(own.yearly / 12);
    const together = ownMonthly + sum(minijobs);
    const unknown =
      jobs.rows.some((row) => row.art === 'ausland') ||
      [...mains, ...minijobs].some((row) => row.cents === undefined) ||
      minijobs.some((row) => row.seit === undefined) ||
      pay.uncertain ||
      rest.uncertain;
    const sure = unknown ? { uncertain: true } : {};
    const minijobsTogether = `Die Minijobs zusammen ${euro(together)} im Monat`;
    const main = sum(mains);
    // Next to a main job free in the KV, or without one: the Minijobs are added to each other.
    const addedToEachOther = (mainFree: boolean) => {
      if (together <= limit) return undefined;
      // A Minijob begun after this one adds up only from its own start (example 26: „Ab 01.09.“):
      // until then this job stays a Minijob, as its proposal says.
      let running =
        ownMonthly + sum(minijobs.filter((row) => row.seit === undefined || row.seit <= start));
      let from: string | undefined;
      if (running <= limit) {
        for (const row of minijobs.filter((r) => r.seit !== undefined && r.seit > start)) {
          running += row.cents ?? 0;
          if (running > limit) {
            from = row.seit;
            break;
          }
        }
      }
      const { yearly, facts } = yearlyPay(
        main + mine + sum(minijobs),
        oneOff ?? null,
        entitled ?? null,
      );
      return {
        holds: yearly > jaeg,
        detail: [
          `Regelmäßiges Jahresarbeitsentgelt: ${facts}; ${label} ${year}: ${euro(jaeg)}.`,
          `${from === undefined ? '' : `Ab ${formatGermanDate(from as IsoDate)} (Beginn eines später aufgenommenen Minijobs): `}${minijobsTogether}: über der Geringfügigkeitsgrenze von ${euro(limit)}, in der Krankenversicherung keine Minijobs${mainFree ? ', die krankenversicherungsfreie Hauptbeschäftigung zählt mit' : ''}; über der Grenze zahlt jeder Arbeitgeber den Beitragszuschuss anteilig (§ 257 Abs. 1 Satz 3 SGB V; Geringfügigkeits-Richtlinien, Beispiel 26).${from === undefined ? '' : ' Bis dahin bleibt diese Beschäftigung ein Minijob.'}`,
          ...pay.notes,
        ],
      };
    };
    if (mains.length === 0)
      return { ...(addedToEachOther(false) ?? { holds: false, detail: [] }), ...sure };
    const earlier = beganEarlier(minijobs, start, takenUp);
    // Next to a main job subject to KV: a further Minijob is added to it (B 2.2.2.8, example 27).
    const addedToMain = () => {
      if (!earlier) return undefined;
      const { yearly, facts } = yearlyPay(
        main + sum(minijobs.slice(1)) + mine,
        oneOff ?? null,
        entitled ?? null,
      );
      return {
        holds: yearly > jaeg,
        detail: [
          `Regelmäßiges Jahresarbeitsentgelt: ${facts}; ${label} ${year}: ${euro(jaeg)}.`,
          `Weiterer Minijob neben einer krankenversicherungspflichtigen Hauptbeschäftigung: mit ihr zusammengerechnet, ohne den zuerst aufgenommenen Minijob; über der Grenze zunächst krankenversicherungspflichtig – die Pflicht endet mit Ablauf des Kalenderjahres, wenn die Grenze auch im nächsten überschritten wird, dann Beitragszuschuss anteilig (Geringfügigkeits-Richtlinien B 2.2.2.8, Beispiel 27; § 257 Abs. 1 Satz 3 SGB V).`,
          ...pay.notes,
        ],
      };
    };
    const bestand = special ? undefined : jaegBestand2026(year, y2002, y2026);
    const mainYearly = highestYearly(mains);
    if (mainYearly > jaeg) {
      return { ...(addedToEachOther(true) ?? { holds: false, detail: [] }), ...sure };
    }
    if (bestand !== undefined && mainYearly > bestand) {
      // Free or subject to KV, as the answer about 31.12.2026 decides: hint if either reading holds.
      const either = [addedToEachOther(true), addedToMain()].find((outcome) => outcome?.holds);
      return either
        ? {
            holds: true,
            uncertain: true,
            detail: [
              ...either.detail,
              `Hauptbeschäftigung ${euro(mainYearly)} im Jahr. ${BESTAND_2026_NOTE(bestand)}`,
            ],
          }
        : { holds: false, ...sure, detail: [] };
    }
    return { ...(addedToMain() ?? { holds: false, detail: [] }), ...sure };
  },
};

/** A share of the pay as the table of the allowances names it: „25 %“; an amount an hour is no share. */
const PERCENT = /^(\d{1,3}(?:[.,]\d+)?) ?(?:%|Prozent|v\. ?H\.)$/i;
/** What an allowance, a benefit or another pay without a usable amount may add: a third of the pay. */
const UNKNOWN_SHARE = 1 / 3;
/** Urlaubsgeld is paid for the holidays only: at most about 30 of the 260 working days of a year. */
const HOLIDAY_SHARE = 30 / 260;

/**
 * The JAEG kept by the stated pay but exceeded with the regular allowances, benefits in kind and other pay the
 * tests leave out: all regular pay counts (§ 6 Abs. 1 Nr. 1 SGB V, § 14 Abs. 1 SGB IV; GKV-Spitzenverband,
 * Grundsätzliche Hinweise 04.12.2026, Nr. 2.2; audit 2026-12-25), paid overtime does not. Allowances in per cent
 * and stated benefits count with their amount, Urlaubsgeld only for the holidays, anything else with up
 * to a third of the pay. The employer's
 * share of the VL and an unstated subsidy to the bAV are read along. Not for a Minijob, whose limit has a
 * hint of its own. Arguments: kind and height of the allowances, kind and amount of the benefits (columns),
 * the other pay (text), the employer's share of the VL, then those of `jaegDieserBeschaeftigung`.
 */
const jaegMitWeiterenBezuegen: HintTest = {
  args: ['choice', 'text', 'choice', 'money', 'text', 'money', ...jaegDieserBeschaeftigung.args],
  ...(jaegDieserBeschaeftigung.optional === undefined
    ? {}
    : { optional: jaegDieserBeschaeftigung.optional }),
  describe: ([art = '', satz = '', , betrag = '', weitere = '', vwl = '', ...job]) =>
    `erst mit „${satz}“ (außer bei „${art}“ Überstunden), „${betrag}“, „${weitere}“ und „${vwl}“ – was davon weder in Prozent noch als Betrag feststeht, mit bis zu einem Drittel des Entgelts – zutrifft, dass ${jaegDieserBeschaeftigung.describe(job)}`,
  run: ([arts, rates, benefitKinds, amounts, more, vwl, ...job], takenUp) => {
    const [fixed, expected, , oneOff, entitled, , on, , , ...bav] = job;
    const gross = ownPay(fixed, expected);
    if (gross === undefined) return undefined;
    const none = { holds: false, detail: [] };
    const allowances = column(arts).flatMap((art, i) => {
      if (art === 'ueberstunden') return [];
      const rate = column(rates)[i];
      const share = typeof rate === 'string' ? PERCENT.exec(rate.trim())?.[1] : undefined;
      const part = share === undefined ? undefined : Number(share.replace(',', '.')) / 100;
      // Per holiday or hour of one, so a share of the pay for the holidays; an amount is not read and
      // counts as another whole pay for these days.
      if (art === 'urlaubsgeld') return [gross * HOLIDAY_SHARE * (part ?? 1)];
      return [part === undefined ? undefined : gross * part];
    });
    const benefits = column(benefitKinds).map((_, i) => cents(column(amounts)[i] ?? null));
    const extras = [
      ...allowances,
      ...benefits,
      ...(typeof more === 'string' && more !== '' ? [undefined] : []),
    ];
    const small = geringfuegigkeit(true).run(
      [fixed, expected, oneOff, entitled, on, ...bav.slice(0, 3)].map((value) => value ?? null),
    );
    if (extras.length === 0 || small?.holds || jaegDieserBeschaeftigung.run(job, takenUp)?.holds) {
      return none;
    }
    const open =
      extras.includes(undefined) ||
      column(arts).some(
        (art, i) => art === 'urlaubsgeld' && !PERCENT.test(String(column(rates)[i] ?? '').trim()),
      );
    const extra = Math.round(
      extras.reduce<number>((sum, amount) => sum + (amount ?? 0), 0) +
        (extras.includes(undefined) ? gross * UNKNOWN_SHARE : 0),
    );
    const withExtras = gross + extra + (cents(vwl ?? null) ?? 0);
    const raised = job.map((value, i) =>
      i <= 1 && value !== null ? (withExtras / 100).toFixed(2) : value,
    );
    const outcome = [raised, [...employerFinanced(jaegDieserBeschaeftigung.args, raised)]]
      .map((values) => jaegDieserBeschaeftigung.run(values, takenUp))
      .find((read) => read?.holds);
    return outcome
      ? {
          holds: true,
          detail: [
            `Angegeben sind ${euro(gross)} im Monat; gerechnet mit bis zu ${euro(extra)} im Monat an Zuschlägen, Sachbezügen und weiteren Bezügen${open ? ' (nicht jeder Betrag steht fest)' : ''}: ${outcome.detail[0] ?? ''}`,
          ],
        }
      : none;
  },
};

/**
 * A one-off payment with entitlement in a calendar month the job does not reach (audit 2026-12-25): the
 * yearly view counts it, which is right only if it is paid all the same (after the end: § 23a Abs. 2 SGB
 * IV). A job that only changes existed before; there the time from the change on is meant, and the fact
 * says so. Arguments: month and entitlement of the payments (columns), start of the job, its ends.
 */
const einmalzahlungAusserhalb: HintTest = {
  args: ['choice', 'boolean', 'date', 'date', 'date', 'date'],
  describe: ([monat = '', anspruch = '', von = '', ...bis]) =>
    `„${monat}“ bei „${anspruch}“ = Ja kein Kalendermonat von „${von}“ bis ${bis.map((label) => `„${label}“`).join(' oder ')} ist`,
  run: ([months, claims, on, ...ends], takenUp) => {
    const start = isoOrUndefined(on);
    const end = ends.flatMap((day) => isoOrUndefined(day) ?? []).sort()[0];
    if (start === undefined) return undefined;
    if (end === undefined || end < start) return { holds: false, detail: [] };
    const first = Number(start.slice(5, 7));
    const last =
      (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(end.slice(5, 7));
    const outside = column(months).filter((month, i) => {
      const at = Number(month);
      return column(claims)[i] === true && at > 0 && (at < first ? at + 12 : at) > last;
    });
    const names = [...new Set(outside)].map((month) => MONTH_NAMES[Number(month) - 1] ?? '');
    return {
      holds: outside.length > 0,
      detail:
        outside.length === 0
          ? []
          : [
              `Zahlung im ${names.join(' und im ')}; ${
                takenUp === undefined
                  ? `Beschäftigung vom ${formatGermanDate(start)} bis zum ${formatGermanDate(end)}`
                  : `die Änderung gilt ab dem ${formatGermanDate(start)}, die Beschäftigung endet am ${formatGermanDate(end)}`
              }.`,
            ],
    };
  },
};

/**
 * The same only where the pay may decide the proposal: a job that is short-term whatever it pays reads no
 * limit (audit 2026-12-26; for someone berufsmäßig by status it does, which the form knows). Arguments:
 * those of the test, the kind of the job and of an internship, then those of the short-term tests.
 */
const einmalzahlungAusserhalbOhneKurzfristige: HintTest = {
  args: [...einmalzahlungAusserhalb.args, 'choice', 'choice', ...KURZFRISTIG_ARGS],
  optional: KURZFRISTIG_OPTIONAL,
  describe: (labels) =>
    `${einmalzahlungAusserhalb.describe(labels.slice(0, einmalzahlungAusserhalb.args.length))}, und die Beschäftigung nicht bei jedem Entgelt kurzfristig ist`,
  run: (values, takenUp) => {
    const at = einmalzahlungAusserhalb.args.length;
    const [, , , until = null, , internshipEnd = null] = values;
    const [art = null, praktikumArt = null, ...job] = values.slice(at);
    const shortTerm = kurzfristigNachArt(
      art,
      praktikumArt,
      internshipEnd ?? until,
      job.map((value, i) => (i === KURZFRISTIG_ENTGELT ? HOHES_ENTGELT : value)),
    );
    return shortTerm?.holds && !shortTerm.uncertain
      ? { holds: false, detail: [] }
      : einmalzahlungAusserhalb.run(values.slice(0, at), takenUp);
  },
};

/**
 * Another job is of this kind: a vocational training or a Freiwilligendienst (Rundschreiben
 * Übergangsbereich Tz. 4.3.6.1), a civil servant's (§ 6 Abs. 3 SGB V).
 */
const andereBeschaeftigung = (kind: string, name: string): HintTest => ({
  args: ['choice'],
  describe: ([art = '']) => `laut „${art}“ eine andere Beschäftigung ${name} ist`,
  run: ([arts]) => ({ holds: column(arts).includes(kind), detail: [] }),
});
const andereBeschaeftigungFreiwilligendienst = andereBeschaeftigung(
  'freiwilligendienst',
  'ein Freiwilligendienst',
);

/**
 * Other jobs that are anything but a single one of this kind already running (for the common cases):
 * several, one of another kind, or one that starts after this one's first day.
 */
const nichtNurEineLaufende = (kind: string, german: string): HintTest => ({
  args: ['choice', 'date', 'date'],
  describe: ([art = '', seit = '', beginn = '']) =>
    `laut „${art}“ und „${seit}“ andere Beschäftigungen bestehen, aber nicht nur ${german}, die am „${beginn}“ schon läuft`,
  run: ([arts, starts, start]) => {
    const kinds = column(arts);
    const [first] = kinds;
    const since = isoOrUndefined(column(starts)[0] ?? null);
    const begin = isoOrUndefined(start ?? null);
    const onlyOne =
      kinds.length === 1 &&
      first === kind &&
      (since === undefined || begin === undefined || since <= begin);
    return { holds: kinds.length > 0 && !onlyOne, detail: [] };
  },
});

/** Such a test that also holds where the pay of the other job is above the Minijob limit of the start year. */
const bisGeringfuegigkeitsgrenze = (test: HintTest): HintTest => ({
  args: [...test.args, 'money'],
  describe: (labels) =>
    `${test.describe(labels)} und höchstens zur Geringfügigkeitsgrenze bezahlt wird („${labels[3] ?? ''}“)`,
  run: (args) => {
    const year = isoOrUndefined(args[2] ?? null)?.slice(0, 4) ?? '';
    const limit = cents(RECHENGROESSEN[year]?.geringfuegigkeitsgrenzeMonat ?? null);
    const above = column(args[3]).some((pay) => {
      const amount = cents(pay);
      return amount !== undefined && limit !== undefined && amount > limit;
    });
    const outcome = test.run(args);
    return above ? { holds: true, detail: [] } : outcome;
  },
});

const SV_SHAPE = /^\d{8}[A-Z]\d{3}$/;
/**
 * The first letter of each part of a name, umlauts and accents resolved ("Özdemir" → O); an
 * apostrophe parts a Vorsatzwort from the name ("d'Angelo" → D, A). None if a part begins with a
 * letter that is no Latin one: another letter stands for it in the number.
 */
const initials = (name: string) => {
  const letters = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .split(/[\s'\u2018\u2019\u02BC`\u00B4-]+/)
    .map((part) => part.charAt(0))
    .filter((letter) => /^\p{L}$/u.test(letter));
  return letters.every((letter) => /^[A-Z]$/.test(letter)) ? letters : [];
};

/** What the birth date in a Versicherungsnummer says against the one given; nothing where they agree. */
function birthDateDiffers(number: string, birth: FieldValue | undefined): string[] {
  if (typeof birth !== 'string' || !isIsoDate(birth)) return [];
  const [day, month, year] = [number.slice(2, 4), number.slice(4, 6), number.slice(6, 8)];
  const born = Number(birth.slice(8, 10));
  const dayFits = day === '00' || [0, 32, 64].some((plus) => Number(day) === born + plus);
  const dateFits = month === '00' || (dayFits && month === birth.slice(5, 7));
  return dateFits && year === birth.slice(2, 4)
    ? []
    : [
        `Geburtsdatum in der Versicherungsnummer: ${day}.${month}.${year}; angegeben: ${formatGermanDate(birth)}.`,
      ];
}

/**
 * The Versicherungsnummer against birth date, Geburtsname and gender (Gemeinsames Rundschreiben
 * Meldeverfahren 17.06.2026 Tz. 3.1.1.2–3.1.1.4). The number is given once and kept, so only a
 * hint. Allowed without a hint: day 00 or month 00 (no birth date in the passport; next to month 00
 * the day is that of the allocation, 01 to 95, so only the year is compared), the day raised by 32 or
 * 64 (serial numbers used up), the initial of a later part of the name (a Vorsatzwort such as
 * „von“ or „d'“ comes first), a name with a first letter that is not a Latin one.
 */
const versicherungsnummerWeichtAb: HintTest = {
  args: ['svNumber', 'date', 'text', 'text', 'choice'],
  describe: ([number = '', birth = '', birthName = '', name = '', gender = '']) =>
    `„${number}“ nicht zu „${birth}“, „${birthName}“ (sonst „${name}“) oder „${gender}“ passt`,
  run: ([number, birth, birthName, name, gender]) => {
    if (typeof number !== 'string' || !SV_SHAPE.test(number)) return undefined;
    const detail = birthDateDiffers(number, birth);
    const nameAtBirth = typeof birthName === 'string' ? birthName : name;
    if (typeof nameAtBirth === 'string') {
      const letters = initials(nameAtBirth);
      const letter = number.charAt(8);
      if (letters.length > 0 && !letters.includes(letter)) {
        detail.push(
          `Buchstabe in der Versicherungsnummer: ${letter}; Anfangsbuchstabe des Geburtsnamens: ${letters[0] ?? ''}.`,
        );
      }
    }
    if (typeof gender === 'string') {
      const serial = Number(number.slice(9, 11));
      const male = gender === 'maennlich';
      if (male !== serial < 50) {
        detail.push(
          `Seriennummer ${number.slice(9, 11)}: ${serial < 50 ? '00 bis 49 (Männer)' : '50 bis 99 (Frauen, divers, unbestimmt)'}.`,
        );
      }
    }
    return { holds: detail.length > 0, detail };
  },
};

/**
 * The Versicherungsnummer against the birth date alone: at a mere change nobody is asked for the
 * Geburtsname or the gender, so a married name would look like a wrong number (January 2027).
 */
const versicherungsnummerWeichtVomGeburtsdatumAb: HintTest = {
  args: ['svNumber', 'date'],
  describe: ([number = '', birth = '']) => `das Geburtsdatum in „${number}“ nicht „${birth}“ ist`,
  run: ([number, birth]) => {
    if (typeof number !== 'string' || !SV_SHAPE.test(number)) return undefined;
    const detail = birthDateDiffers(number, birth);
    return { holds: detail.length > 0, detail };
  },
};

/** Urlaubsgeld both as a rate per holiday and as a one-off payment: perhaps entered twice (January 2027). */
const urlaubsgeldZweimal: HintTest = {
  args: ['choice', 'choice'],
  describe: ([rate = '', oneOff = '']) =>
    `Urlaubsgeld sowohl bei „${rate}“ als auch bei „${oneOff}“ steht`,
  run: ([rates, oneOffs]) => ({
    holds: [rates, oneOffs].every((kinds) => column(kinds).includes('urlaubsgeld')),
    detail: [],
  }),
};

// Territories whose banks have IBANs of another country (SWIFT IBAN Registry): a BIC of Jersey or
// Réunion fits a GB or FR IBAN.
const IBAN_GEBIETE: Readonly<Record<string, readonly string[]>> = {
  FI: ['AX'],
  FR: ['BL', 'GF', 'GP', 'MF', 'MQ', 'NC', 'PF', 'PM', 'RE', 'TF', 'WF', 'YT'],
  GB: ['GG', 'IM', 'JE'],
};

/** The country of a BIC (its 5th and 6th character, ISO 9362) against that of the IBAN. */
const bicPasstNichtZurIban: HintTest = {
  args: ['iban', 'text'],
  describe: ([iban = '', bic = '']) => `das Land von „${bic}“ nicht zu „${iban}“ passt`,
  run: ([iban, bic]) => {
    if (typeof iban !== 'string' || typeof bic !== 'string' || bic.length < 6) return undefined;
    const [ibanLand, bicLand] = [iban.slice(0, 2), bic.slice(4, 6)];
    const fits = bicLand === ibanLand || (IBAN_GEBIETE[ibanLand] ?? []).includes(bicLand);
    return {
      holds: !fits,
      detail: fits ? [] : [`Land im BIC: ${bicLand}; Land der IBAN: ${ibanLand}.`],
    };
  },
};

/** An account in a state outside the SEPA area: no SEPA-Lastschrift can be collected from it. */
const ibanAusserhalbSepa: HintTest = {
  args: ['iban'],
  describe: ([iban = '']) => `„${iban}“ aus einem Staat außerhalb des SEPA-Raums ist`,
  run: ([iban]) => {
    if (typeof iban !== 'string') return undefined;
    const land = iban.slice(0, 2);
    const holds = !SEPA_LAENDER.has(land);
    return { holds, detail: holds ? [`Ländercode der IBAN: ${land}.`] : [] };
  },
};

// The formats hold only N, A, spaces and hyphens, none of them special in a pattern.
const PLZ_PATTERNS = new Map(
  Object.entries(PLZ_FORMATE).map(([sign, [, format]]) => [
    sign,
    new RegExp(`^${format.replace(/N/g, '\\d').replace(/A/g, '[A-Z]')}$`),
  ]),
);
const example = (format: string) =>
  [...format]
    .map((c, i) => (c === 'N' ? String((i + 1) % 10) : c === 'A' ? 'ABCDEFGH'.charAt(i) : c))
    .join('');

/** A postcode abroad against the format of its state (DEÜV Anlage 18, DBAN026). */
const plzAuslandFormat: HintTest = {
  args: ['choice', 'text'],
  describe: ([state = '', plz = '']) =>
    `„${plz}“ nicht dem Format der Postleitzahlen von „${state}“ entspricht`,
  run: ([state, plz]) => {
    if (typeof state !== 'string' || typeof plz !== 'string') return undefined;
    const sign = listCodesOf('deuevStaaten2025', state).laenderkennzeichen ?? '';
    const pattern = PLZ_PATTERNS.get(sign);
    const format = PLZ_FORMATE[sign]?.[1];
    if (!pattern || format === undefined) return undefined;
    const fits = pattern.test(plz.toUpperCase());
    return {
      holds: !fits,
      detail: fits
        ? []
        : [
            `Format in ${state}: ${format} (N = Ziffer, A = Buchstabe), zum Beispiel ${example(format)}.`,
          ],
    };
  },
};

// Two dates in different calendar years: the Rechengrößen of the two years differ.
const anderesKalenderjahr: HintTest = {
  args: ['date', 'date'],
  describe: ([erster = '', zweiter = '']) =>
    `„${erster}“ und „${zweiter}“ in verschiedenen Kalenderjahren liegen`,
  run: ([erster, zweiter]) =>
    typeof erster === 'string' && typeof zweiter === 'string'
      ? { holds: erster.slice(0, 4) !== zweiter.slice(0, 4), detail: [], uncertain: false }
      : undefined,
};

// Gross list price up to which a car without CO2 counts with a quarter, by day of acquisition
// (§ 6 Abs. 1 Nr. 4 Satz 2 Nr. 3, § 52 Abs. 12 Satz 4 bis 6 EStG). For employees the first
// hand-over decides whether the quarter applies, not the purchase (BMF 05.11.2021 Rz. 22), so a car
// bought before 2019 has the lowest limit; the form's rules sort out a hand-over before 2019.
const viertelAnsatz: HintTest = {
  args: ['money', 'money', 'date'],
  describe: ([preis = '', ausstattung = '', anschaffung = '']) =>
    `„${preis}“ mit „${ausstattung}“ die Preisgrenze am „${anschaffung}“ nicht übersteigt`,
  run: ([preis, ausstattung, anschaffung]) => {
    const listenpreis = numberOrUndefined(preis);
    const extra = numberOrUndefined(ausstattung);
    if (listenpreis === undefined || extra === undefined || typeof anschaffung !== 'string') {
      return undefined;
    }
    if (anschaffung > '2030-12-31') return { holds: false, detail: [], uncertain: true };
    const grenze = anschaffung > '2025-06-30' ? 100000 : anschaffung > '2023-12-31' ? 70000 : 60000;
    return {
      holds: listenpreis + extra <= grenze,
      detail: [`Preisgrenze bei dieser Anschaffung: ${grenze.toLocaleString('de-DE')} €.`],
      uncertain: false,
    };
  },
};

// A plug-in hybrid counts with a half: CO2 at most 50 g/km or the electric range of its year
// (BMF 05.11.2021 Rz. 22: for employees the first hand-over decides).
const pluginHalberAnsatz: HintTest = {
  args: ['number', 'number', 'date'],
  describe: ([co2 = '', reichweite = '', tag = '']) =>
    `„${co2}“ oder „${reichweite}“ die Bedingung des Jahres von „${tag}“ erfüllt`,
  run: ([co2, reichweite, tag]) => {
    const gramm = numberOrUndefined(co2);
    const km = numberOrUndefined(reichweite);
    if (gramm === undefined || km === undefined || typeof tag !== 'string') return undefined;
    if (tag < '2019-01-01' || tag > '2030-12-31') {
      return { holds: false, detail: [], uncertain: true };
    }
    const mindestens = tag >= '2025-01-01' ? 80 : tag >= '2022-01-01' ? 60 : 40;
    return {
      holds: gramm <= 50 || km >= mindestens,
      detail: [`Bedingung: höchstens 50 g CO2 je km oder mindestens ${mindestens} km Reichweite.`],
      uncertain: false,
    };
  },
};

const spaeterAls: HintTest = {
  args: ['date', 'date'],
  describe: ([later = '', earlier = '']) => `„${later}“ nach „${earlier}“ liegt`,
  run: ([later, earlier]) =>
    typeof later === 'string' &&
    typeof earlier === 'string' &&
    isIsoDate(later) &&
    isIsoDate(earlier)
      ? {
          holds: later > earlier,
          detail:
            later > earlier
              ? [`${formatGermanDate(later)} liegt nach dem ${formatGermanDate(earlier)}.`]
              : [],
        }
      : undefined,
};

/**
 * A day after the end of a month: the studies count as ended with the month in which the person is told
 * the overall result officially in writing (RS Studenten und Praktikanten Tz. A 1.2.2 a, audit 2026-12-25).
 */
const nachDemMonat: HintTest = {
  args: ['date', 'month'],
  describe: ([day = '', month = '']) => `„${day}“ nach dem Monat aus „${month}“ liegt`,
  run: ([day, month]) => {
    if (typeof day !== 'string' || !isIsoDate(day)) return undefined;
    if (typeof month !== 'string' || !isIsoDate(`${month}-01`)) return undefined;
    const holds = day.slice(0, 7) > month;
    return {
      holds,
      detail: holds ? [`${formatGermanDate(day)} liegt nach dem Monat ${germanMonth(month)}.`] : [],
    };
  },
};

/**
 * On or after the middle of a period: in a Blockmodell of the Altersteilzeit the Freistellungsphase
 * usually begins there (audit 2026-12-25). Counted in whole months from the first day.
 */
const abMitteDesZeitraums: HintTest = {
  args: ['date', 'date', 'date'],
  describe: ([on = '', from = '', until = '']) =>
    `„${on}“ in der zweiten Hälfte der Zeit von „${from}“ bis „${until}“ liegt`,
  run: ([on, from, until]) => {
    const [day, start, end] = [on, from, until].map(isoOrUndefined);
    if (day === undefined || start === undefined || end === undefined || end < start) {
      return undefined;
    }
    let months = 0;
    while (endOfMonths(start, months + 1) <= end) months += 1;
    const middle =
      months < 2 ? start : addDays(endOfMonths(start, Math.floor(months / 2)), months % 2 ? 16 : 1);
    const holds = day >= middle && day <= end;
    return {
      holds,
      detail: holds ? [`Die Hälfte ist am ${formatGermanDate(middle)} erreicht.`] : [],
    };
  },
};

// The BBG of the Pflegeversicherung (§ 55 Abs. 2 SGB XI) equals the one of the Krankenversicherung
// (§ 223 SGB V). Should a year set them apart, the lower one counts and both are named.
const ueberBeitragsbemessungsgrenze = overLimit(
  (year) => {
    const kv = rechengroesse(year, 'bbgKvMonat');
    const pv = rechengroesse(year, 'bbgPvMonat');
    const rv = rechengroesse(year, 'bbgRvMonat');
    if (kv === undefined || pv === undefined || rv === undefined) return undefined;
    const rest = `Renten- und Arbeitslosenversicherung: ${euro(rv)}`;
    return kv === pv
      ? {
          monthly: kv,
          label: `Beitragsbemessungsgrenze Kranken- und Pflegeversicherung (${rest})`,
        }
      : pv < kv
        ? {
            monthly: pv,
            label: `Beitragsbemessungsgrenze Pflegeversicherung (Krankenversicherung: ${euro(kv)}; ${rest})`,
          }
        : {
            monthly: kv,
            label: `Beitragsbemessungsgrenze Krankenversicherung (Pflegeversicherung: ${euro(pv)}; ${rest})`,
          };
  },
  ([own = '', others = '', on = '', art, leave]) =>
    `„${own}“ und „${others}“${art === undefined ? '' : ` (ohne Bezüge als Beamtin oder Beamter und kurzfristige Beschäftigungen laut „${art}“)`}${leaveText(leave)} zusammen die Beitragsbemessungsgrenze der Kranken- oder Pflegeversicherung des Jahres von „${on}“ übersteigen`,
);

/**
 * The same only where contributions are due from this job: not for a short-term job — an Aushilfe, a
 * Werkstudent job or an internship nobody prescribes —, for a Minijob or without any pay, and without the
 * Minijob taken up first next to a main job (§ 8 Abs. 2 SGB IV; audits of December 2026). Arguments:
 * those of the test, the kind of this job and of an internship, the end of the internship and of the
 * fixed term, then those of the short-term tests with the end of the Aushilfe, so that no other kind of
 * job counts as one.
 */
const ueberBeitragsbemessungsgrenzeOhneKurzfristige: HintTest = {
  args: [
    ...ueberBeitragsbemessungsgrenze.args,
    'choice',
    'choice',
    'date',
    'date',
    ...KURZFRISTIG_ARGS,
  ],
  optional: KURZFRISTIG_OPTIONAL,
  describe: (labels) =>
    `${ueberBeitragsbemessungsgrenze.describe(labels.slice(0, ueberBeitragsbemessungsgrenze.args.length))} – ohne den zuerst aufgenommenen Minijob neben einer Hauptbeschäftigung – und diese Beschäftigung weder kurzfristig noch ein Minijob ist`,
  run: (values, takenUp) => {
    const at = ueberBeitragsbemessungsgrenze.args.length;
    const [art = null, praktikumArt, internshipEnd = null, until = null, ...job] = values.slice(at);
    const shortTerm = kurzfristigNachArt(art, praktikumArt, internshipEnd ?? until, job);
    if (shortTerm?.holds && !shortTerm.uncertain) return { holds: false, detail: [] };
    const base = values.slice(0, at);
    if (cents(base[0] ?? null) === 0) return { holds: false, detail: [] };
    const minijob = minijobMoeglich(art, praktikumArt) && minijobNachArt(art, job, takenUp);
    if (minijob && minijob.holds && !minijob.uncertain) return { holds: false, detail: [] };
    // Together above the limit there is always a main job, this one or another.
    const [, others, , arts] = base;
    const { rows } = otherJobs(arts ?? null, others ?? null, job[KURZFRISTIG_JOB_ART + 2] ?? null);
    const first = rows
      .filter((row) => row.art === 'minijob')
      .sort((a, b) => (a.seit ?? '').localeCompare(b.seit ?? ''))[0];
    const counted = column(others).filter((_pay, i) => rows[i] !== first);
    const kinds = column(arts).filter((_art, i) => rows[i] !== first);
    return ueberBeitragsbemessungsgrenze.run([
      base[0] ?? null,
      counted as FieldValue,
      base[2] ?? null,
      kinds as FieldValue,
      base[4] ?? null,
    ]);
  },
};

/** Up to the end of the month of the Regelaltersgrenze (audit of December 2026). */
const bisRegelaltersgrenze = (birth: FieldValue, on: FieldValue) =>
  HINT_TESTS.regelaltersgrenzeBisMonatsende?.run([birth, on])?.holds === true;
const nachRegelaltersgrenze = (birth: FieldValue, on: FieldValue) =>
  HINT_TESTS.regelaltersgrenzeNachMonatsende?.run([birth, on])?.holds === true;
const bisRagText = (birth: string, on: string) =>
  `laut „${birth}“ am „${on}“ der Monat, in dem die Regelaltersgrenze erreicht wird, noch nicht abgelaufen ist`;

// Not without pay: DEÜV Anlage 2 (121) "Dies gilt nicht für Auszubildende ohne Arbeitsentgelt".
// The bAV counts since 2026-12-23 (audit): the Personalfragebogen up to 1.2.0 hands over the pay
// only (`withBav` adds the rest), 1.3.0 hands over the bAV itself, 1.4.0 also from when each row
// of the training pay is valid.
const hoechstensGeringverdienergrenze: HintTest = {
  args: ['money', 'date', ...UMWANDLUNG_ARGS, 'date'],
  optional: 2 + UMWANDLUNG_ARGS.length,
  describe: ([pay = '', on = '', kind, , , validFrom]) =>
    validFrom === undefined
      ? `„${pay}“ (bei einer Tabelle die erste Zeile${kind === undefined ? '' : `; nach Abzug einer Entgeltumwandlung laut „${kind}“`}) über 0 € und höchstens 325 € im Monat beträgt`
      : `${amountOnText(pay, validFrom, on)}, nach Abzug einer Entgeltumwandlung laut „${kind ?? ''}“, über 0 € und höchstens 325 € im Monat beträgt`,
  run: ([pay, on, kind, beitrag, zuschuss, validFrom]) => {
    const gross = amountOn(pay, validFrom, on);
    if (gross === undefined) return undefined;
    const off = umwandlung(kind, beitrag, zuschuss, on);
    const amount = Math.max(0, gross - off.cents);
    const max = cents(GERINGVERDIENERGRENZE) ?? 0;
    return {
      holds: gross > 0 && amount <= max,
      ...(off.uncertain || (gross > 0 && amount === 0) ? { uncertain: true } : {}),
      detail: [
        `${euro(amount)} im Monat; Geringverdienergrenze: ${euro(max)}.`,
        ...(gross > 0 && amount === 0 ? [ALL_CONVERTED_NOTE] : []),
        ...off.notes,
      ],
    };
  },
};

/**
 * The pay of a training or a prescribed internship up to 325 € or none at all: there other pay changes the
 * proposal (audit 2026-12-26). Arguments: the fixed, the expected and the training pay, of which one is
 * asked, then those of `hoechstensGeringverdienergrenze` behind its pay.
 */
const ausbildungsentgeltBisGeringverdienergrenze: HintTest = {
  args: ['money', 'money', 'money', 'date', ...UMWANDLUNG_ARGS, 'date'],
  describe: ([fixed = '', expected = '', table = '', on = '', kind = '', , , validFrom = '']) =>
    `„${fixed}“, „${expected}“ oder ${amountOnText(table, validFrom, on)}, nach Abzug einer Entgeltumwandlung laut „${kind}“, höchstens 325 € im Monat beträgt, auch 0 €`,
  run: ([fixed = null, expected = null, table = null, on = null, ...rest]) => {
    const pay = fixed ?? expected ?? table;
    const low = hoechstensGeringverdienergrenze.run([pay, on, ...rest]);
    return low && { ...low, holds: low.holds || amountOn(pay, rest[3], on) === 0 };
  },
};

// Training or a prescribed internship without pay (DEÜV Anlage 2: 102/105; Rundschreiben
// Studenten und Praktikanten, Teil C: 0-1-1-0). No form hands over the bAV: pay converted
// completely keeps the proposal and asks for a check (`withBav`, see ALL_CONVERTED_NOTE).
const keinArbeitsentgelt: HintTest = {
  args: ['money', 'money', 'date', ...UMWANDLUNG_ARGS],
  optional: 1 + UMWANDLUNG_ARGS.length,
  describe: ([fixed = '', expected = '']) =>
    `„${fixed}“ bzw. „${expected}“ (bei einer Tabelle die erste Zeile) 0 € beträgt`,
  run: ([fixed, expected, on, kind, beitrag, zuschuss]) => {
    const gross = firstAmount(fixed) ?? firstAmount(expected);
    if (gross === undefined) return undefined;
    const amount = Math.max(0, gross - umwandlung(kind, beitrag, zuschuss, on).cents);
    return { holds: amount === 0, detail: amount === 0 ? ['Kein Arbeitsentgelt.'] : [] };
  },
};

export const HINT_TESTS: Readonly<Record<string, HintTest>> = {
  viertelAnsatz,
  pluginHalberAnsatz,
  anderesKalenderjahr,
  andereBeschaeftigungAusland: andereBeschaeftigung('ausland', 'im Ausland'),
  andereBeschaeftigungAusbildung: andereBeschaeftigung('ausbildung', 'eine Ausbildung'),
  andereBeschaeftigungBeamtenverhaeltnis: andereBeschaeftigung(
    'beamter',
    'ein Beamten-, Richter- oder Soldatenverhältnis',
  ),
  andereBeschaeftigungFreiwilligendienst,
  keineAndereBeschaeftigungFreiwilligendienst: negated(andereBeschaeftigungFreiwilligendienst),
  andereAlsEineHauptbeschaeftigung: nichtNurEineLaufende(
    'svpflichtig',
    'eine einzige sozialversicherungspflichtige',
  ),
  andereAlsEinMinijob: bisGeringfuegigkeitsgrenze(
    nichtNurEineLaufende('minijob', 'eine einzige als Minijob'),
  ),
  versicherungsnummerWeichtAb,
  versicherungsnummerWeichtVomGeburtsdatumAb,
  urlaubsgeldZweimal,
  bicPasstNichtZurIban,
  ibanAusserhalbSepa,
  plzAuslandFormat,
  werkstudentenprivileg,
  werkstudentenprivilegMitZeiten,
  werkstudentenprivilegNachArbeitszeit,
  werkstudentenprivilegNachArbeitszeitMoeglich,
  werkstudentenprivilegOhneGeringfuegige: weitergehendeBeschaeftigung(
    werkstudentenprivileg,
    'werkstudent',
  ),
  werkstudentenprivilegNachArbeitszeitOhneGeringfuegige: weitergehendeBeschaeftigung(
    werkstudentenprivilegNachArbeitszeit,
    'gegeben',
  ),
  mehrAls26WochenUeber20Stunden,
  wenigerAls15Wochenstunden,
  mindestens15Wochenstunden: negated(wenigerAls15Wochenstunden),
  wenigerAls35Wochenstunden: wochenstunden(
    'weniger als 35 Wochenstunden',
    (own) => own < VOLLZEIT_STUNDEN,
  ),
  mindestens40Wochenstunden: wochenstunden('mindestens 40 Wochenstunden', (own) => own >= 40),
  mehrArbeitstageAlsKalendertage,
  mehrAls24StundenJeArbeitstag,
  teilUeberGesamtbetrag,
  unterMindestlohn,
  rechtsanspruchUeberGeringfuegigkeitsgrenze: rechtsanspruchUeber('minijob'),
  rechtsanspruchUeberUebergangsbereich: rechtsanspruchUeber('uebergangsbereich'),
  rechtsanspruchUeberGeringfuegigkeitsgrenzeOhneKurzfristige: ohneKurzfristige(
    rechtsanspruchUeber('minijob'),
    'mitGrenze',
  ),
  rechtsanspruchUeberUebergangsbereichOhneKurzfristige: ohneKurzfristige(
    rechtsanspruchUeber('uebergangsbereich'),
  ),
  monatserster,
  geringfuegigEntlohnt,
  nurZusammenKeinMinijob,
  nichtGeringfuegigEntlohnt: negated(geringfuegigEntlohnt),
  geringfuegigEntlohntNurNebenMinijobs,
  geringfuegigEntlohntNebenBefreitemMinijob: minijobMitAnderem('nebenBefreitem'),
  geringfuegigEntlohntOhneAnderenMinijob: minijobMitAnderem('ohneAnderen'),
  // Free of the RV from the start: the request not received in a later month (inSpaeteremMonat), or
  // the month of the Regelaltersgrenze over (regelaltersgrenzeNachMonatsende).
  geringfuegigEntlohntBefreiungRechtzeitig: minijobMitDatum(
    (received, on) => inSpaeteremMonat.run([received, on])?.holds !== true,
    (received, on) => `„${received}“ nicht in einem späteren Kalendermonat als „${on}“ liegt`,
  ),
  // The other way round (audit of December 2026): only a Minijob has such an exemption.
  geringfuegigEntlohntBefreiungVerspaetet: mitBefreiungVerspaetet(
    geringfuegigEntlohnt,
    MINIJOB_LEAVE_ARGS,
  ),
  geringfuegigNebenKurzfristigenBefreiungVerspaetet: {
    ...mitBefreiungVerspaetet(geringfuegigNebenKurzfristigen, KURZFRISTIG_ARGS),
    args: KURZFRISTIG_DATUM_ARGS,
  },
  geringfuegigEntlohntNachRegelaltersgrenze: minijobMitDatum(
    nachRegelaltersgrenze,
    (birth, on) =>
      `laut „${birth}“ am „${on}“ der Monat, in dem die Regelaltersgrenze erreicht wurde, abgelaufen ist`,
  ),
  geringfuegigEntlohntBisRegelaltersgrenze: minijobMitDatum(bisRegelaltersgrenze, bisRagText),
  geringfuegigNebenKurzfristigenBisRegelaltersgrenze: {
    ...mitDatum(geringfuegigNebenKurzfristigen, KURZFRISTIG_ARGS, bisRegelaltersgrenze, bisRagText),
    args: KURZFRISTIG_DATUM_ARGS,
  },
  verzichtNachBeginn,
  // Free up to the receipt of the waiver by a full old-age pension: only after the month of the
  // Regelaltersgrenze (audit of December 2026).
  verzichtNachBeginnUndRegelaltersgrenze: {
    args: ['date', 'date', 'date'],
    describe: ([received = '', on = '', birth = '']) =>
      `${verzichtNachBeginn.describe([received, on])} und laut „${birth}“ am „${on}“ der Monat, in dem die Regelaltersgrenze erreicht wurde, abgelaufen ist`,
    run: ([received = null, on = null, birth = null]) =>
      nachRegelaltersgrenze(birth, on)
        ? verzichtNachBeginn.run([received, on])
        : { holds: false, detail: [] },
  },
  geringfuegigEntlohntVerzichtNachBeginn: mitVerzichtNachBeginn(
    geringfuegigEntlohnt,
    MINIJOB_LEAVE_ARGS,
  ),
  geringfuegigNebenKurzfristigenVerzichtNachBeginn: {
    ...mitVerzichtNachBeginn(geringfuegigNebenKurzfristigen, KURZFRISTIG_ARGS),
    args: KURZFRISTIG_DATUM_ARGS,
  },
  geringfuegigNebenKurzfristigen,
  minijobStattKurzfristig,
  minijobNebenAnderemMinijob,
  kurzfristigGegebenOderGeringfuegig: kurzfristigOderGeringfuegig('gegeben'),
  kurzfristigGegebenBisGeringfuegigkeitsgrenzeOderGeringfuegig:
    kurzfristigOderGeringfuegig('bisGrenze'),
  geringfuegigNebenKurzfristigenUndBefreitemMinijob:
    kurzfristigAlsMinijobMitAnderem('nebenBefreitem'),
  geringfuegigNebenKurzfristigenOhneAnderenMinijob: kurzfristigAlsMinijobMitAnderem('ohneAnderen'),
  weitererMinijobNebenJaegFreierHauptbeschaeftigung: weitererMinijobNebenJaegFrei(false),
  weitererMinijobUeberJaeg,
  weitererMinijobNebenHauptbeschaeftigung,
  weitererMinijobNebenJaegFreierHauptbeschaeftigungBisGrenze: weitererMinijobNebenJaegFrei(true),
  kurzfristigBefristetBisDreiMonate: kurzfristigkeit('werkstudent'),
  kurzfristigBefristetBisDreiMonateBisGeringfuegigkeitsgrenze:
    kurzfristigkeit('werkstudentBisGrenze'),
  kurzfristigGegeben: kurzfristigkeit('gegeben'),
  kurzfristigGegebenBisGeringfuegigkeitsgrenze: kurzfristigkeit('bisGrenze'),
  kurzfristigBisAufBefristung,
  kurzfristigNachArbeitstagen,
  kurzfristigJeNachArbeitstagen,
  nichtKurzfristigGegeben: negated(kurzfristigkeit('gegeben')),
  nichtKurzfristigGegebenBisGeringfuegigkeitsgrenze: negated(kurzfristigkeit('bisGrenze')),
  unstaendigStattKurzfristig: unstaendigStattKurzfristig('gegeben'),
  unstaendigStattKurzfristigUeberGeringfuegigkeitsgrenze: unstaendigStattKurzfristig('bisGrenze'),
  minijobNebenHauptbeschaeftigung,
  minijobNebenRuhenderHauptbeschaeftigung,
  hoechstensGeringfuegigkeitsgrenze: geringfuegigkeit(true),
  hoechstensGeringfuegigkeitsgrenzeOhneKurzfristige: ohneKurzfristige(
    geringfuegigkeit(true),
    'mitGrenze',
  ),
  ueberGeringfuegigkeitsgrenze: geringfuegigkeit(false),
  imUebergangsbereich: uebergangsbereich,
  imUebergangsbereichMitAnderenBeschaeftigungen: uebergangsbereichMitAnderen,
  nichtImUebergangsbereich: negated(uebergangsbereich),
  ueberMassgeblicheJahresarbeitsentgeltgrenze: massgeblicheJaeg,
  nichtUeberMassgeblicheJahresarbeitsentgeltgrenze: negated(massgeblicheJaeg),
  einzelnUeberMassgeblicherJahresarbeitsentgeltgrenze: jaegBeiMehreren('einzeln'),
  andereBeschaeftigungUeberMassgeblicherJahresarbeitsentgeltgrenze: jaegBeiMehreren('andere'),
  nurZusammenUeberMassgeblicherJahresarbeitsentgeltgrenze: jaegBeiMehreren('nurZusammen'),
  ruhendeBeschaeftigungUeberJahresarbeitsentgeltgrenze: ruhendeBeschaeftigungUeberJaeg,
  ueberJahresarbeitsentgeltgrenzeDieserBeschaeftigung: jaegDieserBeschaeftigung,
  ueberJahresarbeitsentgeltgrenzeMitWeiterenBezuegen: jaegMitWeiterenBezuegen,
  einmalzahlungAusserhalb,
  einmalzahlungAusserhalbOhneKurzfristige,
  // A list entry (e.g. a health insurer after a merger) that is not valid on the reference day.
  listeneintragNichtGueltig: {
    args: ['text', 'date'],
    describe: ([entry = '', on = '']) =>
      `der Eintrag „${entry}“ am „${on}“ nicht mehr oder noch nicht gilt`,
    run: ([entry, on]) => {
      if (typeof entry !== 'string' || typeof on !== 'string' || !isIsoDate(on)) return undefined;
      const validity = validityByName(entry);
      return {
        holds: validity !== undefined && !validOn(validity, on),
        detail: validity ? [`${entry}: ${validityNote(validity)}.`] : [],
      };
    },
  },
  ab55Jahren: {
    args: ['date', 'date'],
    describe: ([birth = '', on = '']) => `laut „${birth}“ am „${on}“ mindestens 55 Jahre alt`,
    // A birth date after the day asked for leaves the age unknown instead of throwing (audit
    // 2026-11-14: a typo there crashed the proposals, the PDF and the Kanzlei merge).
    run: ([birth, on]) =>
      typeof birth === 'string' &&
      typeof on === 'string' &&
      isIsoDate(birth) &&
      isIsoDate(on) &&
      birth <= on
        ? {
            holds: ageOn(birth, on) >= 55,
            detail: [`Alter am Stichtag: ${ageOn(birth, on)} Jahre.`],
          }
        : undefined,
  },
  // Nobody draws an old-age pension of the statutory pension insurance before 60 (§§ 236a, 237, 237a, 238
  // SGB VI, the lowest limits; December 2026). A pension from before the birth is one more mistyped date.
  unter60Jahren: {
    args: ['date', 'date'],
    describe: ([birth = '', on = '']) => `laut „${birth}“ am „${on}“ noch keine 60 Jahre alt`,
    run: ([birth, on]) => {
      const [born, day] = [isoOrUndefined(birth), isoOrUndefined(on)];
      if (born === undefined || day === undefined) return undefined;
      if (day < born) {
        return {
          holds: true,
          detail: [`${formatGermanDate(day)} liegt vor der Geburt am ${formatGermanDate(born)}.`],
        };
      }
      const age = ageOn(born, day);
      return { holds: age < 60, detail: [`Alter am ${formatGermanDate(day)}: ${age} Jahre.`] };
    },
  },
  // No Krankengeld without six weeks of continued pay (§ 44 Abs. 2 S. 1 Nr. 3 SGB V). The EFZG pays
  // only after four weeks (§ 3 Abs. 3), so a job limited in advance to less than ten weeks has none
  // (Besprechungsergebnis 12.06.2008, TOP 3) — unless a main employment pays it (GfR 2026,
  // Beispiel 40); one resting in parental leave does not. A job that only changes has had its four
  // weeks since the first entry (audit of December 2026).
  kuerzerAlsZehnWochen: {
    args: ['date', 'date', 'choice', 'boolean'],
    describe: ([from = '', until = '', art = '', leave = '']) =>
      `von „${from}“ bis „${until}“ weniger als zehn Wochen liegen und laut „${art}“ keine Hauptbeschäftigung besteht (außer bei „${leave}“)`,
    run: ([start, until, arts, leave], takenUp) => {
      const from = takenUp ?? start;
      if (typeof from !== 'string' || typeof until !== 'string') return undefined;
      if (!isIsoDate(from) || !isIsoDate(until)) return undefined;
      const days = dayNumber(until) - dayNumber(from) + 1;
      const haupt = !inLeave(leave) && otherJobs(arts ?? null, null, null).haupt;
      return { holds: days < 70 && !haupt, detail: [`Dauer: ${days} Tage.`] };
    },
  },
  hoechstensGeringverdienergrenze,
  ausbildungsentgeltBisGeringverdienergrenze,
  keinArbeitsentgelt,
  // The same for a table of the pay per training year: the row valid on the start day counts.
  keineAusbildungsverguetung: {
    args: ['money', 'date', 'date', ...UMWANDLUNG_ARGS],
    optional: UMWANDLUNG_ARGS.length,
    describe: ([pay = '', validFrom = '', on = '']) =>
      `${amountOnText(pay, validFrom, on)} 0 € beträgt`,
    run: ([pay, validFrom, on, kind, beitrag, zuschuss]) => {
      const gross = amountOn(pay, validFrom, on);
      if (gross === undefined) return undefined;
      const amount = Math.max(0, gross - umwandlung(kind, beitrag, zuschuss, on).cents);
      return { holds: amount === 0, detail: amount === 0 ? ['Kein Arbeitsentgelt.'] : [] };
    },
  },
  arbeitsentgeltVorhanden: negated(keinArbeitsentgelt),
  hoechstensDreiMonate,
  nichtHoechstensVierWochen,
  // A job called insured whose pay makes it a Minijob is not unständig (audit 2026-12-25).
  kuerzerAlsEineWocheOhneMinijob: {
    args: ['date', ...MINIJOB_LEAVE_ARGS],
    optional: 1,
    describe: ([until = '', ...labels]) =>
      `bis „${until}“ weniger als eine Woche liegt und nicht zutrifft, dass ${geringfuegigEntlohnt.describe(labels)}`,
    run: ([until, ...values], takenUp) => {
      const from = takenUp ?? isoOrUndefined(values[4]);
      const last = isoOrUndefined(until);
      if (from === undefined || last === undefined) return undefined;
      const minijob = geringfuegigEntlohnt.run(values, takenUp)?.holds === true;
      return { holds: underAWeek(from, last) && !minijob, detail: [] };
    },
  },
  kuerzerAlsEineWoche,
  kuerzerAlsEineWocheOhneHauptberuf: ohneHauptberuf(kuerzerAlsEineWoche),
  ohneLaufendenHauptberuf: ohneHauptberuf({
    args: [],
    describe: () => '',
    run: () => ({ holds: true, detail: [] }),
  }),
  ueberGeringfuegigkeitsgrenzeOhneHauptberuf: ohneHauptberuf(geringfuegigkeit(false)),
  kurzfristigBefristetBisDreiMonateOhneHauptberuf: ohneHauptberuf(kurzfristigkeit('werkstudent')),
  inSpaeteremMonat,
  // A voucher written in a later month than the transaction (Eigenbeleg; the RV wording of
  // inSpaeteremMonat said nothing about a voucher, known since 2026-11-04): names the two months.
  belegSpaeterErstellt: {
    args: ['date', 'date'],
    describe: ([later = '', earlier = '']) =>
      `„${later}“ in einem späteren Kalendermonat als „${earlier}“ liegt`,
    run: ([later, earlier]) => {
      if (typeof later !== 'string' || typeof earlier !== 'string') return undefined;
      if (!isIsoDate(later) || !isIsoDate(earlier)) return undefined;
      const holds = later.slice(0, 7) > earlier.slice(0, 7);
      return {
        holds,
        detail: holds
          ? [
              `Vorgang im ${germanMonth(earlier.slice(0, 7))}, Eigenbeleg erstellt im ${germanMonth(later.slice(0, 7))}.`,
            ]
          : [],
      };
    },
  },
  spaeterAls,
  nichtSpaeterAls: negated(spaeterAls),
  nachDemMonat,
  abMitteDesZeitraums,
  ueberBeitragsbemessungsgrenze,
  ueberBeitragsbemessungsgrenzeOhneKurzfristige,
  regelaltersgrenzeErreicht: ragTest(
    (reached, on) => reached <= on,
    (birth, on) => `laut „${birth}“ die Regelaltersgrenze am „${on}“ erreicht ist`,
  ),
  regelaltersgrenzeNichtErreicht: ragTest(
    (reached, on) => reached > on,
    (birth, on) => `laut „${birth}“ die Regelaltersgrenze am „${on}“ noch nicht erreicht ist`,
  ),
  // The full pension frees from the RV and the age from the AV only after the month in which the
  // Regelaltersgrenze is reached (§ 5 Abs. 4 S. 1 Nr. 1 SGB VI, § 28 Abs. 1 Nr. 1 SGB III).
  regelaltersgrenzeBisMonatsende: ragTest(
    (reached, on) => on.slice(0, 7) <= reached.slice(0, 7),
    (birth, on) =>
      `laut „${birth}“ am „${on}“ der Monat, in dem die Regelaltersgrenze erreicht wird, noch nicht abgelaufen ist`,
  ),
  regelaltersgrenzeImMonat: ragTest(
    (reached, on) => on.slice(0, 7) === reached.slice(0, 7),
    (birth, on) =>
      `laut „${birth}“ die Regelaltersgrenze in dem Monat erreicht wird, in dem „${on}“ liegt`,
  ),
  regelaltersgrenzeNachMonatsende: ragTest(
    (reached, on) => on.slice(0, 7) > reached.slice(0, 7),
    (birth, on) =>
      `laut „${birth}“ am „${on}“ der Monat, in dem die Regelaltersgrenze erreicht wurde, abgelaufen ist`,
  ),
  regelaltersgrenzeInnerhalbEinesJahres: ragTest(
    (reached, on) => reached > on && reached <= oneYearLater(on),
    (birth, on) =>
      `laut „${birth}“ die Regelaltersgrenze innerhalb eines Jahres nach „${on}“ erreicht wird`,
  ),
};

/** Why a hint's test does not fit the definition, or undefined. */
export function hintTestProblem(
  test: NonNullable<CheckHint['test']>,
  fieldOf: (id: FieldId) => FieldDefinition | undefined,
): string | undefined {
  const spec = HINT_TESTS[test.fn];
  if (!spec) return `unknown test "${test.fn}"`;
  const fewest = spec.args.length - (spec.optional ?? 0);
  if (test.args.length < fewest || test.args.length > spec.args.length) {
    return fewest === spec.args.length
      ? `"${test.fn}" takes ${spec.args.length} fields`
      : `"${test.fn}" takes ${fewest} to ${spec.args.length} fields`;
  }
  for (const [i, id] of test.args.entries()) {
    const field = fieldOf(id);
    if (!field) return `unknown field "${id}"`;
    if (field.type !== spec.args[i]) return `"${id}" must be a ${spec.args[i] ?? '?'} field`;
  }
  return undefined;
}

/** The role of every field; a table column belongs to the role of its table. */
export function ownersOf(definition: FormDefinition): ReadonlyMap<FieldId, RoleId> {
  const owners = new Map<FieldId, RoleId>();
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    owners.set(field.id, field.role);
    for (const column of field.columns ?? []) owners.set(column.id, field.role);
  }
  return owners;
}

/** Roles whose answers a hint, exclusion or derivation rule reads (`owners`: `ownersOf`). */
export function rolesOf(
  hint: Pick<CheckHint, 'when' | 'test'>,
  owners: ReadonlyMap<FieldId, RoleId>,
): Set<RoleId> {
  const roles = new Set<RoleId>();
  const add = (id: FieldId) => {
    const role = owners.get(id);
    if (role !== undefined) roles.add(role);
  };
  if (hint.when) forEachLeaf(hint.when, '$', (leaf) => add(leaf.field));
  hint.test?.args.forEach(add);
  return roles;
}

const currentPart = (questionnaire: Questionnaire, role: RoleId) =>
  questionnaire.parts[role]?.at(-1);

export interface Values {
  valueOf: (id: FieldId) => FieldValue;
  /**
   * `shortTerm`: for a short-term test, which counts helper jobs of the year itself (B 2.3.2). For
   * „in parental leave“ without a „Ja“ the kind of a job at rest, if there is one (`inLeave`).
   */
  argumentOf: (id: FieldId, shortTerm?: boolean) => FieldValue;
  /** The other jobs that do not run on the first day of this one: their last or first days. */
  notAtStart: () => { ended: IsoDate[]; later: IsoDate[] };
  /** The first entry with this employer, where an existing job only changes on its start day. */
  takenUp: () => IsoDate | undefined;
  /**
   * The working days between two days after the agreed working time, `fixed` where its weekdays are; undefined
   * where it does not tell, or the form names no such fields.
   */
  agreedDays: (from: IsoDate, until: IsoDate) => { days: number; fixed: boolean } | undefined;
}

/** Which of the other jobs that do not run on the first day of this one the tests still get. */
export interface JobsKept {
  ended: boolean;
  later: boolean;
}

/**
 * This job's first day and the columns kind, start and end of the other jobs, as the form's
 * short-term rules name them (like the end in `shorterThanAYear`): no other test gets the end. The
 * first entry, new or changed employment, parental leave and a job at rest only from the
 * Personalfragebogen 1.4.0 on.
 */
function jobColumns(definition: FormDefinition) {
  const args = (definition.derivations ?? [])
    .flatMap((derivation) => derivation.rules ?? [])
    .find(({ test }) => test !== undefined && readsShortTerm(HINT_TESTS[test.fn]?.args))
    ?.test?.args;
  const [start, art, seit, bis] = [0, KURZFRISTIG_JOB_ART, 16, 17].map((at) => args?.[at]);
  const [ersteintritt, anlass, leave] = args?.slice(KURZFRISTIG_LATER) ?? [];
  const ruht = args?.[KURZFRISTIG_LATER + 7];
  return start === undefined || art === undefined || seit === undefined || bis === undefined
    ? undefined
    : { start, art, seit, bis, ersteintritt, anlass, leave, ruht };
}

/** The fields of the agreed working time, as the form hands them to `kurzfristigNachArbeitstagen`. */
const workingTimeOf = (definition: FormDefinition) =>
  (definition.derivations ?? [])
    .flatMap((derivation) => derivation.rules ?? [])
    .find(({ test }) => test?.fn === 'kurzfristigNachArbeitstagen')
    ?.test?.args.slice(0, -KURZFRISTIG_ARGS.length);

/**
 * Values of the current parts (drafts included); hidden fields count as unanswered. Only jobs held at
 * the same time are added up (§ 8 Abs. 2 SGB IV; audit 2026-12-24), so `kept` leaves out other jobs
 * that end before this one starts or start after its first day. When none of them is left because all
 * have ended, the answer that opens their table („weitere Beschäftigungen“) counts as „Nein“ too, so
 * no rule or hint speaks of other jobs (audit of December 2026).
 */
export function valuesOf(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  kept: JobsKept = { ended: true, later: true },
): Values {
  const owners = ownersOf(definition);
  const visible = new Map<RoleId, ReadonlyMap<FieldId, boolean>>();
  const answerOf = (id: FieldId): FieldValue => {
    const role = owners.get(id);
    const part = role === undefined ? undefined : currentPart(questionnaire, role);
    if (role === undefined || !part) return null;
    let map = visible.get(role);
    if (!map) {
      map = visibility(definition, role, part.data);
      visible.set(role, map);
    }
    return map.get(id) === true ? (part.data[id] ?? null) : null;
  };
  // A table column in a test stands for the list of its values in the table's rows.
  const tables = new Map<FieldId, FieldDefinition>();
  for (const section of definition.sections) {
    for (const field of section.fields) {
      for (const column of field.columns ?? []) tables.set(column.id, field);
    }
  }
  const cell = (row: FieldValue, id: FieldId): FieldValue =>
    row !== null && typeof row === 'object' && !Array.isArray(row) ? (row[id] ?? null) : null;
  const jobs = jobColumns(definition);
  const jobTable = jobs && tables.get(jobs.seit);
  const first = jobs && isoOrUndefined(answerOf(jobs.start));
  const endedOn = (row: FieldValue) => {
    const until = jobs && isoOrUndefined(cell(row, jobs.bis));
    return until !== undefined && first !== undefined && until < first ? until : undefined;
  };
  const laterFrom = (row: FieldValue) => {
    const from = jobs && isoOrUndefined(cell(row, jobs.seit));
    return from !== undefined && first !== undefined && from > first && endedOn(row) === undefined
      ? from
      : undefined;
  };
  const counts = (row: FieldValue) =>
    (kept.ended || endedOn(row) === undefined) && (kept.later || laterFrom(row) === undefined);
  const gate = jobTable?.showIf && 'field' in jobTable.showIf ? jobTable.showIf.field : undefined;
  const allEnded = () => {
    const rows = column(jobTable && answerOf(jobTable.id));
    return rows.length > 0 && rows.every((row) => endedOn(row) !== undefined);
  };
  const noneLeft = gate !== undefined && !kept.ended && allEnded();
  const valueOf = (id: FieldId): FieldValue => (noneLeft && id === gate ? false : answerOf(id));
  const argumentOf = (id: FieldId, shortTerm = false): FieldValue => {
    const table = tables.get(id);
    if (!table) {
      const value = valueOf(id);
      const rest = id === jobs?.leave && value !== true ? valueOf(jobs.ruht ?? '') : null;
      return RUHT.has(rest) ? rest : value;
    }
    const rows = valueOf(table.id);
    if (!Array.isArray(rows)) return null;
    return rows
      .filter(
        (row) =>
          table !== jobTable ||
          counts(row) ||
          (shortTerm && jobs !== undefined && cell(row, jobs.art) === 'kurzfristig'),
      )
      .map((row) => cell(row, id));
  };
  const notAtStart = () => {
    const rows = column(jobTable && valueOf(jobTable.id));
    return {
      ended: rows.flatMap((row) => endedOn(row) ?? []),
      later: rows.flatMap((row) => laterFrom(row) ?? []),
    };
  };
  const takenUp = () => {
    if (jobs?.anlass === undefined || valueOf(jobs.anlass) !== 'aenderung') return undefined;
    const entry = isoOrUndefined(valueOf(jobs.ersteintritt ?? ''));
    return entry !== undefined && first !== undefined && entry < first ? entry : undefined;
  };
  const workingTime = workingTimeOf(definition);
  const agreedDays = (from: IsoDate, until: IsoDate) => {
    const answers = workingTime?.map((id) => argumentOf(id));
    const days = answers && arbeitstageLautArbeitszeit(from, until, answers);
    return days === undefined ? undefined : { days, fixed: column(answers?.[0]).length > 0 };
  };
  return { valueOf, argumentOf, notAtStart, takenUp, agreedDays };
}

/** A hint still names a job that starts later: the JAEG hints say from when it counts. */
export const IN_HINTS: JobsKept = { ended: false, later: true };

/** The arguments of a named test, a table column as the list of its cells. */
const testArguments = (test: NonNullable<CheckHint['test']>, values: Values) => {
  const shortTerm = readsShortTerm(HINT_TESTS[test.fn]?.args);
  const args = test.args.map((id) => values.argumentOf(id, shortTerm));
  if (!shortTerm || args[KURZFRISTIG_TAGE] !== null) return args;
  const [from, until] = args.slice(0, 2).map(isoOrUndefined);
  // Fixed weekdays within the three months (15 weeks) settle the working days of a job that is not asked for
  // them (audit 2026-12-25); of a longer one they are an estimate only (`kurzfristigNachArbeitstagen`).
  if (
    from === undefined ||
    until === undefined ||
    until > letzterTagDerZeitgrenze(from, args[KURZFRISTIG_LANDWIRTSCHAFT] === true)
  ) {
    return args;
  }
  const agreed = values.agreedDays(from, until);
  return agreed?.fixed === true
    ? args.map((value, i) => (i === KURZFRISTIG_TAGE ? String(agreed.days) : value))
    : args;
};

/**
 * Whether a condition and named test hold, with the test's facts. `read`: the test's arguments read
 * another way (`OTHER_READINGS`).
 */
export function ruleHolds(
  rule: Pick<CheckHint, 'when' | 'test'>,
  values: Values,
  read: Reading = (_types, args) => args,
): { holds: boolean; detail: string[]; uncertain: boolean } {
  if (rule.when && !evaluateCondition(rule.when, values.valueOf)) {
    return { holds: false, detail: [], uncertain: false };
  }
  if (!rule.test) return { holds: true, detail: [], uncertain: false };
  const test = HINT_TESTS[rule.test.fn];
  const args = testArguments(rule.test, values);
  const outcome = test?.run(read(test.args, args), values.takenUp());
  return {
    holds: outcome?.holds === true,
    detail: outcome?.detail ?? [],
    uncertain: outcome?.uncertain === true,
  };
}

function holding(
  hints: readonly CheckHint[],
  values: Values,
  ready: (hint: CheckHint) => boolean,
): HintResult[] {
  const results: HintResult[] = [];
  for (const hint of hints) {
    if (!ready(hint)) continue;
    if (hint.when && !evaluateCondition(hint.when, values.valueOf)) continue;
    let detail: string[] = [];
    const test = hint.test && HINT_TESTS[hint.test.fn];
    if (hint.test) {
      const args = testArguments(hint.test, values);
      const outcome = test?.run(args, values.takenUp());
      // Not by the order of the rows: with the other Minijob of the same day as the first one as well.
      const otherFirst = test && !outcome?.holds ? andererMinijobZuerst(test.args, args) : args;
      const either = otherFirst === args ? outcome : test?.run(otherFirst, values.takenUp());
      if (!either?.holds) continue;
      detail = either === outcome ? either.detail : [...either.detail, SAME_DAY_OTHERS_NOTE];
    }
    results.push({
      id: hint.id,
      message: hint.message,
      ...(hint.source === undefined ? {} : { source: hint.source }),
      detail,
    });
  }
  return results;
}

/**
 * Special cases (`exclusions`) that hold for the questionnaire as it stands — evaluated as soon as
 * the answers exist, whichever role gave them. While one holds, signing and passing on are refused.
 */
export function activeExclusions(
  questionnaire: Questionnaire,
  definition: FormDefinition,
): HintResult[] {
  const values = valuesOf(questionnaire, definition, { ended: false, later: false });
  return holding(definition.exclusions ?? [], values, () => true);
}

/**
 * Without the hint on the minimum wage where one on the claim the hours give says the same with its
 * consequence for a limit (`CLAIM_TESTS`; audit 2026-12-26). That one reads table columns, so whoever is
 * still filling in sees the other instead (`fillingHints`).
 */
function withoutRepeatedPay(
  definition: FormDefinition,
  results: readonly HintResult[],
): HintResult[] {
  const testOf = new Map((definition.checkHints ?? []).map((hint) => [hint.id, hint.test?.fn]));
  const claimed = results.some(({ id }) => CLAIM_TESTS.has(testOf.get(id) ?? ''));
  return results.filter(({ id }) => !claimed || testOf.get(id) !== 'unterMindestlohn');
}

/**
 * The hints that hold for the questionnaire as it stands: each role's current part (the latest
 * version, a draft included), hidden fields counting as unanswered.
 */
export function checkHints(questionnaire: Questionnaire, definition: FormDefinition): HintResult[] {
  const values = valuesOf(questionnaire, definition, IN_HINTS);
  const { valueOf } = values;
  const owners = ownersOf(definition);
  const results = withoutRepeatedPay(
    definition,
    holding(definition.checkHints ?? [], values, (hint) =>
      [...rolesOf(hint, owners)].every((role) => currentPart(questionnaire, role)),
    ),
  );
  return [
    ...results,
    ...[
      ...written('fromRoleMore', fromRoleHints(questionnaire, definition, valueOf)),
      ...written('prefilledLaterMore', prefilledLaterHints(questionnaire, definition)),
      ...written('paperMore', paperHints(questionnaire, definition, results)),
      ...payrollTableHints(definition, valueOf),
    ].map(({ id, message, detail }) => ({ id, message, detail })),
  ];
}

/**
 * The fields a hint reads: its test's arguments, then its condition's fields, each once. The
 * order counts: „ändern“ at a filling hint leads to the first of them that is asked.
 */
export function hintFields(hint: Pick<CheckHint, 'when' | 'test'>): FieldId[] {
  const ids: FieldId[] = [...(hint.test?.args ?? [])];
  if (hint.when) forEachLeaf(hint.when, '$', (leaf) => ids.push(leaf.field));
  return [...new Set(ids)];
}

/**
 * The hints marked `showWhileFilling` that hold for the role filling in, on its current part (a
 * draft included) — for the warning after an answer and the top of the summary. Never blocks.
 */
export function fillingHints(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  role: RoleId,
): (HintResult & { fields: FieldId[] })[] {
  const owners = ownersOf(definition);
  const own = (definition.checkHints ?? []).filter(
    (hint) => hint.showWhileFilling === true && [...rolesOf(hint, owners)].every((r) => r === role),
  );
  const fields = new Map(own.map((hint) => [hint.id, hintFields(hint)]));
  const values = valuesOf(questionnaire, definition, IN_HINTS);
  const defined = holding(own, values, () => Boolean(currentPart(questionnaire, role))).map(
    (result) => ({ ...result, fields: fields.get(result.id) ?? [] }),
  );
  // What another role decided or proposed earlier and the role still holds: the role sees it
  // before it signs, not only the Kanzlei (audit 2026-11-14).
  const earlier = written(
    'fromRoleMore',
    fromRoleHints(questionnaire, definition, values.valueOf).filter(
      (hint) => hint.role === role && hint.earlier,
    ),
  );
  return [
    ...defined,
    ...earlier,
    ...calendarHints(definition, role, values.valueOf),
    ...payrollTableHints(definition, values.valueOf, role),
  ];
}

/** What looks wrong in the payroll tables, of one role or of all. */
function payrollTableHints(
  definition: FormDefinition,
  valueOf: (id: FieldId) => FieldValue,
  role?: RoleId,
): PayrollHint[] {
  return definition.sections
    .flatMap((section) => section.fields)
    .filter((field) => field.type === 'payrollTable' && (role ?? field.role) === field.role)
    .flatMap((field) => payrollHints(field, valueOf(field.id), payrollMonth(field, valueOf)));
}

/**
 * Days marked in a calendar that shows another month by now: its month was changed afterwards, and
 * the calendar, which offers to remove them, is not asked again (audit 2026-12-25).
 */
function calendarHints(
  definition: FormDefinition,
  role: RoleId,
  valueOf: (id: FieldId) => FieldValue,
): (HintResult & { fields: FieldId[] })[] {
  const fields = fieldsById(definition);
  return definition.sections
    .flatMap((section) => section.fields)
    .filter((field) => field.role === role)
    .flatMap((field) => {
      const rows = field.columns
        ? tableRows(valueOf(field.id))
        : [{ [field.id]: valueOf(field.id) }];
      const naming = titleColumns(field);
      // Named once, however many calendars the table has.
      const names = new Map<number, string>();
      const nameOf = (row: Record<string, FieldValue>, i: number): string => {
        const name = names.get(i) ?? (shortLabel(rowName(naming, row)) || `Zeile ${i + 1}`);
        names.set(i, name);
        return name;
      };
      return (field.columns ?? [field]).flatMap((calendar) => {
        const month = calendar.monthFrom === undefined ? null : valueOf(calendar.monthFrom);
        if (calendar.monthFrom === undefined || typeof month !== 'string' || !isIsoMonth(month)) {
          return [];
        }
        const detail = rows.flatMap((row, i) => {
          if (field.columns && !columnShown(calendar, row)) return [];
          const outside = entriesOutside(calendarEntries(row[calendar.id]), month);
          if (outside.length === 0) return [];
          const days = describeCalendar(outside.map(entryText), calendar.options ?? []);
          return [field.columns ? `${nameOf(row, i)}: ${days}.` : `${days}.`];
        });
        if (detail.length === 0) return [];
        const monthLabel = shortLabel(fieldLabelIn(fields, calendar.monthFrom));
        return [
          {
            id: `calendarOutside:${calendar.id}`,
            message: `„${shortLabel(calendar.label)}“: Es sind Tage außerhalb des angegebenen Monats markiert (${monthLabel}: ${germanMonth(month)}).`,
            detail: firstNamed(detail),
            fields: [field.id, calendar.monthFrom],
          },
        ];
      });
    });
}

/** A hint found for one field, its text not written yet. */
interface FieldHint {
  id: string;
  field: FieldId;
  text: () => Pick<HintResult, 'message' | 'detail'>;
}

/** How many hints of one kind are written out; the published forms have at most 18 such fields. */
const MAX_FIELD_HINTS = 20;

/**
 * The first hints of a kind written out, then one that counts the rest: a crafted form brings
 * thousands of fields, each repeating the same answer (audit 2026-12-25).
 */
function written(
  moreId: string,
  hints: readonly FieldHint[],
): (HintResult & { fields: FieldId[] })[] {
  const more = hints.slice(MAX_FIELD_HINTS);
  return [
    ...hints
      .slice(0, MAX_FIELD_HINTS)
      .map(({ id, field, text }) => ({ id, ...text(), fields: [field] })),
    ...(more.length === 0
      ? []
      : [
          {
            id: moreId,
            message: `Weitere Prüfhinweise dieser Art, hier nicht einzeln genannt: ${more.length}.`,
            detail: [],
            fields: more.map((hint) => hint.field),
          },
        ]),
  ];
}

const sameValue = (a: FieldValue, b: FieldValue): boolean =>
  a === b ||
  // Only lists need comparing by content: the same long text comes with every field.
  (typeof a === 'object' && typeof b === 'object' && canonicalize(a) === canonicalize(b));

interface FromRoleHint extends FieldHint {
  /** The role whose answer the hint is about. */
  role: RoleId;
  /** The role still holds what the other role decided or proposed before (shown to the role too). */
  earlier: boolean;
}

/**
 * The answers a role's own questions, offered answers or notices read, and those that decide whether a
 * role has to sign. Table columns read only their own row (definition rule), so they are left out.
 */
function answersRead(definition: FormDefinition): {
  byQuestions: ReadonlySet<FieldId>;
  byRoles: ReadonlySet<FieldId>;
} {
  const byQuestions = new Set<FieldId>();
  const byRoles = new Set<FieldId>();
  const roleOfField = new Map<FieldId, RoleId>();
  for (const field of fieldsById(definition).values()) roleOfField.set(field.id, field.role);
  const readBy = (role: RoleId, condition: Condition | undefined) => {
    if (!condition) return;
    forEachLeaf(condition, '$', (leaf) => {
      if (roleOfField.get(leaf.field) === role) byQuestions.add(leaf.field);
    });
  };
  for (const { fields } of definition.sections) {
    for (const field of fields) {
      readBy(field.role, field.showIf);
      readBy(field.role, field.requiredIf);
      for (const option of field.options ?? []) readBy(field.role, option.showIf);
      for (const text of [field.question, field.help, field.suggestedText].flat()) {
        for (const id of placeholderIds(text ?? '')) byQuestions.add(id);
      }
    }
  }
  for (const notice of definition.infoBlocks) readBy(notice.role, notice.showIf);
  for (const { requiredIf } of definition.roles) {
    if (requiredIf?.kind !== 'answer') continue;
    forEachLeaf(requiredIf.when, '$', (leaf) => byRoles.add(leaf.field));
  }
  return { byQuestions, byRoles };
}

/**
 * A field another role decides (fromRole) that differs from that role's answer — e.g. the person
 * signed before the employer changed the kind of wage tax. An own extra option ("Weiß ich nicht")
 * is no contradiction.
 *
 * With the deciding role's history (audit 2026-11-14), stated as it is, never changing an answer:
 * a decision its newest sealed version no longer makes, while the role still holds the earlier
 * one; a proposal it changed, while the role still holds the earlier one.
 */
function fromRoleHints(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  valueOf: (id: FieldId) => FieldValue,
): FromRoleHint[] {
  const fields = fieldsById(definition);
  const results: FromRoleHint[] = [];
  // Looked up once, and only for a difference that is shown.
  let read: ReturnType<typeof answersRead> | undefined;
  // What follows from the other answer, said only where something does (audit 2026-12-26: the hint on the
  // Zahlungsart of a SEPA-Mandat named questions that do not exist).
  const consequence = (id: FieldId, ownRole: string) => {
    read ??= answersRead(definition);
    if (read.byQuestions.has(id))
      return `Davon hängen Fragen an „${ownRole}“ ab; bitte klären und gegebenenfalls neu unterschreiben lassen.`;
    if (read.byRoles.has(id))
      return 'Davon hängt ab, wer unterschreiben muss; bitte klären und gegebenenfalls neu unterschreiben lassen.';
    return 'Bitte klären und gegebenenfalls neu unterschreiben lassen.';
  };
  for (const field of fields.values()) {
    const from = field.fromRole;
    const source = from && fields.get(from.field);
    if (!from || !source) continue;
    if (!currentPart(questionnaire, field.role) || !currentPart(questionnaire, from.role)) continue;
    const own = valueOf(field.id);
    const decided = valueOf(source.id);
    if (own === null) continue;
    // Two fields proposing each other: only the role that came later followed the other (an open
    // draft counts as the latest), so a difference is named once, at the one who changed it.
    if (source.fromRole?.field === field.id && from.changeable === true) {
      const cameAt = (role: string) => {
        const part = currentPart(questionnaire, role);
        return part?.seal ? part.seal.payload.systemNote.signedAtUtc : '\uffff';
      };
      if (cameAt(field.role) < cameAt(from.role)) continue;
    }
    const label = shortLabel(field.label);
    const ownRole = shortLabel(roleLabel(definition, field.role));
    const fromRole = shortLabel(roleLabel(definition, from.role));
    // The history is read from sealed versions only: the newest sealed one decides (hidden values
    // are dropped at sealing), an open draft of a new one does not count yet (loop 3 of the audit).
    const sealed = (questionnaire.parts[from.role] ?? []).filter((part) => part.seal);
    const newest = sealed.at(-1);
    // With a translation (`map`) the own answer is compared with the translated one.
    const translated = (value: FieldValue | undefined) => takenOverValue(from, value) ?? null;
    const decidedSealed = newest ? translated(newest.data[from.field]) : undefined;
    const earlier = sealed.slice(0, -1).map((part) => translated(part.data[from.field]));
    const heldEarlier = earlier.some((value) => value !== null && sameValue(value, own));
    const hint = { role: field.role, field: field.id };
    const held = () => quotedValue(field, own);
    if (from.changeable !== true && decidedSealed === null && heldEarlier) {
      results.push({
        ...hint,
        earlier: true,
        id: `fromRoleWithdrawn:${field.id}`,
        text: () => ({
          message: `„${label}“ war im Teil „${fromRole}“ festgelegt; dessen neue Fassung legt das nicht mehr fest. Im Teil „${ownRole}“ steht noch „${held()}“ – bitte prüfen.`,
          detail: [],
        }),
      });
      continue;
    }
    // What the other role decided or proposes: its newest sealed version, as taken over
    // (fromOtherRoles); without one its current part. A draft of its next version does not count
    // (loop 4 of the audit: it hid the hint and made the Kanzlei's read „geändert“).
    const decidedNow = decidedSealed === undefined ? translated(decided) : decidedSealed;
    if (decidedNow === null) continue;
    if (sameValue(own, decidedNow)) continue;
    // An own extra answer such as „Weiß ich nicht.“ contradicts nothing.
    const comparable =
      from.map === undefined
        ? optionsOf(source).some((option) => option.id === own)
        : Object.values(from.map).includes(own as string);
    if (source.type === 'choice' && !comparable) continue;
    // Shown as the other role answered it: its own option, not the translation.
    const decidedRaw =
      from.map === undefined ? decidedNow : newest ? (newest.data[from.field] ?? null) : decided;
    // A proposal the role was free to change is news for the other role, not a contradiction —
    // unless the role still holds what the other role proposed before.
    const newProposal = from.changeable === true && heldEarlier;
    // „hatte … vorbelegt“ only of a value the role had before it when it completed its part; the other
    // part may have come later, or without it by another way (audit 2026-12-25).
    const ownSeal = (questionnaire.parts[field.role] ?? [])
      .filter((part) => part.seal)
      .at(-1)?.seal;
    const received = ownSeal?.payload.receivedParts.find((r) => r.role === from.role)?.contentHash;
    const before = sealed.find((part) => part.seal?.contentHash === received);
    const proposedBefore =
      !ownSeal ||
      (received !== undefined &&
        // A version that is not at hand: the verification says so.
        (!before || sameValue(translated(before.data[from.field]), decidedNow)));
    const given = () => quotedValue(source, decidedRaw);
    results.push({
      ...hint,
      earlier: newProposal,
      id: `fromRole:${field.id}`,
      text: () => ({
        message:
          from.changeable === true
            ? newProposal
              ? `Im Teil „${fromRole}“ steht für „${label}“ jetzt der Vorschlag „${given()}“; im Teil „${ownRole}“ steht noch der frühere Vorschlag „${held()}“ – bitte prüfen.`
              : proposedBefore
                ? `„${label}“ geändert: ${fromRole} hatte „${given()}“ vorbelegt, im Teil „${ownRole}“ steht jetzt „${held()}“.`
                : `„${label}“ weicht ab: ${fromRole} gibt „${given()}“ an, im Teil „${ownRole}“, der ohne diese Angabe abgeschlossen wurde, steht „${held()}“ – bitte klären.`
            : `„${label}“ weicht ab: ${fromRole} gibt „${given()}“ an, im Teil „${ownRole}“ steht „${held()}“. ${consequence(field.id, ownRole)}`,
        detail: [],
      }),
    });
  }
  return results;
}

/**
 * A ticked answer whose own condition does not hold (`showIf` of an option, e.g. „Rentenbescheid“ next to
 * „keine Rente“): it is not offered then, but whoever filled in first, or changed an answer afterwards,
 * still holds it (December 2026). One hint per question names them all, but for those a hint of the form
 * names already. Only once every role the condition names has a part.
 */
function paperHints(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  told: readonly HintResult[],
): FieldHint[] {
  const ids = new Set(told.map((hint) => hint.id));
  const named = new Set<string>();
  for (const { id, when } of definition.checkHints ?? []) {
    if (!when || !ids.has(id)) continue;
    forEachLeaf(when, '$', (leaf) => {
      if ('contains' in leaf) named.add(`${leaf.field} ${String(leaf.contains)}`);
    });
  }
  const dataOf = (role: RoleId) => currentPart(questionnaire, role)?.data;
  return [...fieldsById(definition).values()].flatMap((field) => {
    const own = dataOf(field.role);
    const chosen = own?.[field.id];
    if (field.type !== 'multiChoice' || !own || !Array.isArray(chosen)) return [];
    if (visibility(definition, field.role, own).get(field.id) !== true) return [];
    const offered = new Set(
      availableOptions(definition, field, own, dataOf).map((option) => option.id),
    );
    const wrong = optionsOf(field).filter(
      ({ id }) =>
        (chosen as readonly FieldValue[]).includes(id) &&
        !offered.has(id) &&
        !named.has(`${field.id} ${id}`),
    );
    if (wrong.length === 0) return [];
    return [
      {
        id: `notOffered:${field.id}`,
        field: field.id,
        text: () => ({
          message:
            `Bei „${shortLabel(field.label)}“ ist angekreuzt, was nicht zu den übrigen Angaben passt: ` +
            'Die Angabe, zu der es gehört, lautet anders oder wurde nicht erfragt. Bitte klären, was stimmt.',
          detail: [
            `Angekreuzt: ${firstNamed(wrong.map((option) => `„${shortLabel(option.label)}“`)).join(', ')}.`,
          ],
        }),
      },
    ];
  });
}

/**
 * Free text of a role that only prefills (`prefills`, e.g. „Einschränkungen der Kanzlei“) is written
 * for the others to read before they sign. No field of theirs takes it over, so when it is added,
 * changed or taken out after a signature, no other rule names it (audit of December 2026). Compared
 * is the newest sealed text with the one in the version the signer received — none when the signer
 * came first. Data in short fields (e.g. the Mandatsreferenz, which may follow later) is no such text.
 */
function prefilledLaterHints(
  questionnaire: Questionnaire,
  definition: FormDefinition,
): FieldHint[] {
  const fields = [...fieldsById(definition).values()];
  const taken = new Set(fields.map((field) => field.fromRole?.field));
  const newestSealed = (role: RoleId) =>
    (questionnaire.parts[role] ?? []).filter((part) => part.seal).at(-1);
  const signed = definition.roles
    .filter((role) => role.prefills !== true)
    .flatMap((role) => newestSealed(role.id) ?? []);
  const results: FieldHint[] = [];
  for (const role of definition.roles.filter((r) => r.prefills === true)) {
    const newest = newestSealed(role.id);
    if (!newest) continue;
    for (const field of fields) {
      if (field.role !== role.id || field.multiline !== true || taken.has(field.id)) continue;
      const now = newest.data[field.id] ?? null;
      // Per signer who had another text: the signer's role and that text.
      const others = signed.flatMap((part) => {
        const received = part.seal?.payload.receivedParts.find((r) => r.role === role.id);
        const seen = questionnaire.parts[role.id]?.find(
          (version) => version.seal && version.seal.contentHash === received?.contentHash,
        );
        // Signed over a version that is not at hand: the verification says so.
        if (received && !seen) return [];
        const text = seen?.data[field.id] ?? null;
        return sameValue(text, now) ? [] : [{ role: part.role, text }];
      });
      if (others.length === 0) continue;
      const shown = (text: FieldValue) =>
        text === null ? 'nichts' : `„${quotedValue(field, text)}“`;
      results.push({
        id: `prefilledLater:${field.id}`,
        field: field.id,
        text: () => ({
          message:
            `„${shortLabel(field.label)}“ im Teil „${shortLabel(role.label)}“ ` +
            (now === null ? 'ist jetzt leer' : `lautet jetzt ${shown(now)}`) +
            '. Wer schon unterschrieben hat, sah das nicht – bitte klären und gegebenenfalls neu unterschreiben lassen.',
          detail: others.map(
            (other) =>
              `Beim Unterschreiben des Teils „${shortLabel(roleLabel(definition, other.role))}“ stand dort ${shown(other.text)}.`,
          ),
        }),
      });
    }
  }
  return results;
}

/** When a hint applies, in German (catalogue). */
export function describeHint(hint: CheckHint, definition: FormDefinition): string {
  // A test reads table columns too: they are named with their table (audit 2026-11-16).
  const fields = new Map(fieldsById(definition));
  for (const table of definition.sections.flatMap((section) => section.fields)) {
    for (const column of table.columns ?? []) {
      fields.set(column.id, { ...column, label: `${table.label}: ${column.label}` });
    }
  }
  const parts: string[] = [];
  if (hint.when) {
    const when = describeCondition(hint.when, fields);
    // „A oder B und <test>“ would read either way.
    parts.push(hint.test && 'any' in hint.when ? `(${when})` : when);
  }
  if (hint.test) {
    const labels = hint.test.args.map((id) => fieldLabelIn(fields, id));
    parts.push(HINT_TESTS[hint.test.fn]?.describe(labels) ?? hint.test.fn);
  }
  return `wenn ${parts.join(' und ')}`;
}
