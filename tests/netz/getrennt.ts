// The everyday case at the Kanzlei: the person and the firm each began a questionnaire of their own,
// so nothing but their answers says that the two belong together. The app may only propose to join
// them (`matchKeys`), a human decides, may take it back, and may have to choose between two versions
// within the joined questionnaires (CLAUDE.md: „Merge rule“, „Joining questionnaires by decision“).
import { registryOf } from '../../src/logic/formRegistry';
import { decide, mergeInbox, withdraw, withKanzleiReceipts } from '../../src/logic/kanzlei';
import type { MergeGroup } from '../../src/logic/merge';
import type { MergeDecision, Questionnaire } from '../../src/logic/model';
import { canon, FIRST_ID, Walk, type File, type World } from './lauf';
import * as book from './orakel';
import { dice } from './zufall';

const SECOND_ID = '1a0b5c7d-0000-4000-8000-000000000001';

/** The two stations whose answers the form compares to find questionnaires that belong together. */
export function stationsApart({ definition }: World['form']): [string, string] | undefined {
  const [a, b] = Object.keys(definition.matchKeys[0]?.fields ?? {});
  return a !== undefined && b !== undefined ? [a, b] : undefined;
}

/** Undefined when a part could not be completed (a special case the form is not made for). */
export function apart(world: World, seed: number): { walk: Walk } | undefined {
  const d = dice(seed);
  const [a, b] = stationsApart(world.form) ?? ['', ''];
  const { matchKeys, partLinks } = world.form.definition;
  const one = new Walk(world);
  const first = one.finishedPart(a, d);
  if (!first) return undefined;
  const sealed = (file: File, role: string) => book.sealedOf(file.questionnaire, role)?.data ?? {};
  // The other one writes the same names, perhaps in capitals, or a wrong one.
  const wrong = d.chance(20);
  const capitals = d.chance(25);
  const answers = Object.fromEntries(
    matchKeys.flatMap(({ fields }) => {
      const value = sealed(first, a)[fields[a] ?? ''];
      if (typeof value !== 'string') return [];
      return [[fields[b] ?? '', wrong ? 'Jemand Anderes' : capitals ? value.toUpperCase() : value]];
    }),
  );
  const two = new Walk({ ...world, other: { id: SECOND_ID, answers } });
  const second = two.finishedPart(b, d);
  if (!second) return undefined;

  const registry = registryOf([world.form]);
  const named = (files: readonly File[]) =>
    d.mixed(files.map((file, i) => ({ file, name: `Teil ${i + 1}.pdf` })));
  const [smaller, larger] = [FIRST_ID, SECOND_ID].sort() as [string, string];
  const link: MergeDecision = { kind: 'link', questionnaireIds: [smaller, larger] };
  const alike = (x: unknown, y: unknown) =>
    typeof x === 'string' && typeof y === 'string' && x.toLowerCase() === y.toLowerCase();
  const matches = matchKeys.every(({ fields }) =>
    alike(sealed(first, a)[fields[a] ?? ''], sealed(second, b)[fields[b] ?? '']),
  );

  one.say('Kanzlei liest zwei getrennt begonnene Fragebögen');
  let inbox = one.inboxOf(named([first, second]));
  const before = mergeInbox(inbox, registry);
  if (before.groups.length !== 2)
    one.fail('ohne Entscheidung zusammengeführt', 'groups', `${before.groups.length} Gruppen`);
  const wanted = matches ? [[[smaller, larger], matchKeys.map((k) => k.label)]] : [];
  const proposed = before.proposals.map((p) => [[...p.questionnaireIds].sort(), p.matchKeys]);
  if (canon(proposed) !== canon(wanted))
    one.fail(
      'Vorschlag',
      matches ? 'fehlt' : 'zu viel',
      `${canon(proposed)}, soll ${canon(wanted)}`,
    );

  /** The joined questionnaire holds both parts as they were signed, and says that it was joined. */
  const joined = (groups: readonly MergeGroup[], what: string, joinedNow = true): Questionnaire => {
    const [group] = groups;
    const q = group?.questionnaire;
    if (!group || groups.length !== 1 || !q)
      return one.fail('Zusammenführen', what, canon(group?.conflicts.map((c) => c.code)));
    if (q.questionnaireId !== smaller) one.fail('Zusammenführen', what, q.questionnaireId);
    // Files of one id were joined before: the decision travels in the record.
    if (joinedNow && !group.notes.some((n) => n.code === 'linked'))
      one.fail('Zusammenführen verschwiegen', what, canon(group.notes));
    // A decision is no confirmation: neither part vouches for the other until one is signed anew.
    const linked = partLinks?.some((pair) => canon([...pair].sort()) === canon([a, b].sort()));
    if (linked === true && !group.gaps.some((gap) => gap.code === 'partsNotLinked'))
      one.fail('fehlende Bestätigung verschwiegen', what, canon(group.gaps));
    return q;
  };
  const holds = (q: Questionnaire, role: string, file: File, what: string) => {
    if (canon(book.sealedOf(q, role)) !== canon(book.sealedOf(file.questionnaire, role)))
      one.fail('Teil verändert', role, `${what}: ${role} ist nicht, was unterschrieben wurde`);
  };

  one.say('   zusammengeführt');
  inbox = decide(inbox, link);
  const { groups } = mergeInbox(inbox, registry);
  const q = joined(groups, 'zusammengeführt');
  holds(q, a, first, 'zusammengeführt');
  holds(q, b, second, 'zusammengeführt');
  const [group] = groups;
  const done = group && withKanzleiReceipts(group, inbox, '0.1.0');
  if (!done || done.refused.length > 0)
    return one.fail('Eingangsvermerk', 'receipts', canon(done?.refused));
  one.genuine(done.questionnaire, 'Zusammenführen');

  // Read again, alone or beside a file it was made from: still joined, still the same parts.
  const result = one.kept(done.questionnaire);
  for (const files of [[result], [result, second], [first, result]]) {
    const again = joined(
      mergeInbox(one.inboxOf(named(files)), registry).groups,
      files.length === 1 ? 'noch einmal gelesen' : 'mit einem der Teile gelesen',
      new Set(files.map((f) => f.questionnaire.questionnaireId)).size > 1,
    );
    holds(again, a, first, 'noch einmal gelesen');
    holds(again, b, second, 'noch einmal gelesen');
  }

  // One of the two signs again on two devices: a choice within the joined questionnaires.
  const lines = one.competing(a, d);
  if (lines) {
    const [x, y] = lines;
    inbox = decide(one.inboxOf(named([x, y, second])), link);
    const [open] = mergeInbox(inbox, registry).groups;
    const hashes = [x, y].map((f) => book.sealedOf(f.questionnaire, a)?.seal?.contentHash ?? '');
    const [conflict, ...others] = open?.conflicts ?? [];
    const asked = conflict?.candidates.map((c) => c.contentHash).sort();
    if (!open || others.length > 0 || canon(asked) !== canon([...hashes].sort()))
      return one.fail('Fassungen verwechselt', a, `zur Wahl ${asked}, neueste ${hashes}`);
    const file = d.one([x, y]) ?? x;
    const contentHash = book.sealedOf(file.questionnaire, a)?.seal?.contentHash ?? '';
    one.say(`   ${a}: eine von 2 Fassungen gewählt`);
    inbox = decide(
      inbox,
      { kind: 'chooseVersion', questionnaireId: smaller, role: a, contentHash },
      open.sourceIds,
    );
    const chosen = joined(mergeInbox(inbox, registry).groups, 'nach der Wahl');
    holds(chosen, a, file, 'nach der Wahl');
    holds(chosen, b, second, 'nach der Wahl');

    one.say('   Zusammenführung zurückgenommen');
    inbox = withdraw(inbox, link);
    const parted = mergeInbox(inbox, registry).groups;
    const at = (id: string) => parted.find((g) => g.questionnaireId === id)?.questionnaire;
    const [mine, theirs] = [at(FIRST_ID), at(SECOND_ID)];
    if (parted.length !== 2 || !mine || !theirs)
      return one.fail('Zurücknehmen', 'link', canon(parted.map((g) => g.conflicts)));
    holds(mine, a, file, 'nach dem Zurücknehmen');
    holds(theirs, b, second, 'nach dem Zurücknehmen');
    const choice = inbox.decisions.find((made) => made.kind === 'chooseVersion');
    inbox = choice ? withdraw(inbox, choice) : inbox;
    if (!mergeInbox(inbox, registry).groups.some((g) => g.conflicts.length > 0))
      one.fail('Zurücknehmen', 'choice', 'die Wahl gilt noch');
  }
  one.count('joined');
  return { walk: one };
}
