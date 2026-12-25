// Short-term employment (§ 8 Abs. 1 Nr. 2 SGB IV) after the Geringfügigkeits-Richtlinien 2026,
// B 2.3 (checked in the text 2026-11-02): the time limits three months or 70 working days, adding
// up earlier short-term jobs of the calendar year (90 calendar days), regularity (framework
// agreement over more than a year) and berufsmäßig from earlier jobs (B 2.3.3.3); in agricultural
// businesses 15 weeks (105 calendar days) or 90 working days (B 2.3.4). Pure date arithmetic on
// `YYYY-MM-DD` strings; the pay limit is the caller's.
import { dayNumber, daysInMonth, formatGermanDate, parseIsoDate } from './dates';
import type { IsoDate } from './model';

/** An earlier job of the person (table "Frühere Beschäftigungen"). */
export interface EarlierJob {
  art: string;
  von: IsoDate | undefined;
  bis: IsoDate | undefined;
  arbeitstage: number | undefined;
  /** Monthly pay in cents. */
  entgelt: number | undefined;
}

/** A short-term job from the table of the person's other current jobs. */
export type CurrentJob = Pick<EarlierJob, 'von' | 'bis'>;

export interface ShortTermJob {
  beginn: IsoDate;
  bis: IsoDate | undefined;
  arbeitstage: number | undefined;
  rahmenvereinbarung: boolean | undefined;
  befristet: boolean | undefined;
  frueher: readonly EarlierJob[];
  /** Short-term jobs the person names as current ones; their working days are not asked. */
  laufend?: readonly CurrentJob[];
  /** Agricultural business (GfR B 2.3.4): 15 weeks or 90 working days. */
  landwirtschaft?: boolean;
  /**
   * The day the person left working life (start of an old-age pension, or the household since):
   * earlier jobs count for Berufsmäßigkeit only from then on (B 2.3.3.3, example 49).
   */
  ausscheiden?: IsoDate | undefined;
}

export const KURZFRISTIG_ARBEITSTAGE = 70;
export const KURZFRISTIG_ARBEITSTAGE_LANDWIRTSCHAFT = 90;
export const KURZFRISTIG_KALENDERTAGE = 90;

/**
 * The fewest working days of an earlier job entered without them: a continuous one, for which the form asks
 * to leave them out, holds at least one a week; an Aushilfe perhaps none that anybody knows of.
 */
export const wenigsteArbeitstage = (art: unknown, kalendertage: number) =>
  art === 'kurzfristig' ? 0 : Math.floor(kalendertage / 7);

interface Limits {
  /** Last day of the job on its own. */
  ende: IsoDate;
  tage: number;
  arbeitstage: number;
  text: string;
}

/** Last day of the time limit for one job: three months, in an agricultural business 15 weeks. */
export const letzterTagDerZeitgrenze = (beginn: IsoDate, landwirtschaft: boolean): IsoDate =>
  landwirtschaft ? addDays(beginn, 15 * 7 - 1) : endOfMonths(beginn, 3);

function limitsOf(job: ShortTermJob): Limits {
  if (job.landwirtschaft === true) {
    return {
      ende: letzterTagDerZeitgrenze(job.beginn, true),
      tage: 105,
      arbeitstage: KURZFRISTIG_ARBEITSTAGE_LANDWIRTSCHAFT,
      text: '15 Wochen (105 Kalendertage) oder 90 Arbeitstage im landwirtschaftlichen Betrieb (Geringfügigkeits-Richtlinien B 2.3.4)',
    };
  }
  return {
    ende: letzterTagDerZeitgrenze(job.beginn, false),
    tage: KURZFRISTIG_KALENDERTAGE,
    arbeitstage: KURZFRISTIG_ARBEITSTAGE,
    text: 'drei Monate (90 Kalendertage) oder 70 Arbeitstage',
  };
}

const iso = (year: number, month: number, day: number): IsoDate =>
  `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

function parts(date: IsoDate) {
  const p = parseIsoDate(date);
  if (!p) throw new RangeError(`not a date: ${date}`);
  return p;
}

const dayBefore = (date: IsoDate): IsoDate => {
  const { year, month, day } = parts(date);
  if (day > 1) return iso(year, month, day - 1);
  if (month > 1) return iso(year, month - 1, daysInMonth(year, month - 1));
  return iso(year - 1, 12, 31);
};

/**
 * Last day of a period of `count` months starting on `start` (§ 187 Abs. 2, § 188 Abs. 2, 3 BGB):
 * 03.05. + 3 → 02.08.; 30.11. + 3 → 28.02. (the corresponding day is missing).
 */
export function endOfMonths(start: IsoDate, count: number): IsoDate {
  const { year, month, day } = parts(start);
  const index = year * 12 + (month - 1) + count;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  const last = daysInMonth(y, m);
  return day > last ? iso(y, m, last) : dayBefore(iso(y, m, day));
}

const between = (from: IsoDate, to: IsoDate) => dayNumber(to) - dayNumber(from) + 1;

/** `start` plus `count` days. */
export function addDays(start: IsoDate, count: number): IsoDate {
  let { year, month, day } = parts(start);
  let rest = count;
  while (rest > 0) {
    const last = daysInMonth(year, month);
    const step = Math.min(rest, last - day + 1);
    rest -= step;
    day += step;
    if (day > last) {
      day = 1;
      if (month === 12) {
        month = 1;
        year += 1;
      } else month += 1;
    }
  }
  return iso(year, month, day);
}

/**
 * Calendar days of a period for adding up (B 2.3.2): full calendar months count 30 days, part
 * months their real days; a period without a full calendar month but with a time month counts
 * 30 days for it.
 */
export function kalendertage(von: IsoDate, bis: IsoDate): number {
  if (bis < von) return 0;
  const a = parts(von);
  const b = parts(bis);
  let full = 0;
  let rest = 0;
  for (let y = a.year, m = a.month; y < b.year || (y === b.year && m <= b.month);) {
    const first = iso(y, m, 1);
    const last = iso(y, m, daysInMonth(y, m));
    const from = von > first ? von : first;
    const to = bis < last ? bis : last;
    if (from === first && to === last) full += 1;
    else rest += between(from, to);
    if (m === 12) {
      y += 1;
      m = 1;
    } else m += 1;
  }
  if (full > 0) return full * 30 + rest;
  const zeitmonat = endOfMonths(von, 1);
  return bis >= zeitmonat ? 30 + (dayNumber(bis) - dayNumber(zeitmonat)) : between(von, bis);
}

type Period = readonly [von: IsoDate, bis: IsoDate];

/** The part of a period within one calendar year, or nothing. */
function inYear(von: IsoDate, bis: IsoDate, year: number): Period | undefined {
  const from = von > iso(year, 1, 1) ? von : iso(year, 1, 1);
  const to = bis < iso(year, 12, 31) ? bis : iso(year, 12, 31);
  return to < from ? undefined : [from, to];
}

export type Zeitgrenze = 'eingehalten' | 'ueberschritten' | 'offen';

/** At least and at most so many working days. */
type Range = readonly [min: number, max: number];

interface Sum {
  tage: number;
  arbeitstage: Range;
  /** The working days of one of the jobs are not known: at most every day of it. */
  unbekannt: boolean;
}

/**
 * The working days of a period that fall into one calendar year. The form asks for one number, so
 * across the turn of the year only bounds are known: no more than the calendar days in that year, no
 * less than what the days outside it cannot hold (B 2.3.2: only the time in the year counts).
 */
function workingDaysInYear(
  arbeitstage: number | undefined,
  [von, bis]: Period,
  [from, to]: Period,
): Range {
  const inside = Math.max(0, between(from, to));
  if (arbeitstage === undefined) return [0, inside];
  if (von === from && bis === to) return [arbeitstage, arbeitstage];
  const outside = between(von, bis) - inside;
  const max = Math.min(arbeitstage, inside);
  return [Math.min(max, Math.max(0, arbeitstage - outside)), max];
}

/** Earlier jobs of the start year before the start, with the job itself (their time in that year). */
function addedUp(job: ShortTermJob, rows: readonly EarlierJob[]): Sum | undefined {
  if (job.bis === undefined) return undefined;
  const year = parts(job.beginn).year;
  const whole: Period = [job.beginn, job.bis];
  // An end before the start (possible in older form versions) lies in no year: no calendar days.
  const own = inYear(...whole, year) ?? whole;
  let tage = kalendertage(...own);
  let arbeitstage = workingDaysInYear(job.arbeitstage, whole, own);
  let unbekannt = job.arbeitstage === undefined;
  for (const row of rows) {
    if (row.von === undefined || row.bis === undefined) return undefined;
    const part = inYear(row.von, row.bis, year);
    if (!part) continue;
    tage += kalendertage(...part);
    const days: Range =
      row.arbeitstage === undefined
        ? [wenigsteArbeitstage(row.art, between(...part)), between(...part)]
        : workingDaysInYear(row.arbeitstage, [row.von, row.bis], part);
    arbeitstage = [arbeitstage[0] + days[0], arbeitstage[1] + days[1]];
    unbekannt ||= row.arbeitstage === undefined;
  }
  return { tage, arbeitstage, unbekannt };
}

/** `sameDay`: a job that begins on the day of this one counts as well (a current one, audit 2026-12-25). */
const earlierInYear = (
  job: ShortTermJob,
  keep: (row: EarlierJob) => boolean,
  { sameDay = false } = {},
) =>
  job.frueher.filter(
    (row) =>
      keep(row) &&
      (row.von === undefined ||
        ((row.von < job.beginn || (sameDay && row.von === job.beginn)) &&
          row.von.slice(0, 4) <= job.beginn.slice(0, 4))) &&
      (row.bis === undefined || row.bis.slice(0, 4) >= job.beginn.slice(0, 4)),
  );

/**
 * The current short-term jobs as rows to add up. One that is also entered among the earlier jobs
 * (same start, or both running since before this year) counts only from the end given there on.
 */
function currentRows(job: ShortTermJob): EarlierJob[] {
  const newYear = iso(parts(job.beginn).year, 1, 1);
  const start = (von: IsoDate | undefined) => (von === undefined || von > newYear ? von : newYear);
  const laufend = (job.laufend ?? []).map((row) => ({
    ...row,
    art: 'kurzfristig',
    arbeitstage: undefined,
    entgelt: undefined,
  }));
  const running = earlierInYear({ ...job, frueher: laufend }, () => true, { sameDay: true });
  return running.flatMap((row) => {
    const { von, bis } = row;
    const entered = job.frueher.find(
      (other) =>
        other.art === 'kurzfristig' && von !== undefined && start(other.von) === start(von),
    )?.bis;
    if (entered === undefined) return [row];
    return bis === undefined || bis <= entered ? [] : [{ ...row, von: addDays(entered, 1) }];
  });
}

/**
 * Over both limits: more than 90 calendar days and more than 70 working days (B 2.3.1, 2.3.2). Known
 * working days alone may exceed theirs, whatever the unknown ones are (audit 2026-12-25).
 */
function over(sum: Sum, limits: Limits): Zeitgrenze {
  if (sum.tage <= limits.tage) return 'eingehalten';
  const [min, max] = sum.arbeitstage;
  if (min > limits.arbeitstage) return 'ueberschritten';
  return max <= limits.arbeitstage ? 'eingehalten' : 'offen';
}

const sumText = ({ tage, arbeitstage, unbekannt }: Sum, limit: number) => {
  const [min, max] = arbeitstage;
  if (unbekannt) {
    const known = max <= limit ? `höchstens ${max}` : min === 0 ? '' : `mindestens ${min}`;
    return `${tage} Kalendertage${known === '' ? '' : `, ${known} Arbeitstage`}`;
  }
  return `${tage} Kalendertage, ${min === max ? '' : `${min} bis `}${max} Arbeitstage`;
};

const ARBEITSTAGE_FEHLEN = (limit: number) =>
  `Die Arbeitstage dieser oder einer früheren Beschäftigung sind nicht bekannt; sind es zusammen mehr als ${limit}, ist sie nicht kurzfristig.`;
const ARBEITSTAGE_FEHLEN_BERUFSMAESSIG = (limit: number) =>
  `Die Arbeitstage dieser oder einer früheren Beschäftigung sind nicht bekannt; sind es zusammen höchstens ${limit}, ist die Beschäftigung danach nicht berufsmäßig.`;
const JAHRESWECHSEL =
  'Wie viele Arbeitstage bei einer Beschäftigung über den Jahreswechsel in dieses Kalenderjahr fallen, ist nicht bekannt';

/**
 * The time limit (B 2.3, 2.3.1, 2.3.2): on its own limited in advance to three months or to 70
 * working days (also across the turn of the year); added up with the earlier short-term jobs of
 * the calendar year, 90 calendar days or 70 working days, each job only with its time in that year.
 * Missing answers leave it open; so do working days whose split at the turn of the year decides, and
 * current short-term jobs that lift the sum above 90 calendar days, their working days being unknown.
 */
export function zeitgrenze(job: ShortTermJob): { status: Zeitgrenze; detail: string[] } {
  const result = zeitgrenzeMitFrueheren(job);
  if (result.status !== 'eingehalten') return result;
  const current = currentRows(job);
  if (current.length === 0) return result;
  const rows = earlierInYear(job, (row) => row.art === 'kurzfristig');
  const sum = addedUp(job, [...rows, ...current]);
  if (!sum) {
    return {
      status: 'offen',
      detail: [...result.detail, 'Zeitraum dieser oder einer noch laufenden Aushilfe fehlt.'],
    };
  }
  const limits = limitsOf(job);
  if (sum.tage <= limits.tage) return result;
  return {
    status: 'offen',
    detail: [
      `Mit den früheren und den noch laufenden Aushilfen im Kalenderjahr zusammen ${sum.tage} Kalendertage, die Arbeitstage der laufenden sind nicht bekannt; Grenze ${limits.text} (Geringfügigkeits-Richtlinien B 2.3.2).`,
    ],
  };
}

/** The time limit with the earlier jobs only. */
function zeitgrenzeMitFrueheren(job: ShortTermJob): { status: Zeitgrenze; detail: string[] } {
  const limits = limitsOf(job);
  const threeMonths = job.bis === undefined ? undefined : job.bis <= limits.ende;
  const seventyDays =
    job.arbeitstage === undefined ? undefined : job.arbeitstage <= limits.arbeitstage;
  if (threeMonths === false && seventyDays === false) {
    return {
      status: 'ueberschritten',
      detail: [
        `Von vornherein länger als ${job.landwirtschaft === true ? '15 Wochen' : 'drei Monate'} (bis ${formatGermanDate(limits.ende)}) und mehr als ${limits.arbeitstage} Arbeitstage (Geringfügigkeits-Richtlinien B 2.3${job.landwirtschaft === true ? '.4' : ''}).`,
      ],
    };
  }
  if (threeMonths !== true && seventyDays !== true) {
    return { status: 'offen', detail: ['Ende oder Arbeitstage der Aushilfe fehlen.'] };
  }
  const rows = earlierInYear(job, (row) => row.art === 'kurzfristig');
  if (rows.length === 0) return { status: 'eingehalten', detail: [] };
  const sum = addedUp(job, rows);
  if (!sum) {
    return { status: 'offen', detail: ['Zeitraum einer früheren Aushilfe fehlt.'] };
  }
  const status = over(sum, limits);
  return {
    status,
    detail: [
      `Mit den früheren Aushilfen im Kalenderjahr zusammen ${sumText(sum, limits.arbeitstage)}; Grenze ${limits.text} (Geringfügigkeits-Richtlinien B 2.3.2).`,
      ...(status === 'offen'
        ? [sum.unbekannt ? ARBEITSTAGE_FEHLEN(limits.arbeitstage) : `${JAHRESWECHSEL}.`]
        : []),
    ],
  };
}

/**
 * Regular instead of occasional (B 2.3): a framework agreement without a fixed term or over more
 * than a year.
 */
export function regelmaessig(job: ShortTermJob): boolean {
  if (job.rahmenvereinbarung !== true) return false;
  if (job.befristet === false) return true;
  return job.bis !== undefined && job.bis > endOfMonths(job.beginn, 12);
}

/**
 * Berufsmäßig from the earlier jobs (B 2.3.3.3): all jobs of the calendar year except Minijobs and
 * short-term jobs within the pay limit — jobs abroad included (B 2.3.3.6), and times registered as
 * looking for work or training without a job, an answer since the Personalfragebogen 1.4.0 —
 * together with this one more than 90 calendar days and 70 working days. Missing working days — the form
 * lets them out for a continuous job —: judged by the days, open, unless the known ones alone are more
 * than 70 or all together cannot be.
 * Where only their split at the turn of the year decides, it does not hold, open: the choice stands.
 */
export function berufsmaessigNachVorbeschaeftigungen(
  job: ShortTermJob,
  limit: number,
): { holds: boolean; uncertain: boolean; detail: string[] } {
  const since = job.ausscheiden;
  const rows = earlierInYear(
    job,
    (row) =>
      row.art === 'mehr' ||
      row.art === 'ausland' ||
      row.art === 'arbeitsuchend' ||
      (row.art === 'kurzfristig' && (row.entgelt === undefined || row.entgelt > limit)),
  ).flatMap((row) => {
    // Out of working life: only the time from then on counts (B 2.3.3.3, example 49).
    if (since === undefined || row.von === undefined || row.bis === undefined) return [row];
    if (row.bis < since) return [];
    return [row.von < since ? { ...row, von: since, arbeitstage: undefined } : row];
  });
  if (rows.length === 0) {
    return {
      holds: false,
      uncertain: false,
      detail:
        since === undefined
          ? []
          : [
              `Frühere Beschäftigungen vor dem Ausscheiden aus dem Berufsleben am ${formatGermanDate(since)} zählen nicht für die Berufsmäßigkeit (Geringfügigkeits-Richtlinien B 2.3.3.3).`,
            ],
    };
  }
  const sum = addedUp(job, rows);
  if (!sum)
    return {
      holds: false,
      uncertain: true,
      detail: ['Zeitraum einer früheren Beschäftigung fehlt.'],
    };
  const limits = limitsOf(job);
  const status = over(sum, limits);
  const together = sumText(sum, limits.arbeitstage);
  const counted = `früheren, nicht geringfügigen Beschäftigungen${rows.some((row) => row.art === 'arbeitsuchend') ? ' und den Zeiten als arbeit- oder ausbildungsuchend' : ''} im Kalenderjahr`;
  if (status === 'offen' && !sum.unbekannt) {
    return {
      holds: false,
      uncertain: true,
      detail: [
        `Mit den ${counted} zusammen ${together}. ${JAHRESWECHSEL}; mit mehr als ${limits.arbeitstage} ist die Aushilfe berufsmäßig (Geringfügigkeits-Richtlinien B 2.3.3.3).`,
      ],
    };
  }
  return {
    holds: status !== 'eingehalten',
    uncertain:
      status === 'offen' ||
      rows.some((row) => row.entgelt === undefined && row.art === 'kurzfristig'),
    detail: [
      `Mit den ${counted} zusammen ${together}: ${status === 'eingehalten' ? 'nicht berufsmäßig' : 'berufsmäßig'} (Geringfügigkeits-Richtlinien B 2.3.3.3).`,
      ...(status === 'offen' ? [ARBEITSTAGE_FEHLEN_BERUFSMAESSIG(limits.arbeitstage)] : []),
    ],
  };
}

/**
 * Earlier short-term jobs that began and ended in the month this one begins and ends in: their pay
 * counts for the pay limit (B 2.3.3, example 4c). Cents per month.
 */
export function entgeltImSelbenMonat(job: ShortTermJob): number {
  const month = job.beginn.slice(0, 7);
  if (job.bis === undefined || job.bis.slice(0, 7) !== month) return 0;
  return job.frueher
    .filter(
      (row) =>
        row.art === 'kurzfristig' &&
        row.von?.slice(0, 7) === month &&
        row.bis?.slice(0, 7) === month &&
        row.von < job.beginn,
    )
    .reduce((sum, row) => sum + (row.entgelt ?? 0), 0);
}
