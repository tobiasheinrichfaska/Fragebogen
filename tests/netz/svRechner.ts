// Reference calculator for the social-security keys around regular work: a feste Stelle, a Minijob,
// both side by side, an Altersvollrente. Written from the law, not from the rule tables of the form
// (nothing of src/ is read here), so that the two can disagree. It knows three answers: the keys;
// several keys, then the app has to say „prüfen“; outside the common cases, then the app has to carry
// the mark. Money is counted in cents.
//
// Sources, as cited at the lines: SGB III to XI; SvEV; GfR = Geringfügigkeits-Richtlinien 2026; JAE =
// Grundsätzliche Hinweise des GKV-Spitzenverbandes on the Jahresarbeitsentgeltgrenze, 04.12.2026; DEÜV
// Anlage 2; the list „Häufige Fälle“ of the form is the promise of what is common (owner, 2026-12-25).

/** Yearly values: SVBezGrV 2026 and 2027, MiLoV5, § 8 Abs. 1a SGB IV; § 6 Abs. 6 and 8 SGB V. */
const YEARS = {
  '2026': { mini: 603_00, wage: 13_90, jaeg: 77_400_00, jaegStock: 77_400_00, bbgRv: 8_450_00 },
  '2027': { mini: 633_00, wage: 14_60, jaeg: 84_150_00, jaegStock: 80_550_00, bbgRv: 8_850_00 },
};
/** § 20 Abs. 2 SGB IV. */
const MIDI = 2_000_00;

export interface OtherJob {
  kind: 'svpflichtig' | 'minijob';
  pay: number;
  since: string;
  until?: string;
}
export interface OneOff {
  amount: number;
  claim: boolean;
  /** Calendar month of the payment, 1 to 12. */
  month: number;
}
export interface Contract {
  way:
    | 'direktversicherung'
    | 'pensionskasse'
    | 'pensionsfonds'
    | 'unterstuetzungskasse'
    | 'direktzusage';
  /** The whole contribution, the employer's share included. */
  sum: number;
  subsidy?: number;
}
export type Allowance =
  'nacht' | 'sonntag' | 'feiertag' | 'ueberstunden' | 'schicht' | 'erschwernis' | 'sonstige';
export type Benefit =
  | 'dienstwagen'
  | 'ticket'
  | 'gutscheine'
  | 'essen'
  | 'dienstrad'
  | 'kita'
  | 'fahrtkosten'
  | 'internet'
  | 'sonstige';

export interface Case {
  /** The first working day. */
  start: string;
  /** Days the contract begins before it. */
  contractBefore?: number;
  /** Last day of a fixed term. */
  end?: string;
  /** Working days a week. */
  days: number;
  /** Agreed hours a week, a month or a year. */
  hours: number;
  per: 'woche' | 'monat' | 'jahr';
  /** How hours a week are agreed; none: the days change. */
  model?: 'festeTage' | 'schicht' | 'abruf' | 'gleitzeit' | 'vertrauen';
  fullTime: boolean;
  change: boolean;
  born: string;
  status: string;
  arbeitslosengeld?: boolean;
  /** What the employer calls the job; the law goes by pay and time. „pruefen“: left to the Kanzlei. */
  kind: 'svpflichtig' | 'minijob' | 'pruefen';
  agreed: 'festeStelle' | 'minijob' | 'unbekannt';
  /** The fixed monthly pay, or with an hourly wage the pay expected on average (allowances included). */
  pay: number;
  wage?: number;
  /** Paid by results or by a flat amount: `pay` is what is expected, as with an hourly wage. */
  flat?: 'leistungslohn' | 'pauschale';
  oneOffs: OneOff[];
  /** Regular allowances in per cent of the pay. */
  allowances: { kind: Allowance; percent: number }[];
  /** Benefits in kind a month; no amount: not stated. */
  benefits: { kind: Benefit; amount?: number }[];
  /** Another regular allowance in words, with its amount a month. */
  more?: number;
  vwl?: number;
  bav: 'keine' | 'arbeitgeber' | 'umwandlung' | 'beides';
  contracts: Contract[];
  /** Reckoned with one limit of 4 % for all contracts, as the app does and says; never drawn. */
  oneCap?: true;
  others: OtherJob[];
  health: 'gesetzlich' | 'privat' | 'keine';
  /** Free and privately insured on 31.12.2026 (§ 6 Abs. 8 SGB V). */
  stock?: 'ja' | 'nein' | 'unbekannt';
  overLimit: boolean;
  payer?: 'firmenzahler' | 'selbstzahler' | 'nichtFreiwillig' | 'unbekannt';
  /** Altersvollrente since. */
  pension?: string;
  /** The person's own answer about the Regelaltersgrenze, where it is asked. */
  ragAnswer?: 'ja' | 'nein' | 'unbekannt';
  waiver?: 'nein' | 'ja';
  waiverPaper?: string;
  exemption?: 'nein' | 'ja' | 'schonBefreit';
  exemptionPaper?: string;
  versorgungswerk?: boolean;
}

export interface Verdict {
  /** „Personengruppe Beitragsgruppen Übergangsbereich“, every one the facts allow. */
  readings: string[];
  /** Whether the form promises to call this a common case; undefined: the facts leave it open. */
  common: boolean | undefined;
  why: string[];
  /** The answers settle the keys whatever is counted or not: „prüfen“ would be needless. */
  settled: boolean;
  /** What some check hint has to say, whatever the keys do. */
  toldAs: RegExp[];
  /** Check hints whose statement about the pay does not hold, however it is counted. */
  falseHints: string[];
}

// ---- dates ----

const parts = (iso: string) => iso.split('-').map(Number) as [number, number, number];
const iso = (date: Date) => date.toISOString().slice(0, 10);
export const addMonths = (day: string, months: number, days = 0) => {
  const [y, m, d] = parts(day);
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m - 1 + months, Math.min(d, last) + days)));
};
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/** Months of age of the Regelaltersgrenze: § 35 S. 2, § 235 Abs. 2 SGB VI. */
export const ragMonths = (born: string) => {
  const year = parts(born)[0];
  if (year < 1947) return 65 * 12;
  if (year >= 1964) return 67 * 12;
  return year <= 1958 ? 65 * 12 + (year - 1946) : 66 * 12 + (year - 1958) * 2;
};
/** Reached with the end of the day before the birthday (§ 187 Abs. 2 S. 2, § 188 Abs. 2 BGB). */
export const ragDay = (born: string) => addMonths(born, ragMonths(born), -1);
/** Free only after the month of the Regelaltersgrenze: § 5 Abs. 4 S. 1 Nr. 1 SGB VI, § 28 Abs. 1 Nr. 1 SGB III. */
const afterRag = (born: string, day: string) => day.slice(0, 7) > ragDay(born).slice(0, 7);

/**
 * Months of the job, at most the twelve of the yearly view (GfR B 2.2.1). The limit is a value of the month
 * also where the job does not fill it (GfR B 2.2), so every calendar month counts that it touches.
 */
export const monthsOf = (c: Pick<Case, 'start'> & { end?: string }) => {
  if (c.end === undefined) return 12;
  const [from, until] = [parts(c.start), parts(c.end)];
  return Math.min(12, (until[0] - from[0]) * 12 + until[1] - from[1] + 1);
};

// ---- pay ----

/** Regular pay of a month and what comes once a year on top. */
interface Pay {
  monthly: number;
  once: number;
  months: number;
}
const regular = (pay: Pay) => pay.monthly + pay.once / pay.months;
const within = (pay: Pay, limit: number) =>
  pay.monthly * pay.months + pay.once <= limit * pay.months;
/** JAE 2.2, 2.5: twelve months, also for a fixed term, plus the payments to be expected. */
const yearly = (pay: Pay) => pay.monthly * 12 + pay.once;

const valuesOfYear = (c: Case) => YEARS[c.start.slice(0, 4) as keyof typeof YEARS];

const OWN_CAP: ReadonlySet<Contract['way']> = new Set(['direktzusage', 'unterstuetzungskasse']);
/**
 * What contributions to a bAV change: converted pay is no pay up to 4 % of the BBG (§ 14 Abs. 1 S. 2
 * SGB IV for Direktzusage and Unterstützungskasse, § 1 Abs. 1 S. 1 Nr. 9 SvEV with § 3 Nr. 63 EStG for the
 * others, there the employer's share included); each group has its own 4 %.
 */
function bavChange(
  c: Case,
  subsidyOf: (contract: Contract) => number,
  { taxed = false, oneCap = c.oneCap === true } = {},
) {
  const cap = Math.round(valuesOfYear(c).bbgRv * 0.04);
  const inside = (way: Contract['way']) => !oneCap && OWN_CAP.has(way);
  const sum = (list: Contract[], of: (contract: Contract) => number) =>
    list.reduce((total, contract) => total + of(contract), 0);
  const converted = (contract: Contract) => contract.sum - subsidyOf(contract);
  const internal = sum(
    c.contracts.filter(({ way }) => inside(way)),
    converted,
  );
  const external = c.contracts.filter(({ way }) => !inside(way));
  // In a further Dienstverhältnis these are taxed and pay from the first euro; the other two ways are not.
  const all = ({ sum: whole }: Contract) => whole;
  const paidOut = taxed ? external.filter(({ way }) => !OWN_CAP.has(way)) : [];
  const over =
    sum(paidOut, all) +
    Math.max(
      0,
      sum(
        external.filter((contract) => !paidOut.includes(contract)),
        all,
      ) - cap,
    );
  return -Math.min(internal, cap) - sum(external, converted) + over;
}

/** Whether another job is the main one: then this one may be the further Dienstverhältnis (§ 3 Nr. 63 EStG). */
const running = (c: Case) =>
  c.others.filter(
    (job) => job.since <= c.start && (job.until === undefined || job.until >= c.start),
  );
const besideMain = (c: Case) => running(c).some(({ kind }) => kind === 'svpflichtig');

function bavChanges(c: Case) {
  if (c.contracts.length === 0) return [0];
  // Paid by the employer: nothing is converted. Both pay, but the share is not stated: anything up to all.
  const shares: ((contract: Contract) => number)[] =
    c.bav === 'arbeitgeber'
      ? [({ sum }) => sum]
      : c.bav === 'beides' && c.contracts.some(({ subsidy }) => subsidy === undefined)
        ? [({ subsidy }) => subsidy ?? 0, ({ sum, subsidy }) => subsidy ?? sum]
        : [({ subsidy }) => subsidy ?? 0];
  return shares.flatMap((share) =>
    (besideMain(c) ? [false, true] : [false]).map((taxed) => bavChange(c, share, { taxed })),
  );
}

/** The most the allowances and benefits, whose nature the form does not ask, may add a month. */
function possibleExtras(c: Case) {
  // The question about the expected pay of an hourly wage asks to include them; whether the employer did
  // nobody sees, so there as well both ends are possible.
  let law = c.more ?? 0;
  let any = law;
  for (const { kind, percent } of c.allowances) {
    const amount = Math.round((c.pay * percent) / 100);
    any += amount;
    // Overtime is no regular pay (JAE 2.2); of nights and Sundays only what rests on more than 25 € an hour
    // counts (§ 1 Abs. 1 S. 1 Nr. 1 SvEV, GfR B 2.2.1.5).
    const hourly = c.pay / monthlyHours(c);
    if (kind === 'nacht' || kind === 'sonntag' || kind === 'feiertag') {
      law += Math.round(amount * Math.max(0, 1 - 25_00 / hourly));
    } else if (kind !== 'ueberstunden') law += amount;
  }
  for (const { kind, amount } of c.benefits) {
    // A company car is pay (§ 8 Abs. 2 S. 2 EStG); its amount is asked elsewhere.
    any += amount ?? 600_00;
    // Free: the ticket (§ 3 Nr. 15 EStG), the Kita (§ 3 Nr. 33), vouchers up to 50 € (§ 8 Abs. 2 S. 11).
    // Taxed at a flat rate as well: drives to work and internet (§ 1 Abs. 1 S. 1 Nr. 3 SvEV). Whether they are,
    // the form does not ask.
    if (kind === 'ticket' || kind === 'kita') continue;
    if (kind === 'gutscheine' && (amount ?? Infinity) <= 50_00) continue;
    law += amount ?? 600_00;
  }
  return { law, any };
}

/** 130 thirds of a week's tenth, as § 8 Abs. 1a SGB IV reckons ten hours a week. */
const monthlyHours = ({ hours, per }: Case) =>
  per === 'woche' ? (hours * 13) / 3 : per === 'monat' ? hours : hours / 12;
export const weeklyHours = (c: Case) => (monthlyHours(c) * 3) / 13;

/** The pay a month the agreed hours give a claim to: hourly or minimum wage (§ 22 SGB IV, § 1 MiLoG). */
const claimOf = (c: Case) =>
  Math.round(monthlyHours(c) * Math.max(c.wage ?? 0, valuesOfYear(c).wage));

/** Every pay between `pay` and `pay` + `extra` that lies just at or just over a limit, and both ends. */
function between(c: Case, pay: Pay, extra: number): Pay[] {
  const { mini, jaeg, jaegStock } = valuesOfYear(c);
  const steps = [
    mini - regular(pay),
    MIDI - regular(pay),
    (jaeg - yearly(pay)) / 12,
    (jaegStock - yearly(pay)) / 12,
  ].flatMap((step) => [Math.floor(step), Math.floor(step) + 1]);
  return [0, extra, ...steps.filter((step) => step > 0 && step < extra)].map((step) => ({
    ...pay,
    monthly: pay.monthly + step,
  }));
}

export const sumOf = (payments: OneOff[]) =>
  payments.reduce((total, { amount }) => total + amount, 0);

/** Whether a payment falls into a calendar month the job touches. */
const duringJob =
  (c: Case) =>
  ({ month }: OneOff) =>
    c.end === undefined ||
    Array.from({ length: monthsOf(c) }, (_, i) => ((parts(c.start)[1] - 1 + i) % 12) + 1).includes(
      month,
    );

/** The pays the law may count: one where the answers settle it. */
function lawfulPays(c: Case): Pay[] {
  // One-off payments count when they are sure to come (GfR B 2.2.1.1, JAE 2.2); the form asks for the claim.
  // One in a month outside the job contradicts itself: a slip, or paid all the same after the end, which is
  // counted (§ 23a Abs. 2 SGB IV). Both are possible.
  const sure = c.oneOffs.filter(({ claim: entitled }) => entitled);
  const payments = [...new Set([sumOf(sure), sumOf(sure.filter(duringJob(c)))])];
  const claim = claimOf(c);
  const agreed = claim > c.pay + 1 ? [c.pay, claim] : [c.pay];
  return agreed.flatMap((pay) =>
    bavChanges(c).flatMap((change) =>
      payments.flatMap((once) =>
        between(
          c,
          // The employer's share of the vermögenswirksame Leistungen is pay (§ 14 Abs. 1 SGB IV).
          { monthly: pay + (c.vwl ?? 0) + change, once, months: monthsOf(c) },
          possibleExtras(c).law,
        ),
      ),
    ),
  );
}

/** Every pay somebody could reckon with who counts or leaves out one of the parts. */
function thinkablePays(c: Case): Pay[] {
  const extra = possibleExtras(c).any;
  const claim = claimOf(c);
  return [c.pay, Math.max(c.pay, claim)].flatMap((pay) =>
    [
      0,
      ...bavChanges(c),
      // The app does not know the ways' own limits and says so (CLAUDE.md, „bAV in the pay tests“).
      bavChange(c, ({ sum, subsidy }) => (c.bav === 'arbeitgeber' ? sum : (subsidy ?? 0)), {
        oneCap: true,
      }),
      bavChange(c, ({ subsidy }) => subsidy ?? 0, { oneCap: true }),
      bavChange(c, ({ sum, subsidy }) => subsidy ?? sum, { oneCap: true }),
      ...[0, 1].map(
        (share) =>
          -c.contracts.reduce((all, { sum, subsidy }) => all + sum - share * (subsidy ?? 0), 0),
      ),
    ].flatMap((change) =>
      [
        0,
        sumOf(c.oneOffs.filter(({ claim: sure }) => sure)),
        sumOf(c.oneOffs.filter((one) => one.claim && duringJob(c)(one))),
        sumOf(c.oneOffs),
      ].flatMap((once) =>
        [12, monthsOf(c), Math.max(1, monthsOf(c) - 1)].flatMap((months) =>
          between(c, { monthly: pay + change, once, months }, extra + (c.vwl ?? 0)),
        ),
      ),
    ),
  );
}

// ---- keys ----

const reached = (c: Case) => afterRag(c.born, c.start);

/** RV in a Minijob: 1, or 5 without the person's share (§ 6 Abs. 1b, § 172 Abs. 3 SGB VI). */
function miniRv(c: Case): string[] {
  // Free after the Regelaltersgrenze with an Altersvollrente, unless waived (§ 5 Abs. 4 SGB VI).
  if (c.pension !== undefined && reached(c)) return [c.waiverPaper !== undefined ? '1' : '5'];
  // The signed request counts from the month it arrives (§ 6 Abs. 4 S. 3 SGB VI); a later one is rare.
  if (c.exemptionPaper !== undefined) {
    return [c.exemptionPaper.slice(0, 7) <= c.start.slice(0, 7) ? '5' : '1'];
  }
  return c.exemption === 'ja' ? ['1', '5'] : ['1'];
}

function keysAt(c: Case, pay: Pay): string[] {
  const { mini, jaeg, jaegStock } = valuesOfYear(c);
  const others = running(c);
  const main = others.filter(({ kind }) => kind === 'svpflichtig');
  const small = others.filter(({ kind }) => kind === 'minijob');
  // One Minijob stays free next to a main job, several without one count together (§ 8 Abs. 2 SGB IV).
  const alone = within(pay, mini);
  const together = within(pay, mini - others.reduce((total, job) => total + job.pay, 0));
  const minijob = alone && (main.length > 0 || small.length === 0 || together);
  if (minijob) {
    // § 249b SGB V: the flat contribution only for people in the statutory insurance; AV and PV free.
    const kv = c.health === 'gesetzlich' ? '6' : '0';
    return miniRv(c).map((rv) => `109 ${kv}${rv}00 0`);
  }
  // Jobs subject to insurance count together (§ 20 Abs. 2 SGB IV, § 6 Abs. 1 Nr. 1 SGB V with JAE 2.1), the
  // one Minijob next to them does not.
  const added = main.reduce((total, job) => total + job.pay, 0);
  const midi = within(pay, MIDI - added) ? '1' : '0';
  if (c.pension !== undefined) {
    // KV 3, no Krankengeld (§ 50 Abs. 1 S. 1 Nr. 1, § 243 SGB V); after the Regelaltersgrenze only the
    // employer's share of RV and AV (§ 172 Abs. 1 SGB VI, § 346 Abs. 3 SGB III).
    const waived = c.waiverPaper !== undefined;
    const free = reached(c) && !waived;
    return [`${free ? '119' : '120'} 3${free ? '3' : '1'}${reached(c) ? '2' : '1'}1 ${midi}`];
  }
  // § 6 Abs. 1 Nr. 3 SGB V, § 27 Abs. 4 S. 1 Nr. 2 SGB III: a student at most 20 hours a week.
  if (c.status === 'student' && weeklyHours(c) <= 20) return [`106 0100 ${midi}`];
  // § 27 Abs. 4 S. 1 Nr. 1 SGB III: pupils of an allgemeinbildende Schule are free in the AV.
  // § 27 Abs. 5, § 138 Abs. 3 SGB III: under 15 hours a week next to Arbeitslosengeld.
  const free = c.status === 'schueler' || (c.arbeitslosengeld === true && weeklyHours(c) < 15);
  const av = free ? '0' : reached(c) ? '2' : '1';
  // § 6 Abs. 1 Nr. 1, Abs. 6, Abs. 8 SGB V; a further Minijob is not added (JAE 2.1).
  const limits =
    c.health !== 'privat' || c.stock === 'nein'
      ? [jaeg]
      : c.stock === 'ja'
        ? [jaegStock]
        : [jaeg, jaegStock]; // not known, or not asked of whoever agreed on a Minijob
  return limits.flatMap((limit) => {
    if (yearly(pay) + added * 12 <= limit) return [`101 11${av}1 ${midi}`];
    if (c.health === 'privat') return [`101 01${av}0 ${midi}`];
    // A raise frees only from the next year on (§ 6 Abs. 4 S. 1 SGB V). Whoever pays contributions as
    // voluntarily insured is free already, as the question about it says, and so is whoever has another job
    // above the limit.
    const voluntary = c.payer === 'firmenzahler' || c.payer === 'selbstzahler';
    const already = voluntary || main.some((job) => job.pay * 12 > limit);
    if (c.change && !already) return [`101 11${av}1 ${midi}`];
    // Voluntarily insured: 9 when the employer pays the contributions, 0 when the person does; the PV stays
    // compulsory (§ 20 Abs. 3 SGB XI, GfR J example 26).
    const firm = `101 91${av}1 ${midi}`;
    const self = `101 01${av}1 ${midi}`;
    return c.payer === 'firmenzahler' ? [firm] : c.payer === 'selbstzahler' ? [self] : [firm, self];
  });
}

/**
 * GfR B 2.3.1: a job fixed in advance to at most a year and about 70 working days (agriculture is not
 * looked at) is short-term as well. Whether the days are counted that way the person has to say.
 */
const fewDays = (c: Case) =>
  !c.change && // The time since the first entry counts; here it is years.
  // Berufsmäßig above the limit (GfR B 2.3.3): looking for work, or starting to work after school.
  c.status !== 'arbeitslos' &&
  c.status !== 'schulende' &&
  c.end !== undefined &&
  c.end < addMonths(c.start, 12) &&
  // On call nobody asked for the days: at ten hours a day at most (§ 3 ArbZG) the hours need a number of them.
  ((daysBetween(c.start, c.end) + 1) / 7) * (c.model === 'abruf' ? c.hours / 10 : c.days) <= 70;

/** A job that only changes counts from its first entry, here years ago (GfR B 2.4). */
const ruleOfThreeMonths = (c: Case) =>
  !c.change && c.end !== undefined && c.end < addMonths(c.start, 3);

/** What the list „Häufige Fälle“ of the form leaves out, in its order. */
function rareFor(c: Case, pays: Pay[]): { why: string[]; open: boolean } {
  const { mini, jaeg, jaegStock } = valuesOfYear(c);
  const why: string[] = [];
  if (c.kind === 'pruefen') why.push('the kind of job left open');
  const others = c.others.filter((job) => job.until === undefined || job.until >= c.start);
  const [other] = others;
  if (others.length > 0) {
    const wanted = c.kind === 'minijob' ? 'svpflichtig' : 'minijob';
    if (others.length > 1) why.push('several other jobs');
    else if (other?.kind !== wanted) why.push('two jobs of a kind');
    else if (other.since > c.start) why.push('a job that starts later');
    else if (wanted === 'minijob' && other.pay > mini) why.push('a Minijob above its limit');
    else if (c.kind === 'minijob' && c.status !== 'arbeitnehmer')
      why.push('status next to a main job');
    if (c.kind === 'minijob' && c.pension !== undefined) why.push('pension and two jobs');
  }
  if (c.pension !== undefined && c.pension > c.start) why.push('the pension starts later');
  if (c.waiver === 'ja' || c.waiverPaper !== undefined) why.push('waiver');
  if (c.ragAnswer === 'unbekannt') why.push('Regelaltersgrenze not known');
  // Not free yet in the month it is reached, but the question is asked for the first day.
  const answered = c.ragAnswer === 'ja' || (c.ragAnswer === undefined && ragDay(c.born) <= c.start);
  if (c.pension === undefined && answered) why.push('Regelaltersgrenze without the pension');
  if (c.pension === undefined && c.ragAnswer === 'nein' && ragDay(c.born) <= c.start)
    why.push('reached, but denied');
  if (c.health === 'keine') why.push('not insured');
  if (['sonstiges', 'selbstaendig'].includes(c.status)) why.push('status');
  if (c.versorgungswerk === true) why.push('Versorgungswerk');
  if (c.exemption === 'schonBefreit') why.push('exempt in another Minijob');
  if (ruleOfThreeMonths(c)) why.push('at most three months');

  const all = (test: (pay: Pay) => boolean) => pays.every(test);
  const none = (test: (pay: Pay) => boolean) => !pays.some(test);
  const low = (pay: Pay) => within(pay, mini);
  const over = (pay: Pay) => yearly(pay) > (c.stock === 'ja' ? jaegStock : jaeg);
  let open = !all(low) && !none(low);
  if (c.kind === 'minijob') {
    if (c.exemption !== 'ja' && c.exemptionPaper !== undefined) open = true;
    if (none(low)) why.push('„Minijob“ above the limit');
    const late =
      c.exemptionPaper !== undefined && c.exemptionPaper.slice(0, 7) > c.start.slice(0, 7);
    if (late && all(low)) why.push('late request');
    return { why, open };
  }
  if (all(low)) why.push('„feste Stelle“ with the pay of a Minijob');
  if (!all(over) && !none(over)) open = true;
  if (c.health === 'privat' && c.stock !== 'nein' && c.stock !== 'ja') open = true;
  if (c.arbeitslosengeld === true) {
    if (weeklyHours(c) < 15) why.push('under 15 hours next to Arbeitslosengeld');
    if (c.change) why.push('a change next to Arbeitslosengeld');
  }
  if (all(over)) {
    if (c.change) why.push('above the JAEG by a change');
    if (c.status === 'schulende') why.push('above the JAEG straight from school');
    if (c.pension !== undefined) why.push('above the JAEG with a pension');
  }
  if (none(over) && c.health === 'privat') why.push('private below the JAEG');
  if (c.pension !== undefined && c.health === 'privat') why.push('private with a pension');
  return { why, open };
}

/** Answers that do not fit the pay or each other: which one is wrong nobody knows. */
const misfits = (c: Case, pays: Pay[]) => {
  const { jaeg, jaegStock } = valuesOfYear(c);
  const limit = c.health === 'privat' && c.stock === 'ja' ? jaegStock : jaeg;
  // A request the person denies, or was never asked about.
  if (c.exemption !== 'ja' && c.exemptionPaper !== undefined) return true;
  return pays.some((pay) => yearly(pay) > limit !== c.overLimit);
};
/** Answers about the Regelaltersgrenze that cannot both be true. */
const contradicts = (c: Case) =>
  c.ragAnswer !== undefined &&
  c.ragAnswer !== 'unbekannt' &&
  (c.ragAnswer === 'ja') !== ragDay(c.born) <= c.start;

/** What the check hints about the limits state of the pay; each names itself in the form. */
function falseHintsFor(c: Case, pays: Pay[]): string[] {
  const { mini } = valuesOfYear(c);
  const low = pays.every((pay) => within(pay, mini));
  const high = !pays.some((pay) => within(pay, mini));
  const belowMidi = pays.every((pay) => within(pay, MIDI));
  return [
    ...(low ? ['minijobUeberGrenze', 'minijobAnspruchUeberGrenze'] : []),
    ...(low || belowMidi ? ['entgeltAnspruchUeberUebergangsbereich'] : []),
    ...(high ? ['svpflichtigUnterGrenze', 'weitereBezuegeImMinijob'] : []),
    ...(fewDays(c) ? [] : ['arbeitstageNichtBekannt']),
    ...(c.fullTime ? ['vollzeitWenigStunden'] : ['teilzeitVieleStunden']),
  ];
}

/**
 * A fixed pay runs from the start of the contract (§ 7 Abs. 1 SGB IV). The app reckons from the first working
 * day; where the contract begins in an earlier month and the month decides, a hint has to say so.
 */
function toldOfContract(c: Case): RegExp[] {
  if (c.contractBefore === undefined || c.wage !== undefined || c.flat !== undefined) return [];
  const earlier = { ...c, start: addMonths(c.start, 0, -c.contractBefore) };
  const exempt = (one: Case) => c.kind === 'minijob' && miniRv(one).join() === '5';
  return [
    ...(exempt(c) && !exempt(earlier) && !reached(c)
      ? [/Vertragsbeginn.*Befreiung von der Rentenversicherung/]
      : []),
    ...(reached(c) !== reached(earlier) ? [/Vertragsbeginn.*Regelaltersgrenze/] : []),
  ];
}

export function judge(c: Case): Verdict {
  const readings = new Set(lawfulPays(c).flatMap((pay) => keysAt(c, pay)));
  if (contradicts(c)) {
    const other = { ...c, born: c.ragAnswer === 'ja' ? '1950-01-02' : '1970-01-02' };
    for (const key of lawfulPays(c).flatMap((pay) => keysAt(other, pay))) readings.add(key);
  }
  if (c.kind === 'svpflichtig' && fewDays(c)) readings.add('110 0000 0');
  const thinkable = thinkablePays(c);
  const { why, open } = rareFor(c, thinkable);
  const any = new Set([...readings, ...thinkable.flatMap((pay) => keysAt(c, pay))]);
  return {
    readings: [...readings],
    common: why.length > 0 ? false : open || contradicts(c) ? undefined : true,
    why,
    // „sozialversicherungspflichtig“ with the pay of a Minijob: perhaps it is one, and both count together.
    toldAs: [
      ...toldOfContract(c),
      ...(c.kind === 'minijob' &&
      running(c).some((job) => job.kind === 'svpflichtig' && job.pay <= valuesOfYear(c).mini)
        ? [/Minijobs zusammengerechnet.*Art.* der anderen Beschäftigungen/]
        : []),
    ],
    falseHints: falseHintsFor(c, thinkable),
    settled: any.size === 1 && !contradicts(c) && !misfits(c, thinkable),
  };
}
