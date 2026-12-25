import {
  PERSON_VALUES,
  QUESTIONNAIRE_ID,
  beispielForm,
  beispielRegistry,
  fill,
  newVersion,
  ok,
  personSealInput,
  personSigned,
  twoRoles,
  withEmployer,
} from '../../tests/support/sample';
import { buildFormRegistry, definitionHash, registryOf } from './formRegistry';
import type { Part, Questionnaire } from './model';
import { addReceipt, createQuestionnaire, sealPart, startPart } from './questionnaire';
import { contentHashOf, fieldHash, strokesHashOf } from './seal';
import { encodeStrokes } from './strokes';
import {
  FINDING_MESSAGES,
  FINDING_SEVERITY,
  LEVEL_LABELS,
  allFindings,
  findingInShort,
  findingLines,
  verifyQuestionnaire,
  type FindingCode,
  type Verdict,
} from './verify';

const registry = beispielRegistry();

function verify(q: Questionnaire): Verdict {
  return verifyQuestionnaire(q, { registry });
}

function levels(verdict: Verdict): Record<string, string> {
  return Object.fromEntries(verdict.parts.map((p) => [`${p.role}#${p.position}`, p.level]));
}

function codes(verdict: Verdict): string[] {
  return allFindings(verdict).map((f) => (f.role ? `${f.code}@${f.role}` : f.code));
}

function versionOf(q: Questionnaire, role: string, index = 0): Part {
  const part = q.parts[role]?.[index];
  if (!part) throw new Error(`no part ${role}#${index}`);
  return part;
}

function sealOf(part: Part) {
  if (!part.seal) throw new Error('not sealed');
  return part.seal;
}

/** Re-seals a tampered payload so that level 1 holds again — what a deliberate forger would do. */
function forgeReseal(part: Part): void {
  const seal = sealOf(part);
  seal.payload.fieldHashes = Object.fromEntries(
    Object.entries(part.data).map(([id, value]) => [id, fieldHash(seal.payload.nonce, id, value)]),
  );
  seal.contentHash = contentHashOf(seal.payload);
}

/** Versions of the person's part, each chained to the one before, none confirming the added notices. */
function manyNotices(notices: number, versions: number) {
  const { definition } = beispielForm();
  const added = Array.from({ length: notices }, (_, i) => ({
    id: `n${i}`,
    role: 'person',
    title: 'T',
    text: 'X',
    acknowledgement: 'read' as const,
    asOf: '2026-01-01',
  }));
  const large = { ...definition, infoBlocks: [...definition.infoBlocks, ...added] };
  const form = { definition: large, definitionHash: definitionHash(large) };
  const questionnaire = structuredClone(personSigned());
  questionnaire.form.definitionHash = form.definitionHash;
  const first = versionOf(questionnaire, 'person');
  sealOf(first).payload.form.definitionHash = form.definitionHash;
  let supersedes: string | undefined;
  questionnaire.parts.person = Array.from({ length: versions }, (_, i) => {
    const part = structuredClone(first);
    const seal = sealOf(part);
    seal.payload.version = i + 1;
    if (supersedes !== undefined) seal.payload.supersedes = supersedes;
    supersedes = seal.contentHash = contentHashOf(seal.payload);
    return part;
  });
  return { form, questionnaire };
}

describe('verifyQuestionnaire — clean scenarios', () => {
  it('confirms both parts of the two-role scenario', () => {
    const verdict = verify(twoRoles());
    expect(verdict.level).toBe('ok');
    expect(allFindings(verdict)).toEqual([]);
    expect(levels(verdict)).toEqual({ 'person#0': 'confirmed', 'arbeitgeber#0': 'confirmed' });
    const person = verdict.parts[0];
    expect(person?.confirmations).toEqual([
      { kind: 'seal', role: 'arbeitgeber' },
      { kind: 'receipt', station: 'Kanzlei', source: 'datev' },
    ]);
    expect(person?.current).toBe(true);
  });

  it('rates a single sealed part as consistent but unconfirmed', () => {
    const verdict = verify(personSigned());
    expect(verdict.level).toBe('ok');
    expect(levels(verdict)).toEqual({ 'person#0': 'consistent' });
  });

  it('rates an open draft as draft', () => {
    const q = ok(startPart(personSigned(), beispielForm(), 'arbeitgeber'));
    expect(levels(verify(q))).toEqual({ 'person#0': 'consistent', 'arbeitgeber#0': 'draft' });
  });

  it('marks a reference to an older version and confirms only that version', () => {
    const verdict = verify(newVersion());
    expect(verdict.level).toBe('warnings');
    expect(levels(verdict)).toEqual({
      'person#0': 'confirmed',
      'person#1': 'consistent',
      'arbeitgeber#0': 'consistent',
    });
    expect(codes(verdict)).toEqual(['referencesOtherVersion@arbeitgeber']);
    // The label, not the form's internal id „person“ (audit 2026-12-25); the id without the form.
    expect(findingLines(verdict)).toEqual([
      'Der Verweis gilt einer älteren Fassung. (Beschäftigte Person, Fassung 1)',
    ]);
    expect(findingLines(verifyQuestionnaire(newVersion()))).toEqual([
      'Der Verweis gilt einer älteren Fassung. (person, Fassung 1)',
    ]);
    expect(verdict.parts.find((p) => p.role === 'person' && p.position === 1)?.current).toBe(true);
  });

  it('works without a registry, but then cannot check against the form', () => {
    expect(verifyQuestionnaire(twoRoles()).level).toBe('ok');
    const empty = buildFormRegistry([], []);
    if (!empty.ok) throw new Error('registry');
    const verdict = verifyQuestionnaire(twoRoles(), { registry: empty.registry });
    expect(verdict.level).toBe('warnings');
    expect(codes(verdict)).toEqual(['unknownDefinition']);
  });
});

describe('verifyQuestionnaire — tamper matrix', () => {
  it.each<[string, (q: Questionnaire) => void, readonly string[]]>([
    [
      'a changed value',
      (q) => {
        versionOf(q, 'person').data.nachname = 'Mustermann';
      },
      ['dataChanged@person'],
    ],
    [
      'a removed value',
      (q) => {
        delete versionOf(q, 'person').data.bemerkungen;
      },
      ['dataChanged@person'],
    ],
    [
      'an added value',
      (q) => {
        versionOf(q, 'person').data.weitereArt2 = 'sv';
      },
      ['dataChanged@person'],
    ],
    [
      'a flipped gate answer',
      (q) => {
        const person = versionOf(q, 'person');
        person.data.weitereBeschaeftigung = false;
      },
      ['dataChanged@person'],
    ],
    [
      'an edited field hash',
      (q) => {
        sealOf(versionOf(q, 'person')).payload.fieldHashes.nachname = '0'.repeat(16);
      },
      ['payloadAltered@person'],
    ],
    [
      'an edited content hash',
      (q) => {
        sealOf(versionOf(q, 'person')).contentHash = 'f'.repeat(64);
      },
      ['payloadAltered@person', 'referencesUnknownPart@arbeitgeber', 'referencesUnknownPart'],
    ],
    [
      'an edited signing time',
      (q) => {
        sealOf(versionOf(q, 'person')).payload.systemNote.signedAtUtc = '2026-10-28T09:15:00.000Z';
      },
      ['payloadAltered@person'],
    ],
    [
      'a swapped signature image',
      (q) => {
        versionOf(q, 'person').signatureStrokes = encodeStrokes([[{ x: 1, y: 1 }]]);
      },
      ['signatureImageChanged@person'],
    ],
    [
      'a removed signature image',
      (q) => {
        delete versionOf(q, 'person').signatureStrokes;
      },
      ['signatureImageChanged@person'],
    ],
    [
      'strokes added to an unsigned part',
      (q) => {
        versionOf(q, 'arbeitgeber').signatureStrokes = '1,1';
      },
      ['signatureImageChanged@arbeitgeber'],
    ],
    [
      'a downgraded status',
      (q) => {
        versionOf(q, 'person').status = 'sealed';
      },
      ['statusMismatch@person'],
    ],
    [
      'a seal removed but status kept',
      (q) => {
        delete versionOf(q, 'arbeitgeber').seal;
      },
      ['statusMismatch@arbeitgeber', 'referencesUnknownPart'],
    ],
    [
      'a part filed under another role',
      (q) => {
        const person = q.parts.person;
        if (!person) throw new Error('no person');
        q.parts.vertretung = person;
        delete q.parts.person;
      },
      [
        'misfiled@vertretung',
        'misfiled@vertretung',
        'referencesUnknownPart@arbeitgeber',
        'referencesUnknownPart',
      ],
    ],
    [
      'another questionnaire id',
      (q) => {
        q.questionnaireId = '11111111-2222-4333-8444-555555555555';
      },
      ['misfiled@person', 'misfiled@arbeitgeber'],
    ],
    [
      'another form version in the container',
      (q) => {
        q.form.version = '1.1.0';
      },
      ['misfiled', 'misfiled@person', 'misfiled@arbeitgeber'],
    ],
    [
      'a receipt for an unknown hash',
      (q) => {
        const ref = q.receipts[0]?.parts[0];
        if (ref) ref.contentHash = 'b'.repeat(64);
      },
      ['referencesUnknownPart'],
    ],
    [
      'a receipt dated before the signature',
      (q) => {
        const receipt = q.receipts[0];
        if (!receipt) throw new Error('no receipt');
        receipt.receivedAtLocal = '2026-10-29T09:00:00.000+01:00';
        receipt.receivedAtUtc = '2026-10-29T08:00:00.000Z';
      },
      ['timeImplausible', 'timeImplausible'],
    ],
    [
      'a receipt with contradicting times',
      (q) => {
        const receipt = q.receipts[0];
        if (receipt) receipt.receivedAtLocal = '2026-11-02T09:00:00.000+02:00';
      },
      ['timeInconsistent'],
    ],
    [
      'a receipt half a year later',
      (q) => {
        const receipt = q.receipts[0];
        if (!receipt) throw new Error('no receipt');
        receipt.receivedAtLocal = '2027-05-02T09:00:00.000+02:00';
        receipt.receivedAtUtc = '2027-05-02T07:00:00.000Z';
      },
      ['staleAtReceipt', 'staleAtReceipt'],
    ],
  ])('detects %s', (_label, tamper, expected) => {
    const q = structuredClone(twoRoles());
    tamper(q);
    const verdict = verify(q);
    expect(codes(verdict).sort()).toEqual([...expected].sort());
    const severeExpected = expected.some(
      (code) => FINDING_SEVERITY[code.split('@')[0] as FindingCode] === 'error',
    );
    expect(verdict.level).toBe(severeExpected ? 'invalid' : 'warnings');
  });

  it('names every finding in a few words, for a note of the Kanzlei', () => {
    for (const [code, message] of Object.entries(FINDING_MESSAGES)) {
      const short = findingInShort(code as FindingCode);
      expect(message.startsWith(short)).toBe(true);
      expect(short.length).toBeGreaterThan(10);
      expect(short).not.toMatch(/[.:]/);
    }
  });

  it('names the changed fields', () => {
    const q = structuredClone(twoRoles());
    versionOf(q, 'person').data.nachname = 'Mustermann';
    delete versionOf(q, 'person').data.bemerkungen;
    const person = verify(q).parts[0];
    expect(person?.level).toBe('invalid');
    expect(person?.fieldDiff).toEqual({
      changed: ['nachname'],
      missing: ['bemerkungen'],
      extra: [],
    });
    expect(person?.findings[0]?.detail).toEqual(['geändert: Nachname', 'fehlt: Bemerkungen']);
  });

  it('detects an answer added to a field that was hidden at sealing', () => {
    const form = beispielForm();
    let q = ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'person'));
    q = fill(q, 'person', { ...PERSON_VALUES, weitereBeschaeftigung: false, weitereArt: null });
    q = structuredClone(ok(sealPart(q, form, 'person', personSealInput())));
    const person = versionOf(q, 'person');
    expect(person.data).not.toHaveProperty('weitereArt');
    expect(codes(verify(q))).toEqual([]);
    person.data.weitereArt = 'minijob';
    const verdict = verify(q);
    expect(codes(verdict)).toEqual(['dataChanged@person']);
    expect(verdict.parts[0]?.fieldDiff?.extra).toEqual(['weitereArt']);
    forgeReseal(person);
    expect(codes(verify(q))).toEqual(['fieldSetMismatch@person']);
  });

  it('does not let an altered part confirm others', () => {
    const q = structuredClone(twoRoles());
    sealOf(versionOf(q, 'arbeitgeber')).contentHash = 'f'.repeat(64);
    const verdict = verify(q);
    expect(verdict.parts[0]?.confirmations).toEqual([
      { kind: 'receipt', station: 'Kanzlei', source: 'datev' },
    ]);
  });

  it('a full re-seal by a forger passes level 1 but loses every confirmation', () => {
    const q = structuredClone(twoRoles());
    const person = versionOf(q, 'person');
    person.data.steuerId = '65929970489';
    forgeReseal(person);
    const verdict = verify(q);
    expect(verdict.parts[0]?.level).toBe('consistent');
    expect(verdict.parts[0]?.confirmations).toEqual([]);
    expect(codes(verdict).sort()).toEqual([
      'referencesUnknownPart',
      'referencesUnknownPart@arbeitgeber',
    ]);
  });

  it('checks the fields against the form when the payload was forged consistently', () => {
    const q = structuredClone(twoRoles());
    const person = versionOf(q, 'person');
    person.data.agNachname = 'Fremdfeld';
    sealOf(person).payload.confirmationText = 'Anderer Text';
    sealOf(person).payload.acknowledgements = [];
    forgeReseal(person);
    expect(codes(verify(q))).toEqual(
      expect.arrayContaining([
        'fieldSetMismatch@person',
        'confirmationTextChanged@person',
        'noticeMismatch@person',
      ]),
    );
  });

  // Audit 2026-12-24: a crafted interim file whose sealed fields are all foreign to its form froze the
  // tab, growing with the square of the fields, and listed every one of them on the screen.
  it('compares tens of thousands of foreign fields at once and names only the first', () => {
    // The quadratic comparison took over 30 s here; the limit leaves room for the measured run
    // of the CI, which is several times slower.
    const count = 100_000;
    const { definition } = beispielForm();
    const [section, ...others] = definition.sections;
    if (!section) throw new Error('no section');
    const added = Array.from({ length: count }, (_, i) => ({
      id: `f${i}`,
      role: 'person',
      type: 'boolean' as const,
      label: 'F',
      required: false,
      purpose: 'F',
    }));
    const large = {
      ...definition,
      sections: [{ ...section, fields: [...section.fields, ...added] }, ...others],
    };
    const form = { definition: large, definitionHash: definitionHash(large) };
    const q = structuredClone(personSigned());
    q.form.definitionHash = form.definitionHash;
    const person = versionOf(q, 'person');
    sealOf(person).payload.form.definitionHash = form.definitionHash;
    person.data = Object.fromEntries(added.map((field) => [field.id.replace('f', 'g'), null]));
    forgeReseal(person);
    const started = performance.now();
    const verdict = verifyQuestionnaire(q, { registry: registryOf([form]) });
    expect(performance.now() - started).toBeLessThan(15_000);
    const finding = verdict.parts[0]?.findings.find((f) => f.code === 'fieldSetMismatch');
    expect(finding?.detail).toHaveLength(11);
    expect(finding?.detail[10]).toMatch(/^… und \d+ weitere$/);
  }, 120_000);

  // Audit 2026-12-24: every changed field and every notice of the form was named, one line of millions
  // of characters.
  it('names only the first of thousands of changed fields and of missing confirmations', () => {
    const q = structuredClone(personSigned());
    const person = versionOf(q, 'person');
    for (let i = 0; i < 5000; i++) person.data[`f${i}`] = null;
    const { fieldDiff, findings } = verify(q).parts[0] ?? {};
    expect(fieldDiff?.extra).toHaveLength(5000);
    expect(findings?.find((f) => f.code === 'dataChanged')?.detail).toEqual([
      ...(fieldDiff?.extra ?? []).slice(0, 10).map((id) => `hinzugefügt: ${id}`),
      '… und 4990 weitere',
    ]);

    const { form, questionnaire } = manyNotices(3000, 1);
    const [verdict] = verifyQuestionnaire(questionnaire, { registry: registryOf([form]) }).parts;
    const notices = verdict?.findings.find((f) => f.code === 'noticeMismatch');
    expect(notices?.detail).toHaveLength(11);
    expect(notices?.detail[10]).toMatch(/^… und \d+ weitere$/);
  });

  it('flags a seal without the required signature', () => {
    const q = structuredClone(twoRoles());
    const person = versionOf(q, 'person');
    delete sealOf(person).payload.signature;
    delete person.signatureStrokes;
    person.status = 'sealed';
    forgeReseal(person);
    expect(codes(verify(q))).toEqual(expect.arrayContaining(['signatureMissing@person']));
  });
});

describe('verifyQuestionnaire — versions and chain', () => {
  it.each<[string, (q: Questionnaire) => void, readonly string[]]>([
    [
      'the older version removed',
      (q) => {
        q.parts.person?.shift();
      },
      ['chainBroken@person', 'referencesUnknownPart@arbeitgeber'],
    ],
    [
      'the versions swapped',
      (q) => {
        q.parts.person?.reverse();
      },
      ['chainBroken@person', 'chainBroken@person'],
    ],
    [
      'a draft before a sealed version',
      (q) => {
        q.parts.person?.unshift({ role: 'person', status: 'draft', data: {} });
      },
      ['draftNotLast@person', 'referencesOtherVersion@arbeitgeber'],
    ],
  ])('detects %s', (_label, tamper, expected) => {
    const q = structuredClone(newVersion());
    tamper(q);
    expect(codes(verify(q)).sort()).toEqual([...expected].sort());
  });

  // Audit 2026-12-24: a file of 47 KB with many versions and a long form of its own held the app for
  // 25 s, on opening and on every render of the overview.
  it('checks a few hundred versions against a form of thousands of notices at once', () => {
    const { form, questionnaire } = manyNotices(6000, 200);
    const started = performance.now();
    const verdict = verifyQuestionnaire(questionnaire, { registry: registryOf([form]) });
    // The check of every version took 10 s here.
    expect(performance.now() - started).toBeLessThan(3000);
    expect(verdict.parts).toHaveLength(200);
    expect(verdict.parts.at(-1)?.findings.map((f) => f.code)).toContain('noticeMismatch');
  }, 120_000);

  it('checks the newest 20 versions of a role against the form and says so', () => {
    const { form, questionnaire } = manyNotices(1, 21);
    const against = (q: Questionnaire) => verifyQuestionnaire(q, { registry: registryOf([form]) });
    const verdict = against(questionnaire);
    const mismatched = verdict.parts.filter((part) =>
      part.findings.some((f) => f.code === 'noticeMismatch'),
    );
    expect(mismatched.map((part) => part.version)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 2),
    );
    expect(verdict.findings).toEqual([
      {
        code: 'olderVersionsUnchecked',
        severity: 'warning',
        role: 'person',
        detail: ['Beschäftigte Person: 1 ältere'],
      },
    ]);
    expect(against(manyNotices(1, 20).questionnaire).findings).toEqual([]);
  });

  // Audit 2026-12-24: level 2 needs another role; a second version naming the first as received
  // confirmed it although no other station had ever had it.
  it('does not let a later version of the same role confirm the earlier one', () => {
    const q = structuredClone(newVersion());
    delete q.parts.arbeitgeber;
    q.receipts = [];
    const v2 = versionOf(q, 'person', 1);
    sealOf(v2).payload.receivedParts = [
      {
        role: 'person',
        contentHash: sealOf(versionOf(q, 'person', 0)).contentHash,
        receivedAtLocal: '2026-10-31T10:30:00.000+01:00',
        receivedAtUtc: '2026-10-31T09:30:00.000Z',
        source: 'file',
      },
    ];
    forgeReseal(v2);
    const verdict = verify(q);
    expect(levels(verdict)).toEqual({ 'person#0': 'consistent', 'person#1': 'consistent' });
    expect(verdict.parts[0]?.confirmations).toEqual([]);
    expect(codes(verdict)).toEqual(['referencesOwnRole@person']);
  });

  it('flags a receipt that received an older version', () => {
    const q = newVersion();
    const v1 = sealOf(versionOf(q, 'person', 0));
    const receipt = {
      station: 'Kanzlei',
      receivedAtLocal: '2026-11-02T09:00:00.000+01:00',
      receivedAtUtc: '2026-11-02T08:00:00.000Z',
      timeZone: 'Europe/Berlin',
      source: 'app' as const,
      fileName: `${QUESTIONNAIRE_ID}.pdf`,
      fileSha256: 'b'.repeat(64),
      parts: [{ role: 'person', contentHash: v1.contentHash }],
      appVersion: '0.1.0',
    };
    const verdict = verify(ok(addReceipt(q, receipt)));
    expect(codes(verdict)).toContain('referencesOtherVersion');
  });

  it('flags a received part that is newer than the receiving seal', () => {
    const q = structuredClone(withEmployer(personSigned()));
    const received = sealOf(versionOf(q, 'arbeitgeber')).payload.receivedParts[0];
    if (!received) throw new Error('no receipt note');
    received.receivedAtLocal = '2026-10-31T08:00:00.000+01:00';
    received.receivedAtUtc = '2026-10-31T07:00:00.000Z';
    forgeReseal(versionOf(q, 'arbeitgeber'));
    expect(codes(verify(q))).toEqual(['timeImplausible@arbeitgeber']);
  });
});

// Audit 2026-12-24: a link of 1,900 characters held a receipt whose endless station name was repeated
// for each of its thousands of parts; showing that took gigabytes.
describe('findingLines', () => {
  function flooded(q: Questionnaire, station: string, parts: number): Questionnaire {
    const receipt = {
      station,
      receivedAtLocal: '2026-11-02T09:00:00.000+01:00',
      receivedAtUtc: '2026-11-02T08:00:00.000Z',
      timeZone: 'Europe/Berlin',
      source: 'app' as const,
      fileName: 'datei.pdf',
      fileSha256: 'b'.repeat(64),
      parts: Array.from({ length: parts }, () => ({
        role: 'person',
        contentHash: 'c'.repeat(64),
      })),
      appVersion: '0.1.0',
    };
    return { ...q, receipts: [receipt] };
  }

  it('stays short however long a station name and however many parts a receipt has', () => {
    const lines = findingLines(verify(flooded(personSigned(), 'a'.repeat(10_000), 500)));
    expect(lines).toHaveLength(21);
    expect(lines.at(-1)).toBe('… und 480 weitere');
    expect(lines.join('').length).toBeLessThan(5_000);
  });

  it('names an error first when not everything is shown', () => {
    const q = structuredClone(personSigned());
    versionOf(q, 'person').data.nachname = 'Anders';
    const lines = findingLines(verify(flooded(q, 'Kanzlei', 500)));
    expect(lines[0]).toContain(FINDING_MESSAGES.dataChanged);
  });

  it('names every finding of an ordinary file, in order', () => {
    const verdict = verify(flooded(personSigned(), 'Kanzlei', 2));
    expect(findingLines(verdict)).toEqual(
      Array.from(
        { length: 2 },
        () =>
          `${FINDING_MESSAGES.referencesUnknownPart} (Kanzlei (app): Beschäftigte Person cccccccccccc)`,
      ),
    );
  });

  it('names states, roles and notices in German words, never by their ids', () => {
    const linesOf = (change: (q: Questionnaire) => void) => {
      const q = structuredClone(twoRoles());
      change(q);
      return findingLines(verify(q));
    };
    expect(linesOf((q) => (versionOf(q, 'person').status = 'sealed'))).toEqual([
      `${FINDING_MESSAGES.statusMismatch} (angegeben „abgeschlossen“, laut Siegel „unterschrieben“)`,
    ]);
    expect(linesOf((q) => delete versionOf(q, 'arbeitgeber').seal)).toContain(
      `${FINDING_MESSAGES.statusMismatch} („abgeschlossen“ ohne Siegel)`,
    );
    const misfiled = linesOf((q) => {
      q.parts.vertretung = q.parts.person ?? [];
      delete q.parts.person;
    });
    expect(misfiled).toContain(
      `${FINDING_MESSAGES.misfiled} (Teil trägt Rolle Beschäftigte Person)`,
    );
    expect(misfiled).toContain(
      `${FINDING_MESSAGES.misfiled} (Siegel nennt Rolle Beschäftigte Person)`,
    );
    const { form, questionnaire } = manyNotices(1, 1);
    const notices = verifyQuestionnaire(questionnaire, { registry: registryOf([form]) });
    const named = findingLines(notices).find((l) => l.startsWith(FINDING_MESSAGES.noticeMismatch));
    expect(named).toMatch(/\bT\)$/);
    expect(named).not.toContain('n0');
  });

  it('shortens the station name of a confirmation too', () => {
    const q = personSigned();
    const receipt = flooded(q, '\u{1F600}'.repeat(500), 1).receipts[0];
    if (!receipt) throw new Error('no receipt');
    const { contentHash } = sealOf(versionOf(q, 'person'));
    const verdict = verify({
      ...q,
      receipts: [{ ...receipt, parts: [{ role: 'person', contentHash }] }],
    });
    expect(verdict.parts[0]?.confirmations).toEqual([
      { kind: 'receipt', station: `${'\u{1F600}'.repeat(80)}…`, source: 'app' },
    ]);
  });
});

describe('messages', () => {
  it('has a German sentence for every finding and level', () => {
    for (const message of [...Object.values(FINDING_MESSAGES), ...Object.values(LEVEL_LABELS)]) {
      expect(message).toMatch(/^[A-ZÄÖÜ]/);
    }
    expect(Object.keys(FINDING_MESSAGES).sort()).toEqual(Object.keys(FINDING_SEVERITY).sort());
  });
});

describe('verifyQuestionnaire — implausible signatures in imported files', () => {
  it('warns about a forged tap signature without invalidating the part', () => {
    const q = structuredClone(personSigned());
    const person = versionOf(q, 'person');
    const tap = encodeStrokes([[{ x: 500, y: 200 }]]);
    person.signatureStrokes = tap;
    sealOf(person).payload.signature = { method: 'drawn', strokesHash: strokesHashOf(tap) };
    forgeReseal(person);
    const verdict = verify(q);
    expect(codes(verdict)).toEqual(['signatureImplausible@person']);
    expect(verdict.parts[0]?.level).toBe('consistent');
  });

  it('warns about a typed signature that is not a name', () => {
    const q = structuredClone(personSigned());
    const person = versionOf(q, 'person');
    delete person.signatureStrokes;
    sealOf(person).payload.signature = { method: 'typed', typedName: '-' };
    forgeReseal(person);
    expect(codes(verify(q))).toEqual(['signatureImplausible@person']);
  });
});
