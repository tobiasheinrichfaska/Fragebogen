import {
  PERSON_VALUES,
  QUESTIONNAIRE_ID,
  beispielForm,
  beispielRegistry,
  fill,
  guardianForm,
  kanzleiReceipt,
  minorSigned,
  newVersion,
  note,
  ok,
  personSealInput,
  personSigned,
  withEmployer,
} from '../../tests/support/sample';
import { definitionHash, registryOf } from './formRegistry';
import { canonicalize } from './jcs';
import { decide, EMPTY_INBOX } from './kanzlei';
import { mergeSources, type MergeGroup, type MergeResult, type MergeSource } from './merge';
import { mergeHashOf } from './mergeRecord';
import type { MergeDecision, Questionnaire } from './model';
import {
  addReceipt,
  createQuestionnaire,
  latestSealed,
  receivedPartFor,
  sealPart,
  setValue,
  startPart,
} from './questionnaire';
import { contentHashOf, fieldHash } from './seal';
import { verifyQuestionnaire } from './verify';
import { decodeQuestionnaire } from './questionnaireFile';

const registry = beispielRegistry();
const form = beispielForm();
const OTHER_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const sha = (digit: string) => digit.repeat(64);

function merge(sources: MergeSource[], decisions: MergeDecision[] = []): MergeResult {
  return mergeSources(sources, { registry, decisions });
}

function only(result: MergeResult): MergeGroup {
  expect(result.groups).toHaveLength(1);
  const [group] = result.groups;
  if (!group) throw new Error('no group');
  return group;
}

function merged(group: MergeGroup): Questionnaire {
  if (!group.questionnaire) throw new Error(`conflicts: ${JSON.stringify(group.conflicts)}`);
  return group.questionnaire;
}

const noteCodes = (group: MergeGroup) => group.notes.map((n) => `${n.code}@${n.role ?? '-'}`);

/** The person re-signs at the employer (same device); the employer then seals, binding version 2. */
function resignedAtEmployer(): Questionnaire {
  let q = ok(startPart(personSigned(), form, 'person'));
  q = ok(setValue(q, form, 'person', 'bemerkungen', 'Beim Arbeitgeber ergänzt'));
  q = ok(
    sealPart(
      q,
      form,
      'person',
      personSealInput({
        nonce: 'c'.repeat(32),
        systemNote: note('2026-10-30T08:05:00.000+01:00', '2026-10-30T07:05:00.000Z', ['touch']),
      }),
    ),
  );
  const v2 = latestSealed(q, 'person');
  if (!v2) throw new Error('no v2');
  q = ok(startPart(q, form, 'arbeitgeber'));
  q = fill(q, 'arbeitgeber', {
    agNachname: 'Musterfrau',
    eintritt: '01.11.2026',
    bruttoMonat: '2.450,00',
  });
  return ok(
    sealPart(q, form, 'arbeitgeber', {
      nonce: 'f'.repeat(32),
      systemNote: note('2026-10-30T08:30:00.000+01:00', '2026-10-30T07:30:00.000Z', ['keyboard']),
      acknowledged: [],
      receivedParts: [
        receivedPartFor(
          v2,
          { local: '2026-10-30T08:06:00.000+01:00', utc: '2026-10-30T07:06:00.000Z' },
          'same-device',
        ),
      ],
    }),
  );
}

/** A second, independent first version of the person's part under the same id (not a chain). */
function competingPerson(nachname = 'Musterfrau-Beispiel', nonce = 'd'): Questionnaire {
  let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'person'));
  q = fill(q, 'person', { ...PERSON_VALUES, nachname });
  return ok(sealPart(q, form, 'person', personSealInput({ nonce: nonce.repeat(32) })));
}

/** The employer filled in a questionnaire of its own (other id), without the person's part. */
function employerSeparately(name = 'Musterfrau'): Questionnaire {
  let q = ok(startPart(createQuestionnaire(OTHER_ID, form), form, 'arbeitgeber'));
  q = fill(q, 'arbeitgeber', { agNachname: name, eintritt: '01.11.2026', bruttoMonat: '2.450,00' });
  return ok(
    sealPart(q, form, 'arbeitgeber', {
      nonce: 'e'.repeat(32),
      systemNote: note('2026-10-30T08:30:00.000+01:00', '2026-10-30T07:30:00.000Z', ['keyboard']),
      acknowledged: [],
    }),
  );
}

describe('mergeSources — one questionnaire', () => {
  it('passes a single file through unchanged and without merge record', () => {
    const q = withEmployer(personSigned());
    const group = only(merge([{ questionnaire: q, fileSha256: sha('1') }]));
    expect(merged(group)).toEqual(q);
    expect(group.notes).toEqual([]);
    expect(group.conflicts).toEqual([]);
  });

  it('collapses the person part that arrived directly and with the employer file', () => {
    const group = only(
      merge([
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: withEmployer(personSigned()), fileSha256: sha('2') },
      ]),
    );
    const q = merged(group);
    expect(Object.keys(q.parts)).toEqual(['person', 'arbeitgeber']);
    expect(q.parts.person).toHaveLength(1);
    expect(noteCodes(group)).toEqual(['duplicateCollapsed@person']);
    expect(q.mergeRecord?.sources).toEqual([
      { fileSha256: sha('1'), questionnaireId: QUESTIONNAIRE_ID },
      { fileSha256: sha('2'), questionnaireId: QUESTIONNAIRE_ID },
    ]);
    expect(q.mergeHash).toBe(mergeHashOf(q));
    expect(verifyQuestionnaire(q, { registry }).level).toBe('ok');
  });

  it('lets the newer version win when the person re-signed at the employer, and names the change', () => {
    const group = only(
      merge([
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: resignedAtEmployer(), fileSha256: sha('2') },
      ]),
    );
    const q = merged(group);
    expect(q.parts.person?.map((p) => p.seal?.payload.version)).toEqual([1, 2]);
    const newer = group.notes.find((n) => n.code === 'newerVersionWins');
    expect(newer?.detail).toEqual([
      'Beschäftigte Person',
      'Fassung 2 vom 30.10.2026, 08:05 Uhr ersetzt Fassung 1 vom 29.10.2026, 10:15 Uhr',
      'geändert: Bemerkungen',
    ]);
    expect(verifyQuestionnaire(q, { registry }).level).toBe('ok');
  });

  it('never picks between competing versions — a human must choose', () => {
    const group = only(
      merge([
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: competingPerson(), fileSha256: sha('2') },
      ]),
    );
    expect(group.questionnaire).toBeUndefined();
    expect(group.conflicts).toHaveLength(1);
    const [conflict] = group.conflicts;
    expect(conflict?.code).toBe('versionConflict');
    expect(conflict?.candidates.map((c) => c.sources)).toEqual(
      expect.arrayContaining([[sha('1')], [sha('2')]]),
    );
    expect(conflict?.comparison).toEqual([
      {
        fieldId: 'nachname',
        values: expect.arrayContaining(['Musterfrau', 'Musterfrau-Beispiel']),
      },
    ]);
  });

  // Audit 2026-12-25: the conflict compared the first version of each line. A version its signer had
  // corrected since was offered with the old values, and the corrected one was named nowhere.
  describe('between lines of several versions', () => {
    /** The next version of the person's part, with the name corrected. */
    const corrected = (q: Questionnaire, nachname: string, nonce: string): Questionnaire => {
      const draft = ok(startPart(q, form, 'person'));
      return ok(
        sealPart(
          ok(setValue(draft, form, 'person', 'nachname', nachname)),
          form,
          'person',
          personSealInput({ nonce: nonce.repeat(32) }),
        ),
      );
    };
    const typo = () => competingPerson('Tippfehler');
    const versions = (q: Questionnaire) =>
      q.parts.person?.map((p) => [p.seal?.payload.version, p.data.nachname]);
    const choose = (contentHash = ''): MergeDecision => ({
      kind: 'chooseVersion',
      questionnaireId: QUESTIONNAIRE_ID,
      role: 'person',
      contentHash,
    });
    const chosen = (group: MergeGroup, name: string): MergeDecision => {
      const [conflict] = group.conflicts;
      const at = conflict?.comparison.find((c) => c.fieldId === 'nachname')?.values.indexOf(name);
      return choose(conflict?.candidates[at ?? -1]?.contentHash);
    };

    it('compares and offers the newest version of each line', () => {
      const sources = [
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: corrected(typo(), 'Berichtigt', '7'), fileSha256: sha('2') },
      ];
      const open = only(merge(sources));
      const [conflict] = open.conflicts;
      expect(conflict?.code).toBe('versionConflict');
      expect(conflict?.candidates.map((c) => [c.version, c.sources])).toEqual([
        [1, [sha('1')]],
        [2, [sha('2')]],
      ]);
      expect(conflict?.comparison).toEqual([
        { fieldId: 'nachname', values: ['Musterfrau', 'Berichtigt'] },
      ]);

      const settled = only(merge(sources, [chosen(open, 'Berichtigt')]));
      expect(settled.conflicts).toEqual([]);
      expect(versions(merged(settled))).toEqual([
        [1, 'Tippfehler'],
        [2, 'Berichtigt'],
      ]);
      const other = only(merge(sources, [chosen(open, 'Musterfrau')]));
      expect(versions(merged(other))).toEqual([[1, 'Musterfrau']]);
    });

    it('offers every end of a line that forks further down, each choice settling it at once', () => {
      const phone = corrected(corrected(typo(), 'Zwischenstand', '7'), 'Am Handy', '8');
      const sources = [
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: phone, fileSha256: sha('2') },
        { questionnaire: corrected(typo(), 'Am PC', '6'), fileSha256: sha('3') },
      ];
      const open = only(merge(sources));
      const names = open.conflicts[0]?.comparison.find((c) => c.fieldId === 'nachname')?.values;
      expect([...(names ?? [])].sort()).toEqual(['Am Handy', 'Am PC', 'Musterfrau']);
      for (const [version, name] of [
        [3, 'Am Handy'],
        [2, 'Am PC'],
        [1, 'Musterfrau'],
      ] as const) {
        const settled = only(merge(sources, [chosen(open, name)]));
        expect(settled.conflicts).toEqual([]);
        expect(versions(merged(settled))?.at(-1)).toEqual([version, name]);
      }
      // The earlier choice of a version that forks later on asks among its successors only.
      const typoHash = latestSealed(typo(), 'person')?.seal?.contentHash;
      const again = only(merge(sources, [choose(typoHash)]));
      expect(again.conflicts[0]?.candidates.map((c) => c.version).sort()).toEqual([2, 3]);
    });
  });

  it('resolves the conflict by a recorded decision and drops the other version', () => {
    const chosen = latestSealed(competingPerson(), 'person')?.seal?.contentHash ?? '';
    const decision: MergeDecision = {
      kind: 'chooseVersion',
      questionnaireId: QUESTIONNAIRE_ID,
      role: 'person',
      contentHash: chosen,
    };
    const group = only(
      merge(
        [
          { questionnaire: personSigned(), fileSha256: sha('1') },
          { questionnaire: competingPerson(), fileSha256: sha('2') },
        ],
        [decision],
      ),
    );
    const q = merged(group);
    expect(q.parts.person?.map((p) => p.seal?.contentHash)).toEqual([chosen]);
    expect(q.mergeRecord?.decisions).toEqual([decision]);
    expect(noteCodes(group)).toEqual(['versionChosen@person']);
    expect(verifyQuestionnaire(q, { registry }).level).toBe('ok');
  });

  // Audit 2026-11-14: decisions carried in merged files and the human's new ones were sorted by hash
  // and the first choice for a role won — a new choice could lose against an older one, and two
  // files with opposite choices were settled by the app without a word.
  describe('choices carried in merged files', () => {
    const hashOf = (q: Questionnaire) => latestSealed(q, 'person')?.seal?.contentHash ?? '';
    const choose = (contentHash: string): MergeDecision => ({
      kind: 'chooseVersion',
      questionnaireId: QUESTIONNAIRE_ID,
      role: 'person',
      contentHash,
    });
    const versions = [personSigned(), competingPerson()].sort((a, b) =>
      hashOf(a) < hashOf(b) ? -1 : 1,
    );
    const [lower, higher] = versions as [Questionnaire, Questionnaire];
    const both = (): MergeSource[] => [
      { questionnaire: personSigned(), fileSha256: sha('1') },
      { questionnaire: competingPerson(), fileSha256: sha('2') },
    ];
    const mergedChoosing = (q: Questionnaire) => merged(only(merge(both(), [choose(hashOf(q))])));

    it('lets a new choice replace the one a merged file carries', () => {
      const group = only(
        merge(
          [
            { questionnaire: mergedChoosing(lower), fileSha256: sha('3') },
            { questionnaire: higher, fileSha256: sha('4') },
          ],
          [choose(hashOf(higher))],
        ),
      );
      expect(group.conflicts).toEqual([]);
      const q = merged(group);
      expect(q.parts.person?.map((p) => p.seal?.contentHash)).toEqual([hashOf(higher)]);
      expect(q.mergeRecord?.decisions).toEqual([choose(hashOf(higher))]);
    });

    // Safety net of December 2026: a station continued a merged file on two devices. The record of the
    // choice named only the old sources, so the version decided against was asked about again — and
    // the file that brought it stood nowhere.
    it('keeps a choice between continuations of one merged file', () => {
      /** As the Kanzlei saves it: every version received (withKanzleiReceipts). */
      const received = (group: MergeGroup, digit: string): MergeSource => {
        const q = merged(group);
        return { questionnaire: ok(addReceipt(q, kanzleiReceipt(q))), fileSha256: sha(digit) };
      };
      const base = received(
        only(
          merge([
            { questionnaire: personSigned(), fileSha256: sha('1') },
            { questionnaire: withEmployer(personSigned()), fileSha256: sha('2') },
          ]),
        ),
        '3',
      );
      const continued = (nachname: string, digit: string): MergeSource => {
        const draft = ok(startPart(base.questionnaire, form, 'person'));
        const q = ok(setValue(draft, form, 'person', 'nachname', nachname));
        const input = personSealInput({ nonce: digit.repeat(32) });
        return { questionnaire: ok(sealPart(q, form, 'person', input)), fileSha256: sha(digit) };
      };
      const sourcesOf = ({ questionnaire }: MergeSource) =>
        questionnaire.mergeRecord?.sources.map((s) => s.fileSha256);
      const [phone, pc, late] = [
        continued('Am Handy', '5'),
        continued('Am PC', '6'),
        continued('Später', '7'),
      ];
      expect(only(merge([phone, pc])).conflicts.map((c) => c.code)).toEqual(['versionConflict']);

      const choice = choose(hashOf(phone.questionnaire));
      const chosen = received(only(merge([phone, pc], [choice])), '8');
      expect(sourcesOf(chosen)).toEqual(['1', '2', '5', '6'].map(sha));
      for (const files of [[pc], [pc, phone]]) {
        const again = only(merge([chosen, ...files]));
        expect(again.conflicts).toEqual([]);
        expect(hashOf(merged(again))).toBe(hashOf(phone.questionnaire));
        expect(noteCodes(again)).toContain('versionChosen@person');
        expect(merged(again).mergeRecord).toEqual(chosen.questionnaire.mergeRecord);
      }
      // A version that arrives later is still a conflict, and may win.
      expect(only(merge([chosen, pc, late])).conflicts.map((c) => c.code)).toEqual([
        'versionConflict',
      ]);
      // A version that first went into the merged file and was decided against later stays settled.
      const other = choose(hashOf(late.questionnaire));
      const changed = received(only(merge([chosen, late], [other])), '9');
      const last = only(merge([changed, phone, pc]));
      expect(last.conflicts).toEqual([]);
      expect(hashOf(merged(last))).toBe(hashOf(late.questionnaire));
      // So does one that a merged file brings along: the record names the files that one was made of.
      const before = received(only(merge([pc, base])), 'a');
      const after = received(only(merge([before, phone], [choice])), 'b');
      expect(sourcesOf(after)).not.toContain(before.fileSha256);
      const both = only(merge([after, before]));
      expect(both.conflicts).toEqual([]);
      expect(hashOf(merged(both))).toBe(hashOf(phone.questionnaire));
    });

    it('shows opposite choices of two merged files as a conflict instead of picking one', () => {
      const group = only(
        merge([
          { questionnaire: mergedChoosing(lower), fileSha256: sha('3') },
          { questionnaire: mergedChoosing(higher), fileSha256: sha('4') },
        ]),
      );
      expect(group.conflicts.map((c) => c.code)).toEqual(['versionConflict']);
    });

    // Loops 2 and 3 of the audit: two questionnaires each resolved by a choice, then linked. The
    // two earlier choices compete — neither may win silently (loop 3: the smaller id's did, as the
    // group took its id). A choice made for the joined group replaces both (kanzlei `decide` with the
    // group's ids, as the conflict view sends it) and holds, whichever candidate it names.
    describe('two questionnaires joined after each had its choice', () => {
      const personIn = (id: string, nachname: string, nonce: string) => {
        let q = ok(startPart(createQuestionnaire(id, form), form, 'person'));
        q = fill(q, 'person', { ...PERSON_VALUES, nachname });
        return ok(sealPart(q, form, 'person', personSealInput({ nonce: nonce.repeat(32) })));
      };
      const a = [
        personIn(QUESTIONNAIRE_ID, 'Muster', 'a'),
        personIn(QUESTIONNAIRE_ID, 'Muster-A', 'b'),
      ];
      const b = [personIn(OTHER_ID, 'Muster', 'c'), personIn(OTHER_ID, 'Muster-B', 'd')];
      const sources = [...a, ...b].map((questionnaire, i) => ({
        questionnaire,
        fileSha256: sha(String(i + 1)),
      }));
      const groupId = QUESTIONNAIRE_ID < OTHER_ID ? QUESTIONNAIRE_ID : OTHER_ID;
      const pick = (id: string, q: Questionnaire): MergeDecision => ({
        kind: 'chooseVersion',
        questionnaireId: id,
        role: 'person',
        contentHash: hashOf(q),
      });
      const link: MergeDecision = { kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID, OTHER_ID] };
      const before = [
        pick(QUESTIONNAIRE_ID, a[1] as Questionnaire),
        pick(OTHER_ID, b[1] as Questionnaire),
        link,
      ];

      it('shows the conflict again instead of keeping one of the earlier choices', () => {
        const group = only(merge(sources, before));
        expect(group.conflicts.map((c) => c.code)).toEqual(['versionConflict']);
      });

      it('keeps links, other roles and other questionnaires when a group choice is made', () => {
        const other: MergeDecision = {
          kind: 'chooseVersion',
          questionnaireId: OTHER_ID,
          role: 'arbeitgeber',
          contentHash: sha('7'),
        };
        const outside: MergeDecision = {
          kind: 'chooseVersion',
          questionnaireId: '00000000-0000-4000-8000-000000000001',
          role: 'person',
          contentHash: sha('8'),
        };
        const inbox = decide(
          { ...EMPTY_INBOX, decisions: [...before, other, outside] },
          pick(groupId, a[0] as Questionnaire),
          [QUESTIONNAIRE_ID, OTHER_ID],
        );
        expect(inbox.decisions).toEqual([
          link,
          other,
          outside,
          pick(groupId, a[0] as Questionnaire),
        ]);
      });

      it('lets a choice made for the joined group hold, whichever candidate it names', () => {
        for (const candidate of [...a, ...b]) {
          // The ids the conflict view sends: the group's sourceIds.
          const { sourceIds } = only(merge(sources, before));
          expect(sourceIds).toEqual([QUESTIONNAIRE_ID, OTHER_ID].sort());
          const inbox = decide(
            { ...EMPTY_INBOX, decisions: before },
            pick(groupId, candidate),
            sourceIds,
          );
          const group = only(merge(sources, [...inbox.decisions]));
          expect(group.conflicts.map((c) => c.code)).toEqual([]);
          expect(merged(group).parts.person?.map((p) => p.seal?.contentHash)).toEqual([
            hashOf(candidate),
          ]);
        }
      });
    });

    it('keeps a carried choice when nothing contradicts it', () => {
      const group = only(merge([{ questionnaire: mergedChoosing(higher), fileSha256: sha('3') }]));
      expect(merged(group).mergeRecord?.decisions).toEqual([choose(hashOf(higher))]);
    });

    // Audit 2026-12-24: a choice carried in a file settled versions nobody had compared it with — a
    // third version arriving later was dropped without a question, and a crafted record let the
    // sender's own version win.
    describe('against versions that arrive later', () => {
      const third = () => competingPerson('Dritte Fassung', '9');
      const mergedFile = () => ({ questionnaire: mergedChoosing(lower), fileSha256: sha('3') });

      it('settles a version of the merge it was made in, and says where the choice comes from', () => {
        const group = only(merge([mergedFile(), ...both()]));
        expect(group.conflicts).toEqual([]);
        expect(merged(group).parts.person?.map((p) => p.seal?.contentHash)).toEqual([
          hashOf(lower),
        ]);
        expect(group.notes.find((n) => n.code === 'versionChosen')?.detail).toContain(
          'ausgewählt in einer eingelesenen Datei',
        );
      });

      it('shows the conflict for a version that merge did not know', () => {
        const later = { questionnaire: third(), fileSha256: sha('5') };
        const group = only(merge([mergedFile(), later]));
        expect(group.conflicts.map((c) => c.code)).toEqual(['versionConflict']);
        expect(group.conflicts[0]?.candidates.map((c) => c.contentHash).sort()).toEqual(
          [hashOf(lower), hashOf(third())].sort(),
        );
        expect(group.questionnaire).toBeUndefined();

        const chosen = only(merge([mergedFile(), later], [choose(hashOf(lower))]));
        expect(chosen.conflicts).toEqual([]);
        const detail = chosen.notes.find((n) => n.code === 'versionChosen')?.detail;
        expect(detail).not.toContain('ausgewählt in einer eingelesenen Datei');
      });

      it('lets no record of another file choose the own version of its sender', () => {
        const own = third();
        const mergeRecord = {
          sources: [{ fileSha256: sha('8'), questionnaireId: QUESTIONNAIRE_ID }],
          decisions: [choose(hashOf(own))],
        };
        const crafted = { ...own, mergeRecord };
        const group = only(
          merge([
            {
              questionnaire: { ...crafted, mergeHash: mergeHashOf(crafted) },
              fileSha256: sha('7'),
            },
            { questionnaire: personSigned(), fileSha256: sha('1') },
          ]),
        );
        expect(group.conflicts.map((c) => c.code)).toEqual(['versionConflict']);
      });
    });

    // Audit 2026-12-24: the carried choice of a version left out as altered blocked the group with
    // „Die ausgewählte Fassung gibt es … nicht“ — nothing to choose and no own decision to withdraw.
    describe('of a version that was altered afterwards', () => {
      const altered = (): MergeSource => {
        const questionnaire = structuredClone(mergedChoosing(lower));
        const part = latestSealed(questionnaire, 'person');
        if (!part) throw new Error('no part');
        part.data.nachname = 'Nachträglich';
        return { questionnaire, fileSha256: sha('3') };
      };

      it('lets the unaltered version of another file hold, without recording the choice', () => {
        const group = only(merge([altered(), { questionnaire: higher, fileSha256: sha('4') }]));
        expect(group.conflicts).toEqual([]);
        expect(noteCodes(group)).toEqual(['invalidExcluded@person']);
        const q = merged(group);
        expect(q.parts.person?.map((p) => p.seal?.contentHash)).toEqual([hashOf(higher)]);
        expect(q.mergeRecord?.decisions).toEqual([]);
        expect(verifyQuestionnaire(q, { registry }).level).toBe('ok');
      });

      it('shows competing unaltered versions as a conflict to choose from', () => {
        const third = {
          questionnaire: competingPerson('Dritte Fassung', '9'),
          fileSha256: sha('5'),
        };
        const group = only(
          merge([altered(), { questionnaire: higher, fileSha256: sha('4') }, third]),
        );
        expect(group.conflicts.map((c) => c.code)).toEqual(['versionConflict']);
        expect(group.conflicts[0]?.candidates).toHaveLength(2);
      });

      it('still reports an own choice of that version', () => {
        const group = only(
          merge(
            [altered(), { questionnaire: higher, fileSha256: sha('4') }],
            [choose(hashOf(lower))],
          ),
        );
        expect(group.conflicts.map((c) => c.code)).toEqual(['choiceInvalid']);
      });
    });
  });

  it('reports a choice that names no present version', () => {
    const group = only(
      merge(
        [
          { questionnaire: personSigned(), fileSha256: sha('1') },
          { questionnaire: competingPerson(), fileSha256: sha('2') },
        ],
        [
          {
            kind: 'chooseVersion',
            questionnaireId: QUESTIONNAIRE_ID,
            role: 'person',
            contentHash: sha('9'),
          },
        ],
      ),
    );
    expect(group.conflicts.map((c) => c.code)).toEqual(['choiceInvalid']);
  });

  it('refuses different form versions under one id', () => {
    const group = only(
      merge([
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: minorSigned(guardianForm()), fileSha256: sha('2') },
      ]),
    );
    expect(group.conflicts.map((c) => c.code)).toEqual(['formMismatch']);
    expect(group.questionnaire).toBeUndefined();
  });
});

describe('mergeSources — what is left out', () => {
  it('ignores open drafts', () => {
    const withDraft = ok(startPart(personSigned(), form, 'arbeitgeber'));
    const group = only(merge([{ questionnaire: withDraft, fileSha256: sha('1') }]));
    expect(Object.keys(merged(group).parts)).toEqual(['person']);
    expect(noteCodes(group)).toEqual(['draftIgnored@arbeitgeber']);
  });

  // Audit 2026-12-24: every part searched all verdicts of its file, and every draft got a note of its
  // own, so a crafted file blocked the Kanzlei station for seconds at every change of the inbox.
  it('names the open drafts of a role once per file, however many a file carries', () => {
    const draft = { role: 'arbeitgeber', status: 'draft' as const, data: {} };
    const crafted: Questionnaire = {
      ...personSigned(),
      parts: { ...personSigned().parts, arbeitgeber: Array.from({ length: 40_000 }, () => draft) },
    };
    const started = performance.now();
    const group = only(
      merge([
        { questionnaire: crafted, fileSha256: sha('1') },
        {
          questionnaire: ok(startPart(personSigned(), form, 'arbeitgeber')),
          fileSha256: sha('2'),
        },
      ]),
    );
    expect(performance.now() - started).toBeLessThan(2000);
    expect(Object.keys(merged(group).parts)).toEqual(['person']);
    expect(noteCodes(group).filter((code) => code.startsWith('draftIgnored'))).toEqual([
      'draftIgnored@arbeitgeber',
      'draftIgnored@arbeitgeber',
    ]);
  });

  it('leaves out an altered copy and keeps the intact one', () => {
    const tampered = structuredClone(personSigned());
    const person = tampered.parts.person?.[0];
    if (person) person.data.nachname = 'Mustermann';
    const group = only(
      merge([
        { questionnaire: tampered, fileSha256: sha('1') },
        { questionnaire: personSigned(), fileSha256: sha('2') },
      ]),
    );
    expect(merged(group).parts.person?.[0]?.data.nachname).toBe('Musterfrau');
    expect(group.notes).toEqual([
      {
        code: 'invalidExcluded',
        role: 'person',
        detail: ['Beschäftigte Person', 'Fassung 1', 'Nach dem Abschluss geändert'],
      },
    ]);
  });

  it('reports a version whose predecessor is missing', () => {
    const both = resignedAtEmployer();
    const tampered = structuredClone(both);
    const v1 = tampered.parts.person?.[0];
    if (v1) v1.data.nachname = 'Mustermann';
    const group = only(merge([{ questionnaire: tampered, fileSha256: sha('1') }]));
    expect(group.conflicts.map((c) => `${c.code}@${c.role ?? '-'}`)).toEqual([
      'chainIncomplete@person',
    ]);
  });

  it('does not trust a merged file whose merge record was altered', () => {
    const first = merged(
      only(
        merge([
          { questionnaire: personSigned(), fileSha256: sha('1') },
          { questionnaire: withEmployer(personSigned()), fileSha256: sha('2') },
        ]),
      ),
    );
    const altered = structuredClone(first);
    altered.mergeRecord?.sources.pop();
    const group = only(merge([{ questionnaire: altered, fileSha256: sha('3') }]));
    expect(merged(group).parts).toEqual({});
    expect(
      group.notes.every(
        (n) =>
          n.code === 'invalidExcluded' &&
          n.detail.includes('Der Zusammenführungsvermerk passt nicht mehr zu seinem Hash'),
      ),
    ).toBe(true);
    expect(group.notes).toHaveLength(2);
  });
});

describe('mergeSources — questionnaires without a shared id', () => {
  it('proposes joining parts whose names agree, but does not join them', () => {
    const result = merge([
      { questionnaire: personSigned(), fileSha256: sha('1') },
      { questionnaire: employerSeparately(), fileSha256: sha('2') },
    ]);
    expect(result.groups).toHaveLength(2);
    expect(result.proposals).toEqual([
      { questionnaireIds: [QUESTIONNAIRE_ID, OTHER_ID], matchKeys: ['Nachname'] },
    ]);
  });

  it('proposes nothing when the names differ', () => {
    const result = merge([
      { questionnaire: personSigned(), fileSha256: sha('1') },
      { questionnaire: employerSeparately('Beispiel'), fileSha256: sha('2') },
    ]);
    expect(result.proposals).toEqual([]);
  });

  it('joins them on a link decision; verification marks the missing cryptographic link', () => {
    const link: MergeDecision = { kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID, OTHER_ID] };
    const result = merge(
      [
        { questionnaire: personSigned(), fileSha256: sha('1') },
        { questionnaire: employerSeparately(), fileSha256: sha('2') },
      ],
      [link],
    );
    const group = only(result);
    const q = merged(group);
    expect(q.questionnaireId).toBe(QUESTIONNAIRE_ID < OTHER_ID ? QUESTIONNAIRE_ID : OTHER_ID);
    expect(group.sourceIds).toEqual([QUESTIONNAIRE_ID, OTHER_ID].sort());
    expect(noteCodes(group)).toEqual(['linked@-']);
    expect(result.proposals).toEqual([]);
    const verdict = verifyQuestionnaire(q, { registry });
    expect(verdict.level).toBe('warnings');
    expect(
      verdict.parts.flatMap((p) => p.findings.map((f) => `${f.code}@${f.role ?? '-'}`)),
    ).toEqual(['linkedByDecision@arbeitgeber']);
  });

  // Loop 4 of the audit: a merged file whose record was altered is not trusted, so its links join
  // nothing — but its linked ids still went into the group's sourceIds, and a choice made there
  // (kanzlei `decide` with those ids) removed another group's choice.
  it('names only trusted links among the ids of a group', () => {
    const link: MergeDecision = { kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID, OTHER_ID] };
    const joined = merged(
      only(
        merge(
          [
            { questionnaire: personSigned(), fileSha256: sha('1') },
            { questionnaire: employerSeparately(), fileSha256: sha('2') },
          ],
          [link],
        ),
      ),
    );
    const altered = { ...joined, mergeHash: sha('f') };
    const result = merge([
      { questionnaire: altered, fileSha256: sha('3') },
      { questionnaire: employerSeparately(), fileSha256: sha('4') },
    ]);
    const own = result.groups.find((g) => g.questionnaireId === joined.questionnaireId);
    expect(own?.sourceIds).toEqual([joined.questionnaireId]);
  });

  it('keeps the link when the merged file is merged again', () => {
    const link: MergeDecision = { kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID, OTHER_ID] };
    const once = merged(
      only(
        merge(
          [
            { questionnaire: personSigned(), fileSha256: sha('1') },
            { questionnaire: employerSeparately(), fileSha256: sha('2') },
          ],
          [link],
        ),
      ),
    );
    const again = merged(only(merge([{ questionnaire: once, fileSha256: sha('7') }])));
    expect(canonicalize(again)).toBe(canonicalize(once));
  });
});

// Audit 2026-12-24: a crafted merge record (its hash needs no secret) froze the Kanzlei station on
// every change of the inbox — for 20 seconds and more, growing with the square of the entries.
describe('mergeSources — crafted files', () => {
  const withDecisions = (decisions: MergeDecision[]): MergeSource => {
    const mergeRecord = {
      sources: [{ fileSha256: sha('8'), questionnaireId: QUESTIONNAIRE_ID }],
      decisions,
    };
    const crafted = { ...personSigned(), mergeRecord };
    return { questionnaire: { ...crafted, mergeHash: mergeHashOf(crafted) }, fileSha256: sha('1') };
  };
  const hex = (i: number, digits: number) => i.toString(16).padStart(digits, '0');
  const timed = (run: () => void) => {
    const started = performance.now();
    run();
    return performance.now() - started;
  };

  it('settles thousands of carried choices for one role at once, next to an own decision', () => {
    const source = withDecisions(
      Array.from({ length: 2000 }, (_, i) => ({
        kind: 'chooseVersion',
        questionnaireId: QUESTIONNAIRE_ID,
        role: 'person',
        contentHash: hex(i, 64),
      })),
    );
    const own: MergeDecision = { kind: 'link', questionnaireIds: [OTHER_ID, QUESTIONNAIRE_ID] };
    const elapsed = timed(() => {
      const group = only(merge([source], [own]));
      // Choices that name different versions hold none.
      expect(merged(group).mergeRecord?.decisions).toEqual([own]);
    });
    expect(elapsed).toBeLessThan(3000);
  });

  it('joins thousands of linked ids at once, listed from the largest to the smallest', () => {
    const ids = Array.from(
      { length: 20000 },
      (_, i) => `${hex(20000 - i, 8)}-0000-4000-8000-000000000000`,
    );
    const source = withDecisions([{ kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID, ...ids] }]);
    const elapsed = timed(() => {
      expect(only(merge([source])).questionnaireId).toBe(ids.at(-1));
    });
    expect(elapsed).toBeLessThan(3000);
  });

  // The same audit: every changed field looked up all fields of the form anew.
  it('names thousands of changed fields at once', () => {
    const count = 8000;
    const { definition } = form;
    const [section] = definition.sections;
    if (!section) throw new Error('no section');
    const added = Array.from({ length: count }, (_, i) => ({
      id: `f${i}`,
      role: 'person',
      type: 'text' as const,
      label: `Feld ${i}`,
      required: false,
      purpose: 'F',
    }));
    const large = {
      ...definition,
      sections: [...definition.sections, { ...section, fields: added }],
    };
    const hash = definitionHash(large);
    const q = structuredClone(newVersion());
    q.form.definitionHash = hash;
    delete q.parts.arbeitgeber;
    let previous: string | undefined;
    q.parts.person?.forEach(({ seal, data }, version) => {
      if (!seal) throw new Error('not sealed');
      const { payload } = seal;
      payload.form.definitionHash = hash;
      if (previous !== undefined) payload.supersedes = previous;
      for (const { id } of added) data[id] = `Wert ${version}`;
      payload.fieldHashes = Object.fromEntries(
        Object.entries(data).map(([id, value]) => [id, fieldHash(payload.nonce, id, value)]),
      );
      previous = seal.contentHash = contentHashOf(payload);
    });
    let group: MergeGroup | undefined;
    const elapsed = timed(() => {
      group = only(
        mergeSources([{ questionnaire: q, fileSha256: sha('1') }], {
          registry: registryOf([{ definition: large, definitionHash: hash }]),
        }),
      );
    });
    expect(elapsed).toBeLessThan(3000);
    const newer = group?.notes.find((n) => n.code === 'newerVersionWins');
    expect(newer?.detail[2]).toBe(
      `geändert: Bemerkungen, ${added.map((field) => field.label).join(', ')}`,
    );
  });

  // The same audit: a note for each of hundreds of versions repeated a label of any length, so the
  // Kanzlei station got hundreds of millions of characters to show.
  it('names only the newest of many versions and cuts long labels', () => {
    const { definition } = form;
    const long = {
      ...definition,
      roles: definition.roles.map((role) => ({ ...role, label: 'R'.repeat(50_000) })),
      sections: definition.sections.map((section) => ({
        ...section,
        fields: section.fields.map((field) =>
          field.id === 'bemerkungen' ? { ...field, label: 'L'.repeat(50_000) } : field,
        ),
      })),
    };
    const hash = definitionHash(long);
    const q = structuredClone(personSigned());
    q.form.definitionHash = hash;
    const first = q.parts.person?.[0];
    if (!first) throw new Error('no part');
    let previous: string | undefined;
    q.parts.person = Array.from({ length: 60 }, (_, i) => {
      const part = structuredClone(first);
      if (!part.seal) throw new Error('not sealed');
      const { payload } = part.seal;
      payload.version = i + 1;
      payload.form.definitionHash = hash;
      if (previous !== undefined) payload.supersedes = previous;
      part.data.bemerkungen = `Wert ${i}`;
      payload.fieldHashes.bemerkungen = fieldHash(payload.nonce, 'bemerkungen', `Wert ${i}`);
      previous = part.seal.contentHash = contentHashOf(payload);
      return part;
    });
    const long60 = registryOf([{ definition: long, definitionHash: hash }]);
    const group = only(
      mergeSources([{ questionnaire: q, fileSha256: sha('1') }], { registry: long60 }),
    );
    expect(merged(group).parts.person).toHaveLength(60);
    expect(group.notes).toHaveLength(21);
    const role = `${'R'.repeat(200)}…`;
    expect(group.notes[0]).toEqual({
      code: 'newerVersionWins',
      role: 'person',
      detail: [role, '39 weitere, hier nicht einzeln genannt'],
    });
    expect(group.notes[1]?.detail[1]).toMatch(/^Fassung 41 .* ersetzt Fassung 40 /);
    expect(group.notes.at(-1)?.detail[1]).toMatch(/^Fassung 60 .* ersetzt Fassung 59 /);
    expect(group.notes.at(-1)?.detail[2]).toBe(`geändert: ${'L'.repeat(200)}…`);

    // Altered copies are left out with a note each; those are bounded alike.
    for (const part of q.parts.person) part.data.bemerkungen = 'verändert';
    const altered = only(
      mergeSources([{ questionnaire: q, fileSha256: sha('1') }], { registry: long60 }),
    );
    expect(altered.notes).toHaveLength(21);
    expect(altered.notes[0]?.detail).toEqual([role, '40 weitere, hier nicht einzeln genannt']);
  });

  it('compares two long answers once, however many match keys name them', () => {
    const { definition } = form;
    const [key] = definition.matchKeys;
    if (!key) throw new Error('no match key');
    const many = {
      ...definition,
      matchKeys: Array.from({ length: 8000 }, () => key),
      consistencyRules: [],
    };
    const hash = definitionHash(many);
    const withLongName = (source: Questionnaire, role: string, name: string) => {
      const q = structuredClone(source);
      q.form.definitionHash = hash;
      const part = q.parts[role]?.[0];
      const id = key.fields[role];
      if (!part?.seal || id === undefined) throw new Error('no part');
      const { payload } = part.seal;
      payload.form.definitionHash = hash;
      part.data[id] = name;
      payload.fieldHashes[id] = fieldHash(payload.nonce, id, name);
      part.seal.contentHash = contentHashOf(payload);
      return q;
    };
    const sources = [
      withLongName(personSigned(), 'person', 'A'.repeat(450_000)),
      withLongName(employerSeparately(), 'arbeitgeber', 'a'.repeat(450_000)),
    ].map((questionnaire, i) => ({ questionnaire, fileSha256: sha(`${i + 1}`) }));
    let result: MergeResult | undefined;
    const elapsed = timed(() => {
      result = mergeSources(sources, {
        registry: registryOf([{ definition: many, definitionHash: hash }]),
      });
    });
    expect(result?.proposals.map((p) => p.matchKeys.length)).toEqual([8000]);
    expect(elapsed).toBeLessThan(1500);
  });
});

describe('mergeSources — properties', () => {
  const a: MergeSource = { questionnaire: personSigned(), fileSha256: sha('1') };
  const b: MergeSource = { questionnaire: withEmployer(personSigned()), fileSha256: sha('2') };
  const withReceipt = withEmployer(personSigned());
  const c: MergeSource = {
    questionnaire: ok(addReceipt(withReceipt, kanzleiReceipt(withReceipt))),
    fileSha256: sha('3'),
  };

  it('is associative: merging a merged file with more files equals merging all at once', () => {
    const ab = merged(only(merge([a, b])));
    const stepwise = merged(only(merge([{ questionnaire: ab, fileSha256: sha('8') }, c])));
    const atOnce = merged(only(merge([a, b, c])));
    expect(canonicalize(stepwise)).toBe(canonicalize(atOnce));
  });

  it('does not depend on the order of the files', () => {
    expect(canonicalize(merged(only(merge([c, b, a]))))).toBe(
      canonicalize(merged(only(merge([a, b, c])))),
    );
  });

  it('is idempotent: merging the result again changes nothing', () => {
    const once = merged(only(merge([a, b, c])));
    expect(canonicalize(merged(only(merge([{ questionnaire: once, fileSha256: sha('9') }]))))).toBe(
      canonicalize(once),
    );
  });

  it('keeps every receipt and protects record and receipts by the merge hash', () => {
    const q = merged(only(merge([a, b, c])));
    expect(q.receipts).toHaveLength(1);
    const altered = structuredClone(q);
    const receipt = altered.receipts[0];
    if (receipt) receipt.station = 'Jemand anderes';
    expect(verifyQuestionnaire(altered, { registry }).findings.map((f) => f.code)).toContain(
      'mergeAltered',
    );
  });
});

describe('mergeSources — contradictions and gaps', () => {
  it('shows a contradicting name and the missing employer part', () => {
    const group = only(merge([{ questionnaire: personSigned(), fileSha256: sha('1') }]));
    expect(group.gaps.map((g) => g.code)).toEqual(['roleMissing']);
    let q = ok(startPart(personSigned(), form, 'arbeitgeber'));
    q = fill(q, 'arbeitgeber', {
      agNachname: 'Mustermann',
      eintritt: '01.11.2026',
      bruttoMonat: '1',
    });
    q = ok(
      sealPart(q, form, 'arbeitgeber', {
        nonce: 'e'.repeat(32),
        systemNote: note('2026-10-30T08:30:00.000+01:00', '2026-10-30T07:30:00.000Z'),
        acknowledged: [],
      }),
    );
    const withEmployerName = only(merge([{ questionnaire: q, fileSha256: sha('2') }]));
    expect(withEmployerName.contradictions).toEqual([
      {
        message: 'Der Nachname weicht zwischen den Angaben ab.',
        fields: ['nachname', 'agNachname'],
        values: ['Musterfrau', 'Mustermann'],
      },
    ]);
    expect(withEmployerName.gaps).toEqual([]);
  });

  it('treats a name differing only in case as no contradiction', () => {
    let q = ok(startPart(personSigned(), form, 'arbeitgeber'));
    q = fill(q, 'arbeitgeber', {
      agNachname: 'MUSTERFRAU',
      eintritt: '01.11.2026',
      bruttoMonat: '1',
    });
    q = ok(
      sealPart(q, form, 'arbeitgeber', {
        nonce: 'e'.repeat(32),
        systemNote: note('2026-10-30T08:30:00.000+01:00', '2026-10-30T07:30:00.000Z'),
        acknowledged: [],
      }),
    );
    expect(only(merge([{ questionnaire: q, fileSha256: sha('2') }])).contradictions).toEqual([]);
  });
});

describe('merged files on disk', () => {
  const link: MergeDecision = { kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID, OTHER_ID] };
  const linked = () =>
    merged(
      only(
        merge(
          [
            { questionnaire: personSigned(), fileSha256: sha('1') },
            { questionnaire: employerSeparately(), fileSha256: sha('2') },
          ],
          [link],
        ),
      ),
    );

  it('decode without any change, decisions included', () => {
    const raw: unknown = JSON.parse(JSON.stringify(linked()));
    const result = decodeQuestionnaire(raw);
    expect(result.ok ? [] : result.issues).toEqual([]);
    if (result.ok) expect(canonicalize(result.questionnaire)).toBe(canonicalize(raw));
  });

  it.each<[string, unknown, string]>([
    [
      'a link with one id',
      { kind: 'link', questionnaireIds: [QUESTIONNAIRE_ID] },
      'needs at least 2',
    ],
    [
      'a link naming an id twice',
      { kind: 'link', questionnaireIds: [OTHER_ID, OTHER_ID] },
      'twice',
    ],
    ['an unknown decision', { kind: 'override', questionnaireIds: [] }, 'link'],
    [
      'a choice without hash',
      { kind: 'chooseVersion', questionnaireId: QUESTIONNAIRE_ID, role: 'person' },
      'missing required property',
    ],
  ])('reject %s', (_label, decision, message) => {
    const raw = JSON.parse(JSON.stringify(linked())) as { mergeRecord: { decisions: unknown[] } };
    raw.mergeRecord.decisions = [decision];
    const result = decodeQuestionnaire(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.message).join(' ')).toContain(message);
  });
});
