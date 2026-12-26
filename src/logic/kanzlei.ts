// The Kanzlei station (step 9): many files in, grouped and merged by the rules of merge.ts. The
// human decisions (link two questionnaires, choose a version) live in the inbox and can be
// withdrawn; the app never takes them itself. Every merged questionnaire gets a receipt per file it
// came from — when the file was read here and which of its sealed parts went in — so the parts are
// "bestätigt" (level 2) by the Kanzlei. Pure: files arrive decoded, with their arrival time, from
// the io layer.
import { namesContradiction } from './contradictingHints';
import type { FormOrigin } from './dataPackage';
import { roleLabel } from './form';
import { registryOf, type FormRegistry, type RegisteredForm } from './formRegistry';
import { canonicalize } from './jcs';
import { mergeSources, type MergeGroup, type MergeResult } from './merge';
import { mergeHashOf } from './mergeRecord';
import type { FormDefinition, MergeDecision, Questionnaire, RoleId, Sha256Hex } from './model';
import { addReceipt, latestSealed, TRANSITION_MESSAGES } from './questionnaire';
import { formatLocalDateTime } from './time';

export const KANZLEI_STATION = 'Kanzlei';

export interface InboxFile {
  name: string;
  fileSha256: Sha256Hex;
  questionnaire: Questionnaire;
  form: RegisteredForm;
  origin: FormOrigin;
  received: { local: string; utc: string; timeZone: string };
}

export interface Inbox {
  files: readonly InboxFile[];
  decisions: readonly MergeDecision[];
  /**
   * The files each version choice was made among: a version only a later file brings is asked about
   * again (audit 2026-12-24).
   */
  compared: readonly { decision: MergeDecision; files: readonly Sha256Hex[] }[];
}

export const EMPTY_INBOX: Inbox = { files: [], decisions: [], compared: [] };

/** The same file (same SHA-256) is taken once; the caller says so. */
export function addToInbox(inbox: Inbox, file: InboxFile): { inbox: Inbox; duplicate: boolean } {
  if (inbox.files.some((f) => f.fileSha256 === file.fileSha256)) return { inbox, duplicate: true };
  return { inbox: { ...inbox, files: [...inbox.files, file] }, duplicate: false };
}

/** Removes a file; decisions about questionnaires no file carries any more go with it. */
export function removeFromInbox(inbox: Inbox, fileSha256: Sha256Hex): Inbox {
  const files = inbox.files.filter((f) => f.fileSha256 !== fileSha256);
  const ids = new Set(
    files.flatMap((f) => [
      f.questionnaire.questionnaireId,
      ...(f.questionnaire.mergeRecord?.sources.map((s) => s.questionnaireId) ?? []),
    ]),
  );
  const decisions = inbox.decisions.filter((d) =>
    d.kind === 'link'
      ? d.questionnaireIds.filter((id) => ids.has(id)).length >= 2
      : ids.has(d.questionnaireId),
  );
  return withDecisions({ ...inbox, files }, decisions);
}

const sameDecision = (a: MergeDecision, b: MergeDecision) => canonicalize(a) === canonicalize(b);

/** The inbox with these decisions; what a dropped one was made among goes with it. */
function withDecisions(inbox: Inbox, decisions: readonly MergeDecision[]): Inbox {
  const compared = inbox.compared.filter((c) => decisions.some((d) => sameDecision(d, c.decision)));
  return { ...inbox, decisions, compared };
}

/** A version choice with the id of a questionnaire of the group whose file holds that version. */
function atItsQuestionnaire(
  inbox: Inbox,
  decision: MergeDecision,
  group: readonly string[],
): MergeDecision {
  if (decision.kind !== 'chooseVersion') return decision;
  const { role, contentHash } = decision;
  const holders = inbox.files
    .map((file) => file.questionnaire)
    .filter((q) => (q.parts[role] ?? []).some((part) => part.seal?.contentHash === contentHash))
    .map((q) => q.questionnaireId)
    .filter((id) => group.includes(id));
  const [first = decision.questionnaireId] = holders;
  return holders.includes(decision.questionnaireId)
    ? decision
    : { ...decision, questionnaireId: first };
}

/**
 * Records a human decision; a new version choice replaces an earlier one for the same role — in
 * every questionnaire of `group` (the ids the choice is made for, e.g. a joined group's
 * `sourceIds`), so choices made before questionnaires were joined do not compete with it. The files
 * of the group are recorded with it: the choice settles only their versions. It is kept under the
 * questionnaire that holds the version, so it stays there when a joining is taken back (audit
 * 2026-12-25).
 */
export function decide(
  inbox: Inbox,
  made: MergeDecision,
  group: readonly string[] = made.kind === 'chooseVersion' ? [made.questionnaireId] : [],
): Inbox {
  const decision = atItsQuestionnaire(inbox, made, group);
  const others = inbox.decisions.filter(
    (d) =>
      !sameDecision(d, decision) &&
      !(
        decision.kind === 'chooseVersion' &&
        d.kind === 'chooseVersion' &&
        (d.questionnaireId === decision.questionnaireId || group.includes(d.questionnaireId)) &&
        d.role === decision.role
      ),
  );
  const kept = withDecisions(inbox, others);
  if (decision.kind !== 'chooseVersion') return { ...kept, decisions: [...others, decision] };
  const files = inbox.files
    .filter((file) => group.includes(file.questionnaire.questionnaireId))
    .map((file) => file.fileSha256);
  return {
    ...kept,
    decisions: [...others, decision],
    compared: [...kept.compared, { decision, files }],
  };
}

export function withdraw(inbox: Inbox, decision: MergeDecision): Inbox {
  return withDecisions(
    inbox,
    inbox.decisions.filter((d) => !sameDecision(d, decision)),
  );
}

/** Published forms plus the forms files only describe themselves — for labels, rules and gaps. */
export function inboxRegistry(published: FormRegistry, inbox: Inbox): FormRegistry {
  const forms = new Map(published.forms.map((form) => [form.definitionHash, form]));
  for (const file of inbox.files) {
    if (!forms.has(file.form.definitionHash)) forms.set(file.form.definitionHash, file.form);
  }
  return registryOf([...forms.values()]);
}

export function mergeInbox(inbox: Inbox, published: FormRegistry): MergeResult {
  return mergeSources(
    inbox.files.map((file) => ({
      questionnaire: file.questionnaire,
      fileSha256: file.fileSha256,
    })),
    {
      registry: inboxRegistry(published, inbox),
      decisions: inbox.decisions,
      comparedFiles: (decision) =>
        inbox.compared.find((c) => sameDecision(c.decision, decision))?.files,
    },
  );
}

/** The files a group was built from, in the order they arrived. */
export function filesOfGroup(group: MergeGroup, inbox: Inbox): InboxFile[] {
  return inbox.files
    .filter((file) => group.sourceIds.includes(file.questionnaire.questionnaireId))
    .sort((a, b) =>
      a.received.utc === b.received.utc
        ? a.fileSha256 < b.fileSha256
          ? -1
          : 1
        : a.received.utc < b.received.utc
          ? -1
          : 1,
    );
}

/**
 * The human decisions that concern a group: a link naming one of its questionnaires, a choice in one —
 * not while the role's versions are asked about (again): then no choice holds, a new one replaces it.
 */
export function decisionsOfGroup(group: MergeGroup, inbox: Inbox): MergeDecision[] {
  return inbox.decisions.filter((d) =>
    d.kind === 'link'
      ? d.questionnaireIds.some((id) => group.sourceIds.includes(id))
      : group.sourceIds.includes(d.questionnaireId) &&
        !group.conflicts.some((c) => c.code === 'versionConflict' && c.role === d.role),
  );
}

/** What the Kanzlei typed per group of questionnaires (`MergeGroup.sourceIds`). */
export type TypedPerGroup<T> = Readonly<Record<string, T>>;

type Joined = Pick<MergeGroup, 'sourceIds'>;

const ID_SEPARATOR = '|';
const groupKey = ({ sourceIds }: Joined) => sourceIds.join(ID_SEPARATOR);

/** What was typed for a group; it leaves alone what was typed for its questionnaires before. */
export function withTyped<T>(
  typed: TypedPerGroup<T> | undefined,
  group: Joined,
  value: T,
): TypedPerGroup<T> {
  return { ...typed, [groupKey(group)]: value };
}

/**
 * What was typed for exactly this group. Questionnaires just joined go on with what was typed for the
 * most of them; taken apart again, each has what was typed for it alone (audit 2026-12-25).
 */
export function typedForGroup<T>(
  typed: TypedPerGroup<T> | undefined,
  group: Joined,
): T | undefined {
  const within = Object.entries(typed ?? {})
    .map(([key, value]) => ({ ids: key.split(ID_SEPARATOR), value }))
    .filter(({ ids }) => ids.every((id) => group.sourceIds.includes(id)))
    .sort((a, b) => b.ids.length - a.ids.length);
  return within[0]?.value;
}

/**
 * A decision as the Kanzlei reads it under „Ihre Entscheidungen“; `definition`: the form of `group`.
 * „Es gilt“ only of the version in force: a newer one may build on the chosen one (audit 2026-12-26).
 */
export function describeDecision(
  decision: MergeDecision,
  definition: FormDefinition | undefined,
  inbox: Inbox,
  group: Pick<MergeGroup, 'questionnaire'>,
): string {
  if (decision.kind === 'link') {
    return `Zusammengeführt: Fragebogen ${decision.questionnaireIds.map((id) => id.slice(0, 8)).join(' und ')}.`;
  }
  const role = definition ? roleLabel(definition, decision.role) : decision.role;
  const from = inbox.files.flatMap((file) =>
    (file.questionnaire.parts[decision.role] ?? [])
      .filter((part) => part.seal?.contentHash === decision.contentHash)
      .map((part) => ({ file: file.name, signed: part.seal?.payload.systemNote.signedAtLocal })),
  );
  const chosen = from[0]?.signed;
  if (chosen === undefined) {
    return `${role}: Ausgewählt ist die Fassung ${decision.contentHash.slice(0, 12)} …`;
  }
  const version = `die Fassung vom ${formatLocalDateTime(chosen)} (aus ${from.map((f) => f.file).join(', ')})`;
  const inForce = group.questionnaire && latestSealed(group.questionnaire, decision.role)?.seal;
  if (inForce?.contentHash === decision.contentHash) return `${role}: Es gilt ${version}.`;
  const newer = inForce && formatLocalDateTime(inForce.payload.systemNote.signedAtLocal);
  return newer === undefined
    ? `${role}: Ausgewählt ist ${version}.`
    : `${role}: Ausgewählt ist ${version}; inzwischen gilt die darauf aufbauende Fassung vom ${newer}.`;
}

/**
 * What the Kanzlei reads once nothing is missing; undefined while something is, or while the merge
 * names contradictions itself. Without contradictions only where no check hint names one either: a
 * differing place of work stood right above the sentence (audit 2026-12-26).
 */
export function completeText(
  group: Pick<MergeGroup, 'questionnaire' | 'gaps' | 'contradictions' | 'hints'>,
): { text: string; toClarify: boolean } | undefined {
  const { questionnaire, gaps, contradictions, hints } = group;
  if (!questionnaire || gaps.length > 0 || contradictions.length > 0) return undefined;
  return hints.some(namesContradiction)
    ? { text: 'Vollständig. Bitte noch die Prüfhinweise klären.', toClarify: true }
    : { text: 'Vollständig und ohne Widersprüche.', toClarify: false };
}

/**
 * A file's name as a receipt takes it: composed characters (a Mac writes „ü“ as u and a combining
 * diaeresis) and well-formed text. It is only a label; the SHA-256 identifies the file.
 */
function recordedName(name: string): string {
  return name.replace(/\p{Surrogate}/gu, '\u{FFFD}').normalize('NFC');
}

/**
 * The merged questionnaire with a Kanzlei receipt for every file it came from: arrival time and the
 * file's sealed parts that went into the result. A part already received by the Kanzlei (an earlier
 * receipt, or the same part in an earlier file) is not recorded twice, so a merged file read again
 * adds nothing. The merge hash is renewed, because it covers the receipts. A receipt the
 * questionnaire refuses is returned with its reason, never dropped silently.
 */
export function withKanzleiReceipts(
  group: MergeGroup,
  inbox: Inbox,
  appVersion: string,
): { questionnaire: Questionnaire; refused: { fileName: string; reason: string }[] } | undefined {
  let q = group.questionnaire;
  if (!q) return undefined;
  const refused: { fileName: string; reason: string }[] = [];
  // A file counts for a part only with a copy identical to the one that went in: an altered copy
  // keeps the seal's hash, so the hash alone credited it (audit 2026-11-14).
  const kept = new Map<Sha256Hex, { role: RoleId; text: string }>();
  for (const [role, parts] of Object.entries(q.parts)) {
    for (const part of parts) {
      if (part.seal) kept.set(part.seal.contentHash, { role, text: canonicalize(part) });
    }
  }
  const covered = new Set(
    q.receipts
      .filter((r) => r.station === KANZLEI_STATION)
      .flatMap((r) => r.parts.map((p) => p.contentHash)),
  );
  for (const file of filesOfGroup(group, inbox)) {
    const parts = Object.values(file.questionnaire.parts)
      .flat()
      .flatMap((part) => {
        const hash = part.seal?.contentHash;
        const went = hash === undefined ? undefined : kept.get(hash);
        return hash === undefined ||
          went === undefined ||
          covered.has(hash) ||
          canonicalize(part) !== went.text
          ? []
          : [{ role: went.role, contentHash: hash }];
      });
    if (parts.length === 0) continue;
    const result = addReceipt(q, {
      station: KANZLEI_STATION,
      receivedAtLocal: file.received.local,
      receivedAtUtc: file.received.utc,
      timeZone: file.received.timeZone,
      source: 'app',
      fileName: recordedName(file.name),
      fileSha256: file.fileSha256,
      parts,
      appVersion,
    });
    if (!result.ok) {
      refused.push({
        fileName: file.name,
        reason: [TRANSITION_MESSAGES[result.code], ...result.detail].join(' '),
      });
      continue;
    }
    q = result.questionnaire;
    parts.forEach((p) => covered.add(p.contentHash));
  }
  return { questionnaire: q.mergeRecord ? { ...q, mergeHash: mergeHashOf(q) } : q, refused };
}
