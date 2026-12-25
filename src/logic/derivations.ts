// Proposals derived from the answers of all roles (Tobias 2026-10-30): the Personengruppe and the
// Beitragsgruppen. A derivation is a rule table in the form definition; the first rule whose
// condition and named test hold gives the value and its reason. Only a proposal for the recipient
// — never sealed, never decided by the app. A special case (exclusion) gives none at all.
import { formatGermanDate, isIsoDate } from './dates';
import { fieldLabel } from './form';
import {
  activeExclusions,
  claimAsPay,
  describeHint,
  IN_HINTS,
  OTHER_READINGS,
  otherWorkingDays,
  ownersOf,
  rolesOf,
  ruleHolds,
  shorterThanAYear,
  taxedBav,
  TOGETHER_NOTE,
  unstatedSubsidy,
  valuesOf,
  vwlAsPay,
  withBav,
  WITHOUT_BAV_NOTE,
  type JobsKept,
  type PayReading,
  type Reading,
} from './hints';
import type { Derivation, DerivationRule, FormDefinition, Questionnaire } from './model';

export type DerivationStatus = 'proposed' | 'incomplete' | 'excluded' | 'none';

export interface DerivationResult {
  id: string;
  label: string;
  status: DerivationStatus;
  /** Only when proposed; a date as stored (YYYY-MM-DD), shown in German by `proposalLine`. */
  value?: string;
  reason: string;
  /** The proposal needs a closer look. */
  check: boolean;
  /** Facts behind it, e.g. the Minijob limit of the year. */
  detail: string[];
  source?: string;
}

/** A proposed value as people read it: a date in German. */
export function shownValue(value: string): string {
  return isIsoDate(value) ? formatGermanDate(value) : value;
}

/** A proposal as the Kanzlei reads it — on its screen and on the check sheet of the PDF. */
export function proposalLine(proposal: DerivationResult): string {
  const value = proposal.value === undefined ? '–' : shownValue(proposal.value);
  return (
    `${proposal.label}: ${value} – ${[proposal.reason, ...proposal.detail].join(' ')}` +
    (proposal.check && proposal.status === 'proposed' ? ' Bitte prüfen.' : '')
  );
}

/** A rule without a value of its own: the value comes from a later rule, to be checked for this reason. */
export const onlyDoubts = (rule: DerivationRule) =>
  rule.value === undefined && rule.valueFrom === undefined;

const days = (dates: readonly string[]) =>
  [...new Set(dates)]
    .sort()
    .map((date) => formatGermanDate(date))
    .join(', ');
/** Said where other jobs that start after this one, or end before it, would change the value. */
const LATER_JOBS_NOTE = (from: readonly string[], value: string) =>
  `Nicht mitgerechnet, was erst nach dem Beginn dieser Beschäftigung hinzukommt (andere Beschäftigung ab ${days(from)}); mit ihr ergibt sich ab dann „${value}“ – bitte prüfen.`;
const ENDED_JOBS_NOTE = (until: readonly string[], value: string) =>
  `Nicht mitgerechnet, was vor dem Beginn dieser Beschäftigung endet (andere Beschäftigung bis ${days(until)}; mit ihr wäre es „${value}“): Zusammengerechnet werden nur gleichzeitige Beschäftigungen (§ 8 Abs. 2 SGB IV).`;

function result(
  derivation: Derivation,
  status: DerivationStatus,
  reason: string,
  more: Partial<Pick<DerivationResult, 'value' | 'check' | 'detail'>> = {},
): DerivationResult {
  return {
    id: derivation.id,
    label: derivation.label,
    status,
    reason,
    check: more.check ?? status !== 'proposed',
    detail: more.detail ?? [],
    ...(more.value === undefined ? {} : { value: more.value }),
    ...(derivation.source === undefined ? {} : { source: derivation.source }),
  };
}

export function derive(
  questionnaire: Questionnaire,
  definition: FormDefinition,
): DerivationResult[] {
  const derivations = definition.derivations ?? [];
  if (derivations.length === 0) return [];
  const excluded = activeExclusions(questionnaire, definition);
  // The proposal is for the first day: other jobs that do not run on it are left out and compared.
  const values = valuesOf(questionnaire, definition, { ended: false, later: false });
  const { ended, later } = values.notAtStart();
  const owners = ownersOf(definition);
  const filled = withBav(definition, values);
  const term = shorterThanAYear(definition, values);
  const taxed = taxedBav(definition, values);
  const vwl = vwlAsPay(values);
  const workingDays = otherWorkingDays(definition, values);
  const claim = claimAsPay(definition, values);
  const unstated = unstatedSubsidy(definition, values);
  // The claim first: the others come on top of the pay.
  const morePay = [claim, unstated, term, taxed, vwl].flatMap((reading) => reading ?? []);
  const evaluate = (derivation: Derivation): DerivationResult => {
    if (excluded.length > 0) {
      return result(derivation, 'excluded', 'Sonderfall – bitte selbst beurteilen.', {
        detail: excluded.map((e) => e.message),
      });
    }
    const rules = derivation.rules ?? [];
    const roles = new Set(rules.flatMap((rule) => [...rolesOf(rule, owners)]));
    const missing = definition.roles.filter(
      (role) => roles.has(role.id) && (questionnaire.parts[role.id] ?? []).length === 0,
    );
    if (missing.length > 0) {
      return result(
        derivation,
        'incomplete',
        `Es fehlt noch der Teil ${missing.map((role) => `„${role.label}“`).join(' und ')}.`,
      );
    }
    const first = (read?: Reading, from = values) => {
      const doubts: { rule: DerivationRule; detail: string[] }[] = [];
      for (const rule of rules) {
        const outcome = ruleHolds(rule, from, read);
        if (!outcome.holds) continue;
        if (onlyDoubts(rule)) {
          doubts.push({ rule, detail: outcome.detail });
          continue;
        }
        const value =
          rule.valueFrom === undefined ? rule.value : (from.valueOf(rule.valueFrom) ?? undefined);
        if (typeof value === 'string') return { rule, outcome, value, doubts };
      }
      return undefined;
    };
    const found = first();
    if (!found) return result(derivation, 'none', 'Keine Regel passt – bitte selbst bestimmen.');
    const { rule, outcome, value, doubts } = found;
    // The doubt of an earlier rule that just does not hold counts as well, but only where it decides:
    // the bAV contract without a stated subsidy read as the employer's, or the employer's part kept
    // out of the 4 %, gives another value (audit 2026-12-23, at the JAEG). So does „Weiß ich nicht“
    // to the insurance on 31.12.2002.
    // A frozen form version may leave the bAV out of a pay test: then the value with it is compared.
    // The same for a term of less than a year, which no pay test gets (audit 2026-12-24).
    const complete = first(filled)?.value;
    const inTerm = term && first((types, args) => term.read(types, filled(types, args)))?.value;
    // A bAV that is pay in a further job for the wage tax (audit 2026-12-25).
    const withTaxed =
      taxed && first((types, args) => taxed.read(types, filled(types, args)))?.value;
    const withVwl = vwl && first((types, args) => vwl.read(types, filled(types, args)))?.value;
    const withClaim =
      claim && first((types, args) => claim.read(types, filled(types, args)))?.value;
    const withSubsidy =
      unstated && first((types, args) => unstated.read(types, filled(types, args)))?.value;
    // Each may stay within a limit that they exceed together (audit 2026-12-25).
    const allOf = (readings: readonly PayReading[]) =>
      first((types, args) =>
        readings.reduce((read, more) => more.read(types, read), filled(types, args)),
      )?.value;
    const alone = new Map([
      [claim, withClaim],
      [unstated, withSubsidy],
      [term, inTerm],
      [taxed, withTaxed],
      [vwl, withVwl],
    ]);
    const needed = (readings: readonly PayReading[], together: string) => {
      const some = readings.filter((one) => allOf(readings.filter((r) => r !== one)) !== together);
      return some.length > 0 ? some : readings;
    };
    // Those that change nothing alone are joined for themselves as well: where another one is told and
    // settled, they may still pass the limit together.
    const quiet = morePay.filter((reading) => alone.get(reading) === complete);
    const together = [morePay, quiet]
      .map((readings) => {
        const joint = readings.length < 2 ? undefined : allOf(readings);
        return joint === undefined ||
          joint === complete ||
          readings.some((reading) => alone.get(reading) === joint)
          ? undefined
          : TOGETHER_NOTE(needed(readings, joint), shownValue(joint));
      })
      .find((note) => note !== undefined);
    // The stated working days against the agreed working time, and unknown ones (audit 2026-12-25). A rule may
    // name the doubt already.
    const otherDays = doubts.some((doubt) => doubt.rule.test?.fn === 'kurzfristigNachArbeitstagen')
      ? []
      : workingDays.flatMap(({ read, note }) => {
          const other = first((types, args) => read(types, filled(types, args)))?.value;
          return other === undefined || other === complete ? [] : [{ other, note }];
        });
    const jobsKept = (kept: JobsKept, dates: readonly string[]) =>
      dates.length === 0
        ? undefined
        : first(undefined, valuesOf(questionnaire, definition, kept))?.value;
    const withLater = jobsKept({ ended: false, later: true }, later);
    const withEnded = jobsKept({ ended: true, later: false }, ended);
    const notes = [
      ...doubts.flatMap((doubt) => [doubt.rule.reason, ...doubt.detail]),
      ...(complete === value ? [] : [WITHOUT_BAV_NOTE]),
      ...OTHER_READINGS.filter(
        ({ read }) => first((types, args) => read(types, filled(types, args)))?.value !== complete,
      ).map(({ note }) => note),
      ...(term === undefined || inTerm === undefined || inTerm === complete
        ? []
        : [term.note(shownValue(inTerm))]),
      ...(taxed === undefined || withTaxed === undefined || withTaxed === complete
        ? []
        : [taxed.note(shownValue(withTaxed))]),
      ...(vwl === undefined || withVwl === undefined || withVwl === complete
        ? []
        : [vwl.note(shownValue(withVwl))]),
      ...(claim === undefined || claim.told || withClaim === undefined || withClaim === complete
        ? []
        : [claim.note(shownValue(withClaim))]),
      ...otherDays
        .filter(({ other }, i) => otherDays.findIndex((one) => one.other === other) === i)
        .map(({ other, note }) => note(shownValue(other))),
      ...(together === undefined ? [] : [together]),
      ...(withLater === undefined || withLater === value
        ? []
        : [LATER_JOBS_NOTE(later, shownValue(withLater))]),
    ];
    return result(derivation, 'proposed', rule.reason, {
      value,
      check: rule.check === true || outcome.uncertain || notes.length > 0,
      detail: [
        ...outcome.detail,
        ...notes.filter((note) => !outcome.detail.includes(note)),
        ...(withEnded === undefined || withEnded === value
          ? []
          : [ENDED_JOBS_NOTE(ended, shownValue(withEnded))]),
      ],
    });
  };
  // Several joined proposals may name the same table; it is evaluated once (audit 2026-12-24).
  const evaluated = new Map<Derivation, DerivationResult>();
  const single = (derivation: Derivation): DerivationResult => {
    const known = evaluated.get(derivation) ?? evaluate(derivation);
    evaluated.set(derivation, known);
    return known;
  };
  const byId = new Map(derivations.map((derivation) => [derivation.id, derivation]));
  // A joined proposal: every part must give a value; the parts' reasons become its facts.
  const joined = (derivation: Derivation, parts: readonly string[]): DerivationResult => {
    const results = parts.flatMap((id) => {
      const part = byId.get(id);
      return part ? [single(part)] : [];
    });
    const open = results.find((part) => part.status !== 'proposed');
    if (open) {
      return result(derivation, open.status, `${open.label}: ${open.reason}`, {
        detail: open.detail,
      });
    }
    return result(derivation, 'proposed', results.map((part) => part.label).join(' · '), {
      value: results.map((part) => part.value ?? '').join(''),
      check: results.some((part) => part.check),
      detail: results.flatMap((part) => [
        `${part.label} ${part.value === undefined ? '' : shownValue(part.value)}: ${part.reason}${part.check ? ' (prüfen)' : ''}`,
        ...part.detail,
      ]),
    });
  };
  const partIds = new Set(derivations.flatMap((derivation) => derivation.parts ?? []));
  return derivations
    .filter((derivation) => !partIds.has(derivation.id))
    .map((derivation) =>
      derivation.parts ? joined(derivation, derivation.parts) : single(derivation),
    );
}

/** Said once above the proposals of a case that is none of the form's common ones. */
export const RARE_CASE = 'Seltene Fallkonstellation – prüfen';

/**
 * Whether the questionnaire is none of the common cases its form names (`CommonCases`), judged like a
 * check hint: another job that starts later still counts. A case whose test is not sure does not count
 * as common. Only an addition to complete proposals: false while one is excluded or lacks a part.
 */
export function isRareCase(
  questionnaire: Questionnaire,
  definition: FormDefinition,
  proposals: readonly DerivationResult[],
): boolean {
  const { commonCases } = definition;
  if (
    !commonCases ||
    !proposals.some(({ status }) => status === 'proposed') ||
    proposals.some(({ status }) => status === 'excluded' || status === 'incomplete')
  ) {
    return false;
  }
  const values = valuesOf(questionnaire, definition, IN_HINTS);
  const common = commonCases.cases.some((entry) => {
    const { holds, uncertain } = ruleHolds(entry, values);
    return holds && !uncertain;
  });
  return !common || (commonCases.except ?? []).some((entry) => ruleHolds(entry, values).holds);
}

/** One rule as people read it (catalogue, report on the effect of the answers). */
export function describeRule(rule: DerivationRule, definition: FormDefinition): string {
  const when =
    rule.when || rule.test
      ? describeHint({ id: 'rule', message: rule.reason, ...rule }, definition)
      : 'sonst';
  if (onlyDoubts(rule)) {
    return `nur prüfen, den Wert gibt eine der nächsten Regeln: ${when} – ${rule.reason}`;
  }
  const from = rule.valueFrom === undefined ? '' : fieldLabel(definition, rule.valueFrom);
  const value = rule.value ?? `Angabe „${from}“`;
  return `${value}: ${when} – ${rule.reason}${rule.check ? ' (prüfen)' : ''}`;
}
