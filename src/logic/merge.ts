// Merging questionnaires at the Kanzlei (rules decided with the user, 2026-10-29):
// - Every source is verified first; altered versions and open drafts are left out, with a note (one
//   per role and file for drafts). A source whose merge record was altered contributes nothing.
// - Identical versions (same contentHash) from several files are collapsed, with a note. Copies whose
//   seal fits although their answers differ (a value is bound to its seal by 64 bit only, model.ts)
//   are a conflict: the app cannot tell which answers were signed (audit 2026-12-26).
// - Different versions of a role are accepted only as a supersedes chain — the person re-signed at
//   the employer. The newer version wins, with a note naming the changed fields.
// - Anything else (competing versions, a missing predecessor, different form versions) is a
//   conflict. The app never picks: a human decides (`chooseVersion`), and the decision goes into
//   the merge record. A choice carried in a file that was read in settles only the versions of the
//   files that merge knew, the human's own one only those it was made among (`comparedFiles`); a
//   version arriving later is a conflict again (audit 2026-12-24).
// - Questionnaires without a shared id are joined only by a human `link` decision; the app proposes
//   the pairs whose matchKeys all agree. A human may join others too (joining.ts, audit 2026-12-26).
// The result is again a questionnaire, so merging is associative: merging a merged file with
// further files equals merging all original files at once.
import { answerComparison, contradictions, type Contradiction } from './consistency';
import { fieldLabelIn, fieldsById, roleLabel } from './form';
import type { FormRegistry } from './formRegistry';
import { derive, isRareCase, type DerivationResult } from './derivations';
import { checkHints, type HintResult } from './hints';
import { firstNamed, shortLabel } from './issues';
import { canonicalize } from './jcs';
import { linkedQuestionnaireIds, mergeHashOf } from './mergeRecord';
import type {
  FieldId,
  FieldValue,
  FormDefinition,
  MergeDecision,
  Part,
  PartStatus,
  Questionnaire,
  RoleId,
  Sha256Hex,
} from './model';
import { latestSealed } from './questionnaire';
import { FORMAT, FORMAT_VERSION } from './questionnaireFile';
import { completenessGaps, type Blocker } from './requirements';
import { formatLocalDateTime } from './time';
import { findingInShort, verifyQuestionnaire, type PartVerdict, type Verdict } from './verify';

export interface MergeSource {
  questionnaire: Questionnaire;
  /** SHA-256 of the imported file. */
  fileSha256: Sha256Hex;
}

export interface MergeOptions {
  registry: FormRegistry;
  decisions?: readonly MergeDecision[];
  /** The files among which one of `decisions` chose a version; undefined where that is not known. */
  comparedFiles?: (decision: MergeDecision) => readonly Sha256Hex[] | undefined;
}

export type MergeNoteCode =
  | 'invalidExcluded'
  | 'draftIgnored'
  | 'duplicateCollapsed'
  | 'newerVersionWins'
  | 'versionChosen'
  | 'linked';

export const MERGE_NOTE_MESSAGES: Readonly<Record<MergeNoteCode, string>> = {
  invalidExcluded: 'Eine veränderte oder fehlerhafte Fassung wurde nicht übernommen.',
  draftIgnored: 'Ein nicht abgeschlossener Entwurf wurde nicht übernommen.',
  duplicateCollapsed: 'Dieselbe Fassung ist mehrfach eingegangen und wurde einmal übernommen.',
  // Not „unterschrieben“: a role may complete its part without a signature (audit 2026-12-26).
  newerVersionWins: 'Eine neuere Fassung wurde abgeschlossen; sie ersetzt die ältere.',
  versionChosen: 'Von mehreren Fassungen gilt die ausgewählte; die anderen wurden verworfen.',
  linked: 'Fragebögen ohne gemeinsame ID wurden auf Entscheidung zusammengeführt.',
};

export type MergeConflictCode =
  'formMismatch' | 'versionConflict' | 'copiesDiffer' | 'chainIncomplete' | 'choiceInvalid';

export const MERGE_CONFLICT_MESSAGES: Readonly<Record<MergeConflictCode, string>> = {
  formMismatch: 'Unter derselben Fragebogen-ID liegen verschiedene Formularversionen vor.',
  versionConflict:
    'Für dieselbe Rolle liegen verschiedene Fassungen vor, die nicht aufeinander aufbauen. Bitte eine Fassung auswählen.',
  copiesDiffer:
    'Dieselbe Fassung ist mit verschiedenen Angaben eingegangen, und das Siegel passt zu allen. Bitte klären, welche Angaben gelten, und die andere Datei entfernen.',
  chainIncomplete: 'Eine Fassung baut auf einer Vorfassung auf, die nicht vorliegt.',
  choiceInvalid: 'Die ausgewählte Fassung gibt es in dieser Gruppe nicht.',
};

export interface VersionCandidate {
  contentHash: Sha256Hex;
  version: number;
  status: PartStatus;
  signedAtLocal: string;
  /** Files the version came from. */
  sources: Sha256Hex[];
}

/** A field whose value differs between conflicting versions; one value per candidate. */
export interface FieldComparison {
  fieldId: FieldId;
  values: FieldValue[];
}

export interface MergeNote {
  code: MergeNoteCode;
  role?: RoleId;
  detail: readonly string[];
}

export interface MergeConflict {
  code: MergeConflictCode;
  role?: RoleId;
  detail: readonly string[];
  candidates: VersionCandidate[];
  comparison: FieldComparison[];
}

export interface MergeGroup {
  /** Id of the merged questionnaire: the smallest id of the joined questionnaires. */
  questionnaireId: string;
  /** All questionnaire ids joined into this group. */
  sourceIds: string[];
  /** Absent while conflicts remain. */
  questionnaire?: Questionnaire;
  notes: MergeNote[];
  conflicts: MergeConflict[];
  contradictions: Contradiction[];
  /** Check hints of the form for the recipient (informational, see hints.ts). */
  hints: HintResult[];
  /** Proposals such as the Personengruppe (derivations.ts) — never decided by the app. */
  derivations: DerivationResult[];
  /** The case is none of the form's common ones (`isRareCase`): said once above the proposals. */
  rareCase: boolean;
  gaps: Blocker[];
}

export interface LinkProposal {
  questionnaireIds: [string, string];
  /** Labels of the matchKeys that agree. */
  matchKeys: string[];
}

export interface MergeResult {
  groups: MergeGroup[];
  proposals: LinkProposal[];
}

interface Checked {
  source: MergeSource;
  verdict: Verdict;
  /** False when the source's merge record was altered — then it contributes nothing. */
  trusted: boolean;
}

interface Entry {
  part: Part;
  sources: Set<Sha256Hex>;
  /** Copies under the same contentHash with other answers. */
  others: Entry[];
}

const sameAnswers = (a: Part, b: Part) => canonicalize(a.data) === canonicalize(b.data);

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function uniqueSorted<T>(items: readonly T[]): T[] {
  const byKey = new Map(items.map((item) => [canonicalize(item), item]));
  return [...byKey.entries()].sort(([a], [b]) => byText(a, b)).map(([, item]) => item);
}

/** Union-find over questionnaire ids; the root of a set is always its smallest id. */
class IdSets {
  private readonly parent = new Map<string, string>();

  find(id: string): string {
    let root = id;
    for (
      let next = this.parent.get(root);
      next !== undefined && next !== root;
      next = this.parent.get(root)
    ) {
      root = next;
    }
    // Every id on the way points to the root now: a crafted record listing its ids from the largest
    // to the smallest would else build a chain walked anew for each of them (audit 2026-12-24).
    for (let at = id; at !== root;) {
      const next = this.parent.get(at) ?? root;
      this.parent.set(at, root);
      at = next;
    }
    this.parent.set(root, root);
    return root;
  }

  union(a: string, b: string): void {
    const [rootA, rootB] = [this.find(a), this.find(b)];
    if (rootA === rootB) return;
    const [keep, drop] = rootA < rootB ? [rootA, rootB] : [rootB, rootA];
    this.parent.set(drop, keep);
  }
}

export function mergeSources(sources: readonly MergeSource[], options: MergeOptions): MergeResult {
  const { registry } = options;
  const checked: Checked[] = sources.map((source) => {
    const verdict = verifyQuestionnaire(source.questionnaire, { registry });
    return { source, verdict, trusted: !verdict.findings.some((f) => f.code === 'mergeAltered') };
  });
  const fresh = uniqueSorted(options.decisions ?? []);
  const decisions = uniqueSorted([
    ...fresh,
    ...checked.flatMap((c) =>
      c.trusted ? (c.source.questionnaire.mergeRecord?.decisions ?? []) : [],
    ),
  ]);

  const ids = new IdSets();
  for (const { source, trusted } of checked) {
    const own = source.questionnaire.questionnaireId;
    ids.find(own);
    if (trusted) linkedQuestionnaireIds(source.questionnaire).forEach((id) => ids.union(own, id));
  }
  for (const decision of decisions) {
    if (decision.kind !== 'link') continue;
    const [first, ...rest] = decision.questionnaireIds;
    if (first !== undefined) rest.forEach((id) => ids.union(first, id));
  }

  const members = new Map<string, Checked[]>();
  for (const item of checked) {
    const group = ids.find(item.source.questionnaire.questionnaireId);
    members.set(group, [...(members.get(group) ?? []), item]);
  }
  const freshKeys = new Set(fresh.map((d) => canonicalize(d)));
  const isFresh = (d: MergeDecision) => freshKeys.has(canonicalize(d));
  const comparedFor: ComparedFor = (choice, items) => {
    if (!isFresh(choice)) return filesComparedFor(choice, items);
    const files = options.comparedFiles?.(choice);
    return files && new Set(files);
  };
  const groups = [...members.entries()]
    .sort(([a], [b]) => byText(a, b))
    .map(([groupId, items]) => {
      const group = mergeGroup(groupId, items, decisions, isFresh, comparedFor, ids, registry);
      return { ...group, notes: boundedNotes(group.notes) };
    });
  return { groups, proposals: proposeLinks(groups, registry) };
}

/** How many notes of one kind a role gets; a crafted file carries hundreds of versions. */
const MAX_NOTES_PER_ROLE = 20;

/**
 * Per kind and role only the last notes — of a chain the newest versions —, led by one that says how
 * many more there are: every version of a file may bring its own (audit 2026-12-24).
 */
function boundedNotes(notes: readonly MergeNote[]): MergeNote[] {
  const byKind = new Map<string, MergeNote[]>();
  for (const note of notes) {
    const kind = `${note.code}@${note.role ?? ''}`;
    const known = byKind.get(kind);
    if (known) known.push(note);
    else byKind.set(kind, [note]);
  }
  const replaced = new Map<MergeNote, MergeNote[]>();
  for (const ofKind of byKind.values()) {
    const left = ofKind.slice(0, -MAX_NOTES_PER_ROLE);
    left.forEach((note, i) => {
      const more = `${left.length} weitere, hier nicht einzeln genannt`;
      replaced.set(note, i === 0 ? [{ ...note, detail: [...note.detail.slice(0, 1), more] }] : []);
    });
  }
  return notes.flatMap((note) => replaced.get(note) ?? [note]);
}

type VersionChoice = Extract<MergeDecision, { kind: 'chooseVersion' }>;

/** Whether a decision is one of the human's in this merge, not only carried in a merged file. */
type IsFresh = (decision: MergeDecision) => boolean;

/** The files whose versions a choice settles; undefined: every version. */
type ComparedFor = (
  choice: VersionChoice,
  items: readonly Checked[],
) => ReadonlySet<Sha256Hex> | undefined;

/**
 * The version choice that holds for a role (audit 2026-11-14): the human's choices in this merge
 * replace those carried in merged files, and choices that name different versions hold none — the
 * conflict is shown again instead of the app picking one by hash order.
 */
function choiceFor(
  role: RoleId,
  choices: readonly VersionChoice[],
  isFresh: IsFresh,
): VersionChoice | undefined {
  const own = choices.filter((d) => d.role === role);
  // The human's choices rule; differing ones hold none. A choice for a joined group replaces the
  // earlier ones of its members where it is made (kanzlei `decide`), not here: the group takes the
  // smallest id, so a member's earlier choice would look like one for the group (loop 3).
  const made = own.filter(isFresh);
  const ruling = made.length > 0 ? made : own;
  const [first] = ruling;
  return first && ruling.every((d) => d.contentHash === first.contentHash) ? first : undefined;
}

/** The files among which the group's merged files record this choice: only their versions it settles. */
function filesComparedFor(choice: VersionChoice, items: readonly Checked[]): Set<Sha256Hex> {
  const records = items.flatMap(({ source, trusted }) => {
    const record = trusted ? source.questionnaire.mergeRecord : undefined;
    const made = record?.decisions.some(
      (d) =>
        d.kind === 'chooseVersion' &&
        d.role === choice.role &&
        d.contentHash === choice.contentHash,
    );
    return record && made ? [record] : [];
  });
  return new Set(records.flatMap((record) => record.sources.map((s) => s.fileSha256)));
}

/** The files, and each merged file made only of them: it brings no version they did not have. */
function withMergedFiles(
  files: ReadonlySet<Sha256Hex>,
  items: readonly Checked[],
): ReadonlySet<Sha256Hex> {
  const madeOfThem = items.filter(({ source: { questionnaire }, trusted }) => {
    const sources = trusted && !isContinued(questionnaire) && questionnaire.mergeRecord?.sources;
    return sources && sources.every((s) => files.has(s.fileSha256));
  });
  return new Set([...files, ...madeOfThem.map((item) => item.source.fileSha256)]);
}

function mergeGroup(
  groupId: string,
  items: readonly Checked[],
  decisions: readonly MergeDecision[],
  isFresh: IsFresh,
  comparedFor: ComparedFor,
  ids: IdSets,
  registry: FormRegistry,
): MergeGroup {
  const inGroup = (id: string) => ids.find(id) === groupId;
  const relevant = decisions.filter((d) =>
    d.kind === 'link' ? d.questionnaireIds.some(inGroup) : inGroup(d.questionnaireId),
  );
  const choices = relevant.filter((d): d is VersionChoice => d.kind === 'chooseVersion');
  const notes: MergeNote[] = [];
  const conflicts: MergeConflict[] = [];
  const containerIds = uniqueSorted(items.map((item) => item.source.questionnaire.questionnaireId));
  const group: MergeGroup = {
    questionnaireId: groupId,
    // Linked ids of trusted files only: an altered merge record joins nothing (loop 4 of the audit:
    // its ids put other groups' files and choices on this group).
    sourceIds: uniqueSorted([
      ...containerIds,
      ...items.flatMap((item) =>
        item.trusted ? [...linkedQuestionnaireIds(item.source.questionnaire)] : [],
      ),
    ]),
    notes,
    conflicts,
    contradictions: [],
    hints: [],
    derivations: [],
    rareCase: false,
    gaps: [],
  };

  const forms = uniqueSorted(items.map((item) => item.source.questionnaire.form));
  const [form] = forms;
  if (!form || forms.length > 1) {
    conflicts.push({
      code: 'formMismatch',
      detail: forms.map((f) => `${f.id} ${f.version}`),
      candidates: [],
      comparison: [],
    });
    return group;
  }
  const registered = registry.byHash(form.definitionHash);
  const definition = registered?.definition;
  const label = (role: RoleId) => shortLabel(definition ? roleLabel(definition, role) : role);
  if (containerIds.length > 1) notes.push({ code: 'linked', detail: containerIds });

  const versions = collectVersions(items, notes, label);
  const ruling = uniqueSorted(
    // Once per role, not per choice: a file may carry thousands for one role (audit 2026-12-24).
    [...new Set(choices.map((d) => d.role))].flatMap((role) => {
      const holds = choiceFor(role, choices, isFresh);
      // A carried choice whose version is not here (e.g. left out as altered) settles nothing; only
      // the human's own one is reported (audit 2026-12-24).
      const usable = holds && (isFresh(holds) || versions.get(role)?.has(holds.contentHash));
      return usable ? [holds] : [];
    }),
  );
  /** Links, and per role only the choice that holds — what the new merge record lists. */
  const groupDecisions = uniqueSorted([...relevant.filter((d) => d.kind === 'link'), ...ruling]);
  const parts: Record<RoleId, Part[]> = {};
  for (const role of roleOrder(definition, [...versions.keys()])) {
    const entries = versions.get(role) ?? new Map<Sha256Hex, Entry>();
    const choice = ruling.find((d) => d.role === role);
    const carried = choice !== undefined && !isFresh(choice);
    let resolved = resolveChain(entries, choice?.contentHash);
    const compared = choice && comparedFor(choice, items);
    const known = compared && withMergedFiles(compared, items);
    const unknown =
      known !== undefined &&
      'chain' in resolved &&
      resolved.dropped.some((entry) => ![...entry.sources].some((sha) => known.has(sha)));
    if (unknown) resolved = resolveChain(entries, undefined);
    if ('conflict' in resolved) {
      conflicts.push({
        code: resolved.conflict,
        role,
        detail: [
          label(role),
          ...(unknown && !carried
            ? ['seit Ihrer Auswahl ist eine weitere Fassung dazugekommen']
            : []),
        ],
        candidates: resolved.candidates.map(candidateOf),
        comparison: compareFields(resolved.candidates),
      });
      continue;
    }
    const differing = resolved.chain.filter((entry) => entry.others.length > 0);
    if (differing.length > 0) {
      for (const entry of differing) {
        const copies = [entry, ...entry.others];
        conflicts.push({
          code: 'copiesDiffer',
          role,
          detail: [label(role), versionText(entry)],
          candidates: copies.map(candidateOf),
          comparison: compareFields(copies),
        });
      }
      continue;
    }
    describeChain(resolved, role, label, definition, notes, carried);
    parts[role] = resolved.chain.map((entry) => entry.part);
  }
  if (conflicts.length > 0) return group;

  const trusted = items.filter((item) => item.trusted);
  const receipts = uniqueSorted(trusted.flatMap((item) => item.source.questionnaire.receipts)).sort(
    (a, b) => byText(a.receivedAtUtc, b.receivedAtUtc),
  );
  // A merged file stands for its own sources — unless a station continued it: then it is an original
  // file of the versions signed since (December 2026: a choice against one of them was asked again).
  const recordSources = uniqueSorted(
    trusted.flatMap(({ source: { questionnaire, fileSha256 } }) => {
      const itself = { fileSha256, questionnaireId: questionnaire.questionnaireId };
      const { mergeRecord } = questionnaire;
      if (!mergeRecord) return [itself];
      return isContinued(questionnaire) ? [...mergeRecord.sources, itself] : mergeRecord.sources;
    }),
  );
  const withRecord = recordSources.length > 1 || groupDecisions.length > 0;
  const merged: Questionnaire = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    questionnaireId: groupId,
    form,
    parts,
    receipts,
    ...(withRecord
      ? { mergeRecord: { sources: recordSources, decisions: [...groupDecisions] } }
      : {}),
  };
  group.questionnaire = withRecord ? { ...merged, mergeHash: mergeHashOf(merged) } : merged;
  if (definition && registered) {
    group.contradictions = contradictions(group.questionnaire, definition);
    group.hints = checkHints(group.questionnaire, definition);
    group.derivations = derive(group.questionnaire, definition);
    group.rareCase = isRareCase(group.questionnaire, definition, group.derivations);
    group.gaps = completenessGaps(group.questionnaire, registered);
  }
  return group;
}

/** The Kanzlei's receipts name every version of a merged file; one they lack was signed later. */
function isContinued({ parts, receipts }: Questionnaire): boolean {
  if (receipts.length === 0) return false;
  const received = new Set(receipts.flatMap((r) => r.parts.map((part) => part.contentHash)));
  return Object.values(parts).some((versions) =>
    versions.some(({ seal }) => seal !== undefined && !received.has(seal.contentHash)),
  );
}

function collectVersions(
  items: readonly Checked[],
  notes: MergeNote[],
  label: (role: RoleId) => string,
): Map<RoleId, Map<Sha256Hex, Entry>> {
  const versions = new Map<RoleId, Map<Sha256Hex, Entry>>();
  for (const { source, verdict, trusted } of items) {
    // Looked up by role and position once per file: a crafted one carries tens of thousands of parts.
    const verdictsOf = new Map<RoleId, PartVerdict[]>();
    for (const partVerdict of verdict.parts) {
      const verdicts = verdictsOf.get(partVerdict.role) ?? [];
      verdictsOf.set(partVerdict.role, verdicts);
      verdicts[partVerdict.position] = partVerdict;
    }
    for (const [role, parts] of Object.entries(source.questionnaire.parts)) {
      parts.forEach((part, position) => {
        if (!part.seal) return;
        const partVerdict = verdictsOf.get(role)?.[position];
        const version = `Fassung ${part.seal.payload.version}`;
        if (!trusted || partVerdict?.level === 'invalid') {
          const reasons = trusted
            ? (partVerdict?.findings ?? []).filter((f) => f.severity === 'error').map((f) => f.code)
            : (['mergeAltered'] as const);
          notes.push({
            code: 'invalidExcluded',
            role,
            detail: [label(role), version, ...new Set(reasons.map(findingInShort))],
          });
          return;
        }
        const entries = versions.get(role) ?? new Map<Sha256Hex, Entry>();
        versions.set(role, entries);
        const existing = entries.get(part.seal.contentHash);
        const same =
          existing && [existing, ...existing.others].find((copy) => sameAnswers(copy.part, part));
        const copy: Entry = { part, sources: new Set([source.fileSha256]), others: [] };
        if (same) same.sources.add(source.fileSha256);
        else if (existing) existing.others.push(copy);
        else entries.set(part.seal.contentHash, copy);
      });
      if (parts.some((part) => !part.seal))
        notes.push({ code: 'draftIgnored', role, detail: [label(role)] });
    }
  }
  return versions;
}

function roleOrder(definition: FormDefinition | undefined, roles: readonly RoleId[]): RoleId[] {
  const known = definition?.roles.map((role) => role.id) ?? [];
  return [
    ...known.filter((role) => roles.includes(role)),
    ...roles.filter((role) => !known.includes(role)).sort(byText),
  ];
}

/** With a `versionConflict` the candidates are the newest versions of the competing lines. */
type Resolution =
  { chain: Entry[]; dropped: Entry[] } | { conflict: MergeConflictCode; candidates: Entry[] };

const hashOf = (entry: Entry) => entry.part.seal?.contentHash ?? '';
const predecessorOf = (entry: Entry) => entry.part.seal?.payload.supersedes;

/**
 * Orders a role's distinct versions into one supersedes chain. Without a decision the chain must be
 * unambiguous; a `chooseVersion` decision keeps the chosen version, its predecessors and its line
 * of successors, and drops the competing branches.
 */
function resolveChain(
  entries: ReadonlyMap<Sha256Hex, Entry>,
  chosen: Sha256Hex | undefined,
): Resolution {
  const all = [...entries.values()];
  const missing = all.filter((entry) => {
    const predecessor = predecessorOf(entry);
    return predecessor !== undefined && !entries.has(predecessor);
  });
  if (missing.length > 0) return { conflict: 'chainIncomplete', candidates: missing };
  const successors = (hash: Sha256Hex | undefined) =>
    all.filter((entry) => predecessorOf(entry) === hash);
  // Where each line has got to: an older version would be compared with values its signer has
  // corrected since (audit 2026-12-25). A line that forks again is there with every end.
  const newestOf = (competing: readonly Entry[]): Resolution => {
    const followed = new Map<Sha256Hex, Entry[]>();
    for (const entry of all) {
      const predecessor = predecessorOf(entry);
      if (predecessor === undefined) continue;
      const next = followed.get(predecessor);
      if (next) next.push(entry);
      else followed.set(predecessor, [entry]);
    }
    const candidates: Entry[] = [];
    const lines = [...competing].reverse();
    for (let entry = lines.pop(); entry; entry = lines.pop()) {
      const next = followed.get(hashOf(entry));
      if (!next) candidates.push(entry);
      else for (const later of [...next].reverse()) lines.push(later);
    }
    return { conflict: 'versionConflict', candidates };
  };

  let chain: Entry[];
  if (chosen === undefined) {
    const roots = successors(undefined);
    const [root] = roots;
    if (!root || roots.length > 1) return newestOf(roots);
    chain = [root];
  } else {
    const pick = entries.get(chosen);
    if (!pick) return { conflict: 'choiceInvalid', candidates: [] };
    chain = [];
    for (let entry: Entry | undefined = pick; entry;) {
      chain.unshift(entry);
      const predecessor = predecessorOf(entry);
      entry = predecessor === undefined ? undefined : entries.get(predecessor);
    }
  }
  for (let last = chain.at(-1); last;) {
    const next = successors(hashOf(last));
    if (next.length > 1) return newestOf(next);
    last = next[0];
    if (last) chain.push(last);
  }
  const kept = new Set(chain);
  return { chain, dropped: all.filter((entry) => !kept.has(entry)) };
}

function describeChain(
  resolved: { chain: Entry[]; dropped: Entry[] },
  role: RoleId,
  label: (role: RoleId) => string,
  definition: FormDefinition | undefined,
  notes: MergeNote[],
  carried: boolean,
): void {
  const fields = definition ? fieldsById(definition) : new Map();
  const labelOf = (id: FieldId) => shortLabel(fieldLabelIn(fields, id));
  for (const entry of resolved.chain) {
    if (entry.sources.size > 1) {
      notes.push({
        code: 'duplicateCollapsed',
        role,
        detail: [label(role), versionText(entry), `aus ${entry.sources.size} Dateien`],
      });
    }
  }
  resolved.chain.forEach((entry, i) => {
    const previous = resolved.chain[i - 1];
    if (!previous) return;
    const changed = changedFields(previous.part, entry.part).map(labelOf);
    notes.push({
      code: 'newerVersionWins',
      role,
      detail: [
        label(role),
        `${versionText(entry)} ersetzt ${versionText(previous)}`,
        changed.length > 0 ? `geändert: ${changed.join(', ')}` : 'keine Angabe geändert',
      ],
    });
  });
  if (resolved.dropped.length > 0) {
    const kept = resolved.chain.at(-1);
    notes.push({
      code: 'versionChosen',
      role,
      detail: [
        label(role),
        kept ? `gilt: ${versionText(kept)}` : '',
        ...firstNamed(resolved.dropped.map((entry) => `verworfen: ${versionText(entry)}`)),
        ...(carried ? ['ausgewählt in einer eingelesenen Datei'] : []),
      ],
    });
  }
}

function versionText(entry: Entry): string {
  const seal = entry.part.seal;
  if (!seal) return 'Entwurf';
  return `Fassung ${seal.payload.version} vom ${formatLocalDateTime(seal.payload.systemNote.signedAtLocal)}`;
}

function changedFields(older: Part, newer: Part): FieldId[] {
  const ids = [...new Set([...Object.keys(older.data), ...Object.keys(newer.data)])];
  return ids.filter(
    (id) => canonicalize(older.data[id] ?? null) !== canonicalize(newer.data[id] ?? null),
  );
}

function candidateOf(entry: Entry): VersionCandidate {
  const seal = entry.part.seal;
  return {
    contentHash: hashOf(entry),
    version: seal?.payload.version ?? 0,
    status: entry.part.status,
    signedAtLocal: seal?.payload.systemNote.signedAtLocal ?? '',
    sources: [...entry.sources].sort(byText),
  };
}

function compareFields(candidates: readonly Entry[]): FieldComparison[] {
  const ids = [...new Set(candidates.flatMap((entry) => Object.keys(entry.part.data)))];
  return ids
    .map((fieldId) => ({
      fieldId,
      values: candidates.map((entry) => entry.part.data[fieldId] ?? null),
    }))
    .filter(({ values }) => new Set(values.map((value) => canonicalize(value))).size > 1);
}

/**
 * Proposes joining two groups of the same form without shared roles whose matchKeys all agree (e.g.
 * the person's name equals the name in the employer's part). Only a human decision links them.
 */
function proposeLinks(groups: readonly MergeGroup[], registry: FormRegistry): LinkProposal[] {
  const proposals: LinkProposal[] = [];
  const same = answerComparison();
  groups.forEach((a, i) => {
    groups.slice(i + 1).forEach((b) => {
      const qa = a.questionnaire;
      const qb = b.questionnaire;
      if (!qa || !qb || qa.form.definitionHash !== qb.form.definitionHash) return;
      const definition = registry.byHash(qa.form.definitionHash)?.definition;
      if (!definition || sharesRole(qa, qb)) return;
      const compared = compareMatchKeys(
        { questionnaire: qa, definition },
        { questionnaire: qb, definition },
        same,
      );
      if (compared.length > 0 && compared.every((key) => key.agrees)) {
        proposals.push({
          questionnaireIds: [a.questionnaireId, b.questionnaireId],
          matchKeys: compared.map((key) => key.label),
        });
      }
    });
  });
  return proposals;
}

/** Whether both hold a part of one role: then they are no two halves of one questionnaire. */
export function sharesRole(a: Questionnaire, b: Questionnaire): boolean {
  return Object.keys(b.parts).some((role) => Object.hasOwn(a.parts, role));
}

/** A questionnaire with the form it was filled in with. */
export interface Filled {
  questionnaire: Questionnaire;
  definition: FormDefinition;
}

/** One matchKey of two questionnaires: whose answers they are, a's first, and whether they agree. */
export interface ComparedKey {
  label: string;
  agrees: boolean;
  answers: [KeyAnswer, KeyAnswer];
}

export interface KeyAnswer {
  field: FieldId;
  value: FieldValue;
}

/**
 * The matchKeys for which both have a part: a role present in `a` and another one present in `b`. In
 * two versions of a form the keys of the same label are compared, each by its own version.
 */
export function compareMatchKeys(
  a: Filled,
  b: Filled,
  same: (left: FieldValue, right: FieldValue) => boolean,
): ComparedKey[] {
  const oneForm = a.definition === b.definition;
  const byLabel = new Map(oneForm ? [] : b.definition.matchKeys.map((key) => [key.label, key]));
  return a.definition.matchKeys.flatMap((key) => {
    const other = oneForm ? key : byLabel.get(key.label);
    const answers = other && matchPair(key.fields, other.fields, a, b);
    if (!answers) return [];
    const [left, right] = answers;
    const agrees = left.value !== null && right.value !== null && same(left.value, right.value);
    return [{ label: key.label, agrees, answers }];
  });
}

/** The answers of one matchKey: a role present in a and another role present in b. */
function matchPair(
  fieldsA: Readonly<Record<RoleId, FieldId>>,
  fieldsB: Readonly<Record<RoleId, FieldId>>,
  { questionnaire: a }: Filled,
  { questionnaire: b }: Filled,
): [KeyAnswer, KeyAnswer] | undefined {
  for (const [roleA, fieldA] of Object.entries(fieldsA)) {
    const partA = latestSealed(a, roleA);
    if (!partA) continue;
    for (const [roleB, fieldB] of Object.entries(fieldsB)) {
      const partB = roleB === roleA ? undefined : latestSealed(b, roleB);
      if (!partB) continue;
      return [
        { field: fieldA, value: partA.data[fieldA] ?? null },
        { field: fieldB, value: partB.data[fieldB] ?? null },
      ];
    }
  }
  return undefined;
}
