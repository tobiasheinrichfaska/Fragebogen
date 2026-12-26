// Joining questionnaires begun apart by hand (audit 2026-12-26). The app itself proposes a pair only
// when all match keys agree (merge.ts); a second first name or a typing error kept the two halves of
// one person apart for good, and nothing said that the missing part lay in the inbox. So a group that
// lacks a part names every other one that holds it: who it is about, what agrees, what differs. The
// decision stays the human's (`link`); once joined, the form's consistency rules name what differs.
import { answerComparison } from './consistency';
import { EMPTY_VALUE, quotedValue } from './display';
import { fieldsById, roleLabel } from './form';
import type { FormRegistry } from './formRegistry';
import { firstNamed, shortened, shortLabel } from './issues';
import { filesOfGroup, type Inbox } from './kanzlei';
import {
  compareMatchKeys,
  sharesRole,
  type ComparedKey,
  type Filled,
  type KeyAnswer,
  type MergeGroup,
  type MergeResult,
} from './merge';
import type { FieldDefinition, FieldId, FormDefinition, RoleId } from './model';
import type { BlockerCode } from './requirements';

/** Another questionnaire of the inbox that holds a part the group lacks. */
export interface JoinCandidate {
  questionnaireId: string;
  /** Who it is about, by its answers in the match keys; '' where it has none. */
  who: string;
  /** Labels of the missing parts it holds. */
  parts: string[];
  files: string[];
  /** Labels of the match keys that agree. */
  agreeing: string[];
  /** The others with both answers, the group's own first: „Vornamen verschieden: Erika / Erika Maria“. */
  differing: string[];
  /** Why the two cannot be joined and what to do instead; absent: a human may join them. */
  obstacle?: string;
}

export interface JoinOffer {
  /** Those agreeing in at least one match key, the closest first. */
  near: JoinCandidate[];
  /** Those agreeing in none. */
  others: JoinCandidate[];
  /** How many more there are than are named here. */
  more: number;
}

/** How many questionnaires a group names. */
const MAX_CANDIDATES = 50;
/** How many match keys a line names; the published forms have one or two. */
const MAX_KEYS_NAMED = 5;
/** How much of an answer a line repeats: enough for a name. */
const MAX_ANSWER_LENGTH = 100;

/** The gaps that say that the part of a role is missing. */
const PART_MISSING: ReadonlySet<BlockerCode> = new Set([
  'roleMissing',
  'guardianMissing',
  'conditionalRoleMissing',
]);

interface Station extends Filled {
  group: MergeGroup;
  missing: ReadonlySet<RoleId>;
  fields: ReadonlyMap<FieldId, FieldDefinition>;
}

interface Found {
  other: Station;
  compared: ComparedKey[];
  agreeing: number;
}

/**
 * Per group (by its questionnaireId) that lacks a part the other questionnaires that hold one: of the
 * same form, without a common role. A pair `merged` proposes already is not named again. Those filled
 * in with another version of the form cannot be joined; they are named with the reason where at least
 * one match key agrees.
 */
export function joinOffers(
  merged: MergeResult,
  inbox: Inbox,
  forms: FormRegistry,
): ReadonlyMap<string, JoinOffer> {
  const fieldsOf = new Map<FormDefinition, ReadonlyMap<FieldId, FieldDefinition>>();
  const stations = merged.groups.flatMap((group): Station[] => {
    const { questionnaire } = group;
    const definition = questionnaire && forms.byHash(questionnaire.form.definitionHash)?.definition;
    // A group without any part (only drafts, only altered versions) is no half of anything.
    if (!definition || Object.keys(questionnaire.parts).length === 0) return [];
    const fields = fieldsOf.get(definition) ?? fieldsById(definition);
    fieldsOf.set(definition, fields);
    const missing = group.gaps.flatMap((gap) =>
      PART_MISSING.has(gap.code) && gap.role !== undefined ? [gap.role] : [],
    );
    return [{ group, questionnaire, definition, fields, missing: new Set(missing) }];
  });
  const pair = (a: string, b: string) => [a, b].sort().join('|');
  const proposed = new Set(merged.proposals.map(({ questionnaireIds: [a, b] }) => pair(a, b)));
  const same = answerComparison();
  const offers = new Map<string, JoinOffer>();
  for (const station of stations) {
    const id = station.group.questionnaireId;
    const found = stations.flatMap((other): Found[] => {
      const { questionnaire, definition } = other;
      if (
        questionnaire.form.id !== station.questionnaire.form.id ||
        !Object.keys(questionnaire.parts).some((role) => station.missing.has(role)) ||
        sharesRole(station.questionnaire, questionnaire) ||
        proposed.has(pair(id, other.group.questionnaireId))
      ) {
        return [];
      }
      const compared = compareMatchKeys(station, other, same);
      const agreeing = compared.filter((key) => key.agrees).length;
      return agreeing > 0 || definition === station.definition
        ? [{ other, compared, agreeing }]
        : [];
    });
    if (found.length === 0) continue;
    const named = found
      .map((one) => ({ ...one, who: whoOf(one.other, one.compared) }))
      .sort((a, b) => b.agreeing - a.agreeing || a.who.localeCompare(b.who, 'de'))
      .slice(0, MAX_CANDIDATES);
    const described = (some: typeof named) =>
      some.map((one) => describe(station, one, one.who, inbox));
    offers.set(id, {
      near: described(named.filter((one) => one.agreeing > 0)),
      others: described(named.filter((one) => one.agreeing === 0)),
      more: found.length - named.length,
    });
  }
  return offers;
}

function describe(
  station: Station,
  { other, compared }: Found,
  who: string,
  inbox: Inbox,
): JoinCandidate {
  const parts = Object.keys(other.questionnaire.parts).filter((role) => station.missing.has(role));
  const agreeing = compared.filter((key) => key.agrees);
  // Unanswered in both: nothing to compare.
  const differing = compared.filter(
    ({ agrees, answers }) => !agrees && answers.some((answer) => answer.value !== null),
  );
  return {
    questionnaireId: other.group.questionnaireId,
    who,
    parts: parts.map((role) => shortLabel(roleLabel(other.definition, role))),
    files: firstNamed(filesOfGroup(other.group, inbox).map((file) => file.name)),
    agreeing: firstKeys(agreeing, (key) => shortLabel(key.label)),
    differing: firstKeys(
      differing,
      ({ label, answers: [own, theirs] }) =>
        `${shortLabel(label)} verschieden: ${answerText(station, own)} / ${answerText(other, theirs)}`,
    ),
    ...(other.definition === station.definition ? {} : { obstacle: versionsText(station, other) }),
  };
}

/** The first keys as text; the text of the others is never made (a crafted form brings thousands). */
function firstKeys(keys: readonly ComparedKey[], text: (key: ComparedKey) => string): string[] {
  const more = keys.length - MAX_KEYS_NAMED;
  return [
    ...keys.slice(0, MAX_KEYS_NAMED).map(text),
    ...(more > 0 ? [`… und ${more} weitere`] : []),
  ];
}

const answerText = ({ fields }: Station, { field, value }: KeyAnswer): string => {
  const definition = fields.get(field);
  return definition ? shortened(quotedValue(definition, value), MAX_ANSWER_LENGTH) : EMPTY_VALUE;
};

/** The other one's answers in the match keys, e.g. „Musterfrau, Erika Maria“. */
function whoOf(other: Station, compared: readonly ComparedKey[]): string {
  return compared
    .slice(0, MAX_KEYS_NAMED)
    .flatMap(({ answers: [, theirs] }) =>
      theirs.value === null ? [] : [answerText(other, theirs)],
    )
    .join(', ');
}

function versionsText(station: Station, other: Station): string {
  const [own, theirs] = [station.questionnaire.form.version, other.questionnaire.form.version];
  const versions =
    own === theirs
      ? `mit zwei verschiedenen Ständen der Formularfassung ${own}`
      : `mit verschiedenen Fassungen des Formulars (hier ${own}, dort ${theirs})`;
  return (
    `Die beiden Teile wurden ${versions} ausgefüllt und lassen sich deshalb nicht zusammenführen. ` +
    'Einer davon muss neu ausgefüllt werden: Geben Sie dazu die Datei mit dem anderen Teil weiter; darin wird der fehlende Teil ausgefüllt.'
  );
}
