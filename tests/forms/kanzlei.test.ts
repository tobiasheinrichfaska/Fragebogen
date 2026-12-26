// The Kanzlei station with the Sofortmeldung: files in, duplicates, human decisions, receipts per
// file and the verification level they give. Fictitious data.
import {
  addToInbox,
  decide,
  decisionsOfGroup,
  describeDecision,
  EMPTY_INBOX,
  filesOfGroup,
  KANZLEI_STATION,
  mergeInbox,
  removeFromInbox,
  typedForGroup,
  withdraw,
  withKanzleiReceipts,
  withTyped,
  type Inbox,
  type InboxFile,
  type TypedPerGroup,
} from '../../src/logic/kanzlei';
import { registryOf } from '../../src/logic/formRegistry';
import type { Questionnaire } from '../../src/logic/model';
import {
  acknowledge,
  answer,
  enterRole,
  seal,
  sessionFromFile,
  startNewVersion,
  startSession,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { verifyQuestionnaire } from '../../src/logic/verify';
import { mergeHashOf } from '../../src/logic/mergeRecord';
import { formatLocalDateTime } from '../../src/logic/time';
import { NONCE_PERSON_V2, note, STROKES } from '../support/sample';
import {
  completeSofortmeldung,
  employerOnly,
  sofortmeldung,
} from '../support/sofortmeldungSession';

const published = registryOf([sofortmeldung]);
const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};

let counter = 0;
function file(questionnaire: Questionnaire, name: string, minute = 0): InboxFile {
  counter += 1;
  return {
    name,
    fileSha256: counter.toString(16).padStart(64, '0'),
    questionnaire,
    form: sofortmeldung,
    origin: 'published',
    received: {
      local: `2026-10-30T11:${String(minute).padStart(2, '0')}:00.000+01:00`,
      utc: `2026-10-30T10:${String(minute).padStart(2, '0')}:00.000Z`,
      timeZone: 'Europe/Berlin',
    },
  };
}

/** The person signs over the same employer part, with another first name — a competing version. */
function otherPersonVersion(vorname = 'Jürgen Paul'): Questionnaire {
  let s = must(enterRole(employerOnly(), 'person'));
  for (const [id, raw] of Object.entries({
    familienname: 'Müller-Lüdenscheidt',
    vorname,
    geburtsdatum: '17.05.1990',
    geburtsort: 'Musterstadt',
    geburtsland: 'Deutschland',
    geschlecht: 'maennlich',
    staatsangehoerigkeit: 'deutsch',
    strasse: 'Musterweg 1',
    postleitzahl: '12345',
    wohnort: 'Musterstadt',
  })) {
    s = must(answer(s, id, raw));
  }
  s = acknowledge(acknowledge(s, 'datenschutz', true), 'mitfuehrungspflicht', true);
  const at = { local: '2026-10-30T09:10:00.000+01:00', utc: '2026-10-30T08:10:00.000Z' };
  return must(
    seal(s, {
      nonce: NONCE_PERSON_V2,
      systemNote: note(at.local, at.utc, ['touch']),
      signature: { method: 'drawn', strokes: STROKES },
      now: at,
    }),
  ).questionnaire;
}

/** The person alone, in a questionnaire of their own (another id than the employer's). */
function personOnly(
  questionnaireId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  vorname = 'Jürgen',
): Questionnaire {
  let s = must(enterRole(startSession(sofortmeldung, questionnaireId), 'person'));
  for (const [id, raw] of Object.entries({
    familienname: 'Müller-Lüdenscheidt',
    vorname,
    geburtsdatum: '17.05.1990',
    geburtsort: 'Musterstadt',
    geburtsland: 'Deutschland',
    geschlecht: 'maennlich',
    staatsangehoerigkeit: 'deutsch',
    strasse: 'Musterweg 1',
    postleitzahl: '12345',
    wohnort: 'Musterstadt',
  })) {
    s = must(answer(s, id, raw));
  }
  s = acknowledge(acknowledge(s, 'datenschutz', true), 'mitfuehrungspflicht', true);
  const at = { local: '2026-10-30T09:20:00.000+01:00', utc: '2026-10-30T08:20:00.000Z' };
  return must(
    seal(s, {
      nonce: NONCE_PERSON_V2,
      systemNote: note(at.local, at.utc, ['touch']),
      signature: { method: 'drawn', strokes: STROKES },
      now: at,
    }),
  ).questionnaire;
}

function inboxOf(...files: InboxFile[]): Inbox {
  return files.reduce((inbox, f) => addToInbox(inbox, f).inbox, EMPTY_INBOX);
}

describe('Kanzlei inbox', () => {
  it('takes the same file once and says so', () => {
    const a = file(employerOnly().questionnaire, 'a.pdf');
    const once = addToInbox(EMPTY_INBOX, a);
    const twice = addToInbox(once.inbox, a);
    expect(once.duplicate).toBe(false);
    expect(twice.duplicate).toBe(true);
    expect(twice.inbox.files).toHaveLength(1);
  });

  it('merges the employer file and the complete file into one questionnaire', () => {
    const employerFile = file(employerOnly().questionnaire, 'arbeitgeber.pdf', 1);
    const completeFile = file(completeSofortmeldung().questionnaire, 'vollstaendig.pdf', 2);
    const inbox = inboxOf(completeFile, employerFile);
    const { groups } = mergeInbox(inbox, published);
    expect(groups).toHaveLength(1);
    const [group] = groups;
    if (!group) throw new Error('no group');
    expect(group.conflicts).toEqual([]);
    expect(group.gaps).toEqual([]);
    expect(group.notes.map((n) => n.code)).toContain('duplicateCollapsed');
    expect(filesOfGroup(group, inbox).map((f) => f.name)).toEqual([
      'arbeitgeber.pdf',
      'vollstaendig.pdf',
    ]);
  });

  it('records one receipt per file with the parts it brought, and every part is confirmed', () => {
    const employerFile = file(employerOnly().questionnaire, 'arbeitgeber.pdf', 1);
    const completeFile = file(completeSofortmeldung().questionnaire, 'vollstaendig.pdf', 2);
    const inbox = inboxOf(employerFile, completeFile);
    const [group] = mergeInbox(inbox, published).groups;
    if (!group) throw new Error('no group');
    const result = withKanzleiReceipts(group, inbox, '0.1.0');
    if (!result) throw new Error('no questionnaire');
    expect(result.refused).toEqual([]);
    const receipts = result.questionnaire.receipts;
    expect(receipts.map((r) => [r.fileName, r.parts.map((p) => p.role)])).toEqual([
      ['arbeitgeber.pdf', ['arbeitgeber']],
      ['vollstaendig.pdf', ['person']],
    ]);
    expect(receipts.every((r) => r.station === KANZLEI_STATION && r.source === 'app')).toBe(true);
    const verdict = verifyQuestionnaire(result.questionnaire, { registry: published });
    expect(verdict.level).not.toBe('invalid');
    expect(verdict.parts.every((p) => p.level === 'confirmed')).toBe(true);
  });

  // Audit 2026-12-24: a Mac writes "ü" as u + combining diaeresis; the receipt was refused with an
  // English technical text and the part stayed unconfirmed. The name is only a label here.
  it.each([
    ['Mu\u0308ller.pdf', 'Müller.pdf'],
    ['M\ud800ller.pdf', 'M\ufffdller.pdf'],
  ])('records the receipt of a file named %j', (name, recorded) => {
    const inbox = inboxOf(file(completeSofortmeldung().questionnaire, name, 1));
    const [group] = mergeInbox(inbox, published).groups;
    if (!group) throw new Error('no group');
    const result = withKanzleiReceipts(group, inbox, '0.1.0');
    expect(result?.refused).toEqual([]);
    expect(result?.questionnaire.receipts.map((r) => r.fileName)).toEqual([recorded]);
  });

  // Audit 2026-11-14: the receipt went to the first file listing the part's hash, even when that
  // file's copy was altered and left out of the merge.
  it('gives the receipt to the file whose copy went in, not to an altered copy that came first', () => {
    const genuine = employerOnly().questionnaire;
    const altered = structuredClone(genuine);
    const employer = altered.parts.arbeitgeber?.[0];
    if (!employer) throw new Error('no employer part');
    employer.data = { ...employer.data, agFirma: 'Gefälschte GmbH' };
    const inbox = inboxOf(file(altered, 'veraendert.pdf', 1), file(genuine, 'echt.pdf', 2));
    const [group] = mergeInbox(inbox, published).groups;
    if (!group) throw new Error('no group');
    expect(group.notes.map((n) => n.code)).toContain('invalidExcluded');
    const result = withKanzleiReceipts(group, inbox, '0.1.0');
    expect(result?.questionnaire.receipts.map((r) => r.fileName)).toEqual(['echt.pdf']);
  });

  it('adds no second receipt when the merged file is read again', () => {
    const inbox = inboxOf(file(completeSofortmeldung().questionnaire, 'vollstaendig.pdf', 2));
    const [group] = mergeInbox(inbox, published).groups;
    if (!group) throw new Error('no group');
    const first = withKanzleiReceipts(group, inbox, '0.1.0');
    if (!first) throw new Error('no questionnaire');
    const again = inboxOf(file(first.questionnaire, 'zusammengefuehrt.pdf', 30));
    const [regroup] = mergeInbox(again, published).groups;
    if (!regroup) throw new Error('no group');
    const second = withKanzleiReceipts(regroup, again, '0.1.0');
    expect(second?.questionnaire.receipts).toEqual(first.questionnaire.receipts);
  });

  // Audit 2026-11-14 (N1, Tobias: renew the hash): a station that continued a merged file broke
  // its merge hash — the file verified as altered and all its parts dropped out of the next merge.
  describe('a merged file a station continues', () => {
    const at = { local: '2026-10-31T09:00:00.000+01:00', utc: '2026-10-31T08:00:00.000Z' };
    function mergedFile() {
      const employerFile = file(employerOnly().questionnaire, 'arbeitgeber.pdf', 1);
      const completeFile = file(completeSofortmeldung().questionnaire, 'vollstaendig.pdf', 2);
      const inbox = inboxOf(employerFile, completeFile);
      const [group] = mergeInbox(inbox, published).groups;
      if (!group) throw new Error('no group');
      const merged = withKanzleiReceipts(group, inbox, '0.1.0')?.questionnaire;
      if (!merged) throw new Error('no questionnaire');
      return { merged, employerFile, completeFile };
    }
    function continued(merged: Questionnaire): Questionnaire {
      const opened = sessionFromFile(
        { questionnaire: merged, form: sofortmeldung, origin: 'published' },
        { ...at, source: 'file' },
      );
      let s = must(startNewVersion(opened, 'arbeitgeber'));
      s = must(answer(s, 'agFirma', 'Beispiel Bau GmbH & Co. KG'));
      return must(
        seal(s, {
          nonce: '0f'.repeat(16),
          systemNote: note(at.local, at.utc, ['keyboard']),
          now: at,
        }),
      ).questionnaire;
    }

    it('still verifies, also while the new version is a draft', () => {
      const { merged } = mergedFile();
      const opened = sessionFromFile(
        { questionnaire: merged, form: sofortmeldung, origin: 'published' },
        { ...at, source: 'file' },
      );
      const draft = must(startNewVersion(opened, 'arbeitgeber')).questionnaire;
      for (const q of [draft, continued(merged)]) {
        const verdict = verifyQuestionnaire(q, { registry: published });
        expect(verdict.findings.map((f) => f.code)).not.toContain('mergeAltered');
        expect(verdict.level).not.toBe('invalid');
      }
    });

    it('brings its new version into the next merge, next to the original files', () => {
      const { merged, employerFile, completeFile } = mergedFile();
      const again = inboxOf(employerFile, completeFile, file(continued(merged), 'neu.pdf', 40));
      const [group] = mergeInbox(again, published).groups;
      expect(group?.notes.map((n) => n.code)).not.toContain('invalidExcluded');
      expect(group?.conflicts).toEqual([]);
      expect(group?.questionnaire?.parts.arbeitgeber?.at(-1)?.data.agFirma).toBe(
        'Beispiel Bau GmbH & Co. KG',
      );
    });

    it('never repairs a merge record altered outside the app', () => {
      const { merged } = mergedFile();
      const altered: Questionnaire = { ...merged, mergeRecord: { sources: [], decisions: [] } };
      expect(altered.mergeHash).not.toBe(mergeHashOf(altered));
      const verdict = verifyQuestionnaire(continued(altered), { registry: published });
      expect(verdict.findings.map((f) => f.code)).toContain('mergeAltered');
    });
  });

  it('leaves competing versions to a human; a choice resolves them and can be withdrawn', () => {
    const one = file(completeSofortmeldung().questionnaire, 'eins.pdf', 1);
    const two = file(otherPersonVersion(), 'zwei.pdf', 2);
    const inbox = inboxOf(one, two);
    const [group] = mergeInbox(inbox, published).groups;
    const conflict = group?.conflicts[0];
    expect(conflict?.code).toBe('versionConflict');
    expect(group?.questionnaire).toBeUndefined();
    expect(conflict?.comparison.map((c) => c.fieldId)).toContain('vorname');

    const chosen = conflict?.candidates[0]?.contentHash ?? '';
    const decision = {
      kind: 'chooseVersion' as const,
      questionnaireId: group?.questionnaireId ?? '',
      role: 'person',
      contentHash: chosen,
    };
    const decided = decide(inbox, decision);
    const [resolved] = mergeInbox(decided, published).groups;
    expect(resolved?.conflicts).toEqual([]);
    expect(resolved?.questionnaire?.mergeRecord?.decisions).toEqual([decision]);

    const other = conflict?.candidates[1]?.contentHash ?? '';
    const changed = decide(decided, { ...decision, contentHash: other });
    expect(changed.decisions).toEqual([{ ...decision, contentHash: other }]);
    expect(withdraw(changed, { ...decision, contentHash: other }).decisions).toEqual([]);
  });

  // Audit 2026-12-24: a third version arriving after the own choice was dropped without a question,
  // as before for a choice carried in a file.
  it('asks again when another version arrives after the choice, and says why', () => {
    const inbox = inboxOf(
      file(completeSofortmeldung().questionnaire, 'eins.pdf', 1),
      file(otherPersonVersion(), 'zwei.pdf', 2),
    );
    const [group] = mergeInbox(inbox, published).groups;
    const chosen = {
      kind: 'chooseVersion' as const,
      questionnaireId: group?.questionnaireId ?? '',
      role: 'person',
      contentHash: group?.conflicts[0]?.candidates[0]?.contentHash ?? '',
    };
    const decided = decide(inbox, chosen, group?.sourceIds);

    // A copy of a version already compared changes nothing.
    const copy = file(otherPersonVersion(), 'zwei-kopie.pdf', 3);
    const same = mergeInbox(addToInbox(decided, copy).inbox, published).groups[0];
    expect(same?.conflicts).toEqual([]);

    const third = file(otherPersonVersion('Jürgen Peter'), 'drei.pdf', 4);
    const later = addToInbox(decided, third).inbox;
    const [open] = mergeInbox(later, published).groups;
    if (!open) throw new Error('no group');
    expect(open.conflicts.map((c) => c.code)).toEqual(['versionConflict']);
    expect(open.conflicts[0]?.candidates).toHaveLength(3);
    expect(open.conflicts[0]?.detail).toContain(
      'seit Ihrer Auswahl ist eine weitere Fassung dazugekommen',
    );
    expect(open.questionnaire).toBeUndefined();
    // Not listed as „Es gilt …“ while the conflict is open.
    expect(decisionsOfGroup(open, later)).toEqual([]);

    // The same choice again, now among all three, holds.
    const again = decide(later, chosen, open.sourceIds);
    const [settled] = mergeInbox(again, published).groups;
    expect(settled?.conflicts).toEqual([]);
    expect(settled?.questionnaire?.mergeRecord?.decisions).toEqual([chosen]);
    expect(settled && decisionsOfGroup(settled, again)).toEqual([chosen]);

    // Without the third file the earlier choice holds again.
    const [back] = mergeInbox(removeFromInbox(later, third.fileSha256), published).groups;
    expect(back?.conflicts).toEqual([]);
  });

  it('drops decisions about questionnaires whose files were removed', () => {
    const one = file(completeSofortmeldung().questionnaire, 'eins.pdf', 1);
    const two = file(otherPersonVersion(), 'zwei.pdf', 2);
    const decided = decide(inboxOf(one, two), {
      kind: 'chooseVersion',
      questionnaireId: one.questionnaire.questionnaireId,
      role: 'person',
      contentHash: 'b'.repeat(64),
    });
    expect(removeFromInbox(decided, two.fileSha256).decisions).toHaveLength(1);
    const empty = removeFromInbox(removeFromInbox(decided, two.fileSha256), one.fileSha256);
    expect(empty).toEqual(EMPTY_INBOX);
  });

  it('proposes to join separate questionnaires of person and employer; joined, they still need a link', () => {
    const inbox = inboxOf(
      file(employerOnly().questionnaire, 'arbeitgeber.pdf', 1),
      file(personOnly(), 'person.pdf', 2),
    );
    const before = mergeInbox(inbox, published);
    expect(before.groups).toHaveLength(2);
    expect(before.groups.every((g) => g.gaps.some((gap) => gap.code === 'roleMissing'))).toBe(true);
    expect(before.proposals).toEqual([
      { questionnaireIds: expect.any(Array), matchKeys: ['Familienname', 'Vornamen'] },
    ]);

    const ids = before.proposals[0]?.questionnaireIds ?? ['', ''];
    const after = mergeInbox(
      decide(inbox, { kind: 'link', questionnaireIds: [...ids] }),
      published,
    );
    expect(after.groups).toHaveLength(1);
    expect(after.proposals).toEqual([]);
    expect(after.groups[0]?.gaps.map((gap) => gap.code)).toEqual(['partsNotLinked']);
  });
});

// Audit 2026-12-25: the choice was kept under the smallest joined id, so after the joining was taken
// back it stood at the questionnaire without that part, and the other one asked again.
describe('a version chosen while questionnaires are joined', () => {
  const EMPLOYER_ID = employerOnly().questionnaire.questionnaireId;

  it.each(['00000000-0000-4000-8000-000000000001', 'ffffffff-ffff-4fff-8fff-ffffffffffff'])(
    'stays with the questionnaire that holds it once the joining is taken back (%s)',
    (personId) => {
      const inbox = inboxOf(
        file(employerOnly().questionnaire, 'arbeitgeber.pdf', 1),
        file(personOnly(personId), 'p1.pdf', 2),
        file(personOnly(personId, 'Jürgen Paul'), 'p2.pdf', 3),
      );
      const link = { kind: 'link' as const, questionnaireIds: [EMPLOYER_ID, personId].sort() };
      const joined = decide(inbox, link);
      const [group] = mergeInbox(joined, published).groups;
      const contentHash = group?.conflicts[0]?.candidates[1]?.contentHash ?? '';
      const chosen = decide(
        joined,
        {
          kind: 'chooseVersion',
          questionnaireId: group?.questionnaireId ?? '',
          role: 'person',
          contentHash,
        },
        group?.sourceIds,
      );
      const [settled] = mergeInbox(chosen, published).groups;
      expect(settled?.conflicts).toEqual([]);
      expect(settled && decisionsOfGroup(settled, chosen)).toHaveLength(2);

      const apart = withdraw(chosen, link);
      const { groups } = mergeInbox(apart, published);
      const employer = groups.find((g) => g.questionnaireId === EMPLOYER_ID);
      const person = groups.find((g) => g.questionnaireId === personId);
      if (!employer || !person) throw new Error('two groups expected');
      expect(decisionsOfGroup(employer, apart)).toEqual([]);
      expect(employer.questionnaire?.mergeRecord).toBeUndefined();
      expect(person.conflicts).toEqual([]);
      expect(person.questionnaire?.parts.person?.[0]?.seal?.contentHash).toBe(contentHash);

      // Joined again, the choice still holds.
      expect(mergeInbox(decide(apart, link), published).groups[0]?.conflicts).toEqual([]);
    },
  );
});

// Moved out of KanzleiScreen into the logic layer (audit 2026-12-23, cycle 3 finding 7).
describe('the decisions of a group', () => {
  it('belong to every group a link names and to the group a choice was made in', () => {
    const inbox = inboxOf(
      file(employerOnly().questionnaire, 'arbeitgeber.pdf', 1),
      file(personOnly(), 'person.pdf', 2),
    );
    const ids = mergeInbox(inbox, published).proposals[0]?.questionnaireIds ?? [];
    const link = { kind: 'link' as const, questionnaireIds: [...ids] };
    const choice = {
      kind: 'chooseVersion' as const,
      questionnaireId: personOnly().questionnaireId,
      role: 'person',
      contentHash: 'b'.repeat(64),
    };
    const decided = decide(decide(inbox, choice), link);
    const groups = mergeInbox({ ...inbox, decisions: [choice] }, published).groups;
    const person = groups.find((g) => g.sourceIds.includes(choice.questionnaireId));
    const employer = groups.find((g) => !g.sourceIds.includes(choice.questionnaireId));
    if (!person || !employer) throw new Error('two groups expected');
    expect(decisionsOfGroup(person, decided)).toEqual([choice, link]);
    expect(decisionsOfGroup(employer, decided)).toEqual([link]);
    expect(decisionsOfGroup(employer, inbox)).toEqual([]);
  });

  it('read with the role, the time the chosen version was signed and the files it came in', () => {
    const one = file(completeSofortmeldung().questionnaire, 'eins.pdf', 1);
    const again = file(completeSofortmeldung().questionnaire, 'nochmal.pdf', 2);
    const inbox = inboxOf(one, again, file(otherPersonVersion(), 'zwei.pdf', 3));
    const chosen = one.questionnaire.parts.person?.at(-1)?.seal;
    if (!chosen) throw new Error('no person seal');
    const decision = {
      kind: 'chooseVersion' as const,
      questionnaireId: one.questionnaire.questionnaireId,
      role: 'person',
      contentHash: chosen.contentHash,
    };
    const role = sofortmeldung.definition.roles.find((r) => r.id === 'person')?.label;
    const [group] = mergeInbox({ ...inbox, decisions: [decision] }, published).groups;
    if (!group) throw new Error('no group');
    expect(describeDecision(decision, sofortmeldung.definition, inbox, group)).toBe(
      `${role}: Es gilt die Fassung vom ${formatLocalDateTime(chosen.payload.systemNote.signedAtLocal)} (aus eins.pdf, nochmal.pdf).`,
    );
    // A version no file carries, a form not known: the hash and the role id. Whether it is in force
    // nobody can say then (audit 2026-12-26).
    const unknown = { ...decision, contentHash: 'b'.repeat(64) };
    expect(describeDecision(unknown, undefined, inbox, {})).toBe(
      `person: Ausgewählt ist die Fassung ${'b'.repeat(12)} …`,
    );
    expect(
      describeDecision(
        { kind: 'link', questionnaireIds: ['1234567890', 'abcdefghij'] },
        sofortmeldung.definition,
        inbox,
        group,
      ),
    ).toBe('Zusammengeführt: Fragebogen 12345678 und abcdefgh.');
  });
});

// Audit 2026-12-25: what was typed for joined questionnaires stayed with the one of the smaller id.
describe('what was typed per group', () => {
  const [a, b, c, ab, abc] = [['a'], ['b'], ['c'], ['a', 'b'], ['a', 'b', 'c']].map(
    (sourceIds) => ({ sourceIds }),
  ) as [Ids, Ids, Ids, Ids, Ids];
  interface Ids {
    sourceIds: string[];
  }

  it('goes on when questionnaires are joined, and each has its own again when taken apart', () => {
    let typed: TypedPerGroup<string> = withTyped(undefined, b, 'nur b');
    expect(typedForGroup(typed, a)).toBeUndefined();
    expect(typedForGroup(typed, ab)).toBe('nur b');
    typed = withTyped(typed, ab, 'beide');
    expect([a, b, ab, c].map((group) => typedForGroup(typed, group))).toEqual([
      undefined,
      'nur b',
      'beide',
      undefined,
    ]);
    // A third one joined: what was typed for the most of them.
    expect(typedForGroup(typed, abc)).toBe('beide');
    expect(typedForGroup(undefined, abc)).toBeUndefined();
  });
});
