// Changing answers afterwards (check of 2026-10-30): from the summary, "Weiter" returns there
// after the follow-ups the change opened instead of walking through every later question; a
// voluntary yes/no answer can be taken back; the definition rules for `fromRole` and `because`.
import { join } from 'node:path';
import { checkFormDefinition } from '../../src/logic/formDefinition';
import { nextMissingStep, type InterviewStep } from '../../src/logic/interview';
import type { FieldDefinition, FormDefinition } from '../../src/logic/model';
import { createQuestionnaire, currentPart } from '../../src/logic/questionnaire';
import {
  acknowledge,
  answer,
  defer,
  deferEmptied,
  editFromSummary,
  enterRole,
  goTo,
  leaveRole,
  nextChoice,
  nextStep,
  noticeFromSummary,
  previousStep,
  quickAnswer,
  sessionFromFile,
  skipToMissing,
  stepsFor,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { FIXTURE_FORMS_DIR, FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const at = { local: '2026-10-30T10:00:00.000+01:00', utc: '2026-10-30T09:00:00.000Z' };

const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};

/** On to the summary with „Weiter“, so every question on the way was on the screen (2026-12-26). */
function walked(session: Session): Session {
  let s = session;
  while (s.stepKey !== 'summary') s = nextStep(s);
  return s;
}

function person(values: Readonly<Record<string, unknown>>): Session {
  let session = must(
    enterRole(
      sessionFromFile(
        {
          questionnaire: createQuestionnaire(QUESTIONNAIRE_ID, form),
          form,
          origin: 'published',
        },
        { local: at.local, utc: at.utc, source: 'file' },
      ),
      'person',
    ),
  );
  for (const [id, raw] of Object.entries(values)) session = must(answer(session, id, raw));
  return walked(session);
}

const BASE = {
  familienname: 'Musterfrau',
  vorname: 'Erika',
  status: 'arbeitnehmer',
  artLautVereinbarung: 'festeStelle',
  krankenversicherung: 'gesetzlich',
};

describe('changing an answer from the summary', () => {
  it('returns to the summary right away when the change opens nothing', () => {
    const editing = editFromSummary(person(BASE), 'vorname');
    expect(editing.stepKey).toBe('question:vorname');
    const changed = must(answer(editing, 'vorname', 'Erika Maria'));
    const next = nextStep(changed);
    expect(next.stepKey).toBe('summary');
    expect(next.editing).toBeUndefined();
  });

  it('asks the follow-ups the change opened, then returns to the summary', () => {
    let session = must(answer(editFromSummary(person(BASE), 'bezugRente'), 'bezugRente', true));
    session = nextStep(session);
    expect(session.stepKey).toBe('question:rentenart');
    session = nextStep(must(answer(session, 'rentenart', 'altersvoll')));
    expect(session.stepKey).toBe('question:renteSeit');
    session = nextStep(must(answer(session, 'renteSeit', '01.07.2026')));
    expect(session.stepKey).toBe('summary');
  });

  it('skips follow-ups that already have an answer', () => {
    const answered = person({ ...BASE, bezugRente: true, rentenart: 'altersvoll' });
    const session = nextStep(editFromSummary(answered, 'bezugRente'));
    expect(session.stepKey).toBe('question:renteSeit');
  });

  it('keeps going back step by step while editing, and forgets the edit on leaving', () => {
    const editing = editFromSummary(person(BASE), 'vorname');
    const back = previousStep(editing);
    expect(back.stepKey).toBe('question:familienname');
    expect(back.editing).toEqual(['vorname', 'familienname']);
    expect(leaveRole(editing).editing).toBeUndefined();
    expect(goTo(editing, 'summary').editing).toBeUndefined();
  });

  // Audit 2026-12-24: "Zurück" kept only the question first changed, so what an earlier answer
  // changed then opened was never asked and "Weiter" led straight to the summary.
  it('asks the follow-ups of an earlier question changed after "Zurück", then those of the first', () => {
    let session = must(answer(editFromSummary(person(BASE), 'bezugRente'), 'bezugRente', true));
    while (session.stepKey !== 'question:namensbestandteile') session = previousStep(session);
    session = must(answer(session, 'namensbestandteile', true));
    expect(nextChoice(session).backToSummary).toBe(false);
    const seen: (string | undefined)[] = [];
    while (session.stepKey !== 'summary') {
      session = nextStep(session);
      seen.push(session.stepKey);
    }
    expect(seen.slice(0, 3)).toEqual([
      'question:titel',
      'question:vorsatzwort',
      'question:namenszusatz',
    ]);
    expect(seen).toContain('question:rentenart');
    expect(session.editing).toBeUndefined();
  });

  it('walks on through every later question without the summary edit', () => {
    const session = nextStep(goTo(person(BASE), 'question:vorname'));
    expect(session.stepKey).not.toBe('summary');
  });
});

describe('revising: "Weiter" or straight to the next missing answer', () => {
  it('offers the shortcut when "Weiter" would show an answered question', () => {
    const choice = nextChoice(goTo(person(BASE), 'question:familienname'));
    expect(choice.next?.key).toBe('question:vorname');
    expect(choice.skip?.key).toBe('question:geburtsdatum');
    expect(skipToMissing(goTo(person(BASE), 'question:familienname')).stepKey).toBe(
      'question:geburtsdatum',
    );
  });

  it('stops at a required question skipped with "Vorerst überspringen"', () => {
    const deferred = goTo(
      must(defer(goTo(person(BASE), 'question:geburtsdatum'), 'geburtsdatum')),
      'question:familienname',
    );
    expect(nextChoice(deferred).skip?.key).toBe('question:geburtsdatum');
  });

  it('skips a question whose stored answer was just deleted in its box (audit 2026-12-24)', () => {
    const at = goTo(person(BASE), 'question:familienname');
    // Offered while the box is empty, although the old answer is still stored.
    expect(defer(at, 'familienname').ok).toBe(false);
    const skipped = must(deferEmptied(at, 'familienname'));
    const part = currentPart(skipped.questionnaire, 'person');
    expect(part?.data.familienname).toBeNull();
    expect(part?.deferred).toEqual(['familienname']);
    // Never answered stays so: another role's proposal may still come.
    const open = must(deferEmptied(at, 'geburtsdatum'));
    expect(currentPart(open.questionnaire, 'person')?.data).not.toHaveProperty('geburtsdatum');
  });

  it('ends the mark of a skipped question with a quick answer that stores nothing', () => {
    const skipped = must(defer(person(BASE), 'versicherungsnummer'));
    const settled = must(quickAnswer(skipped, 'versicherungsnummer', null));
    const part = currentPart(settled.questionnaire, 'person');
    expect(part?.data.versicherungsnummer).toBeNull();
    expect(part).not.toHaveProperty('deferred');
    // Emptying the box alone does not (audit 2026-12-25), nor is a required question settled so.
    const emptied = must(answer(skipped, 'versicherungsnummer', null));
    expect(currentPart(emptied.questionnaire, 'person')?.deferred).toEqual(['versicherungsnummer']);
    const required = must(defer(person(BASE), 'geburtsdatum'));
    expect(
      currentPart(must(quickAnswer(required, 'geburtsdatum', null)).questionnaire, 'person')
        ?.deferred,
    ).toEqual(['geburtsdatum']);
  });

  it('offers no shortcut while the next question is still open', () => {
    // After "In Deutschland geboren?" (preselected Ja) comes the open place of birth.
    expect(nextChoice(goTo(person(BASE), 'question:geborenInDeutschland')).skip).toBeUndefined();
  });

  it('stops at a voluntary question left empty as well', () => {
    const filled = person({
      ...BASE,
      geburtsdatum: '17.05.1990',
      geburtsort: 'Musterstadt',
      geborenInDeutschland: true,
      geschlecht: 'weiblich',
      deutscheStaatsangehoerigkeit: true,
    });
    expect(nextChoice(goTo(filled, 'question:familienname')).skip?.key).toBe(
      'question:versicherungsnummer',
    );
  });

  it('leads to the summary once every question is answered', () => {
    const question = (key: string, state: 'answered' | 'open', required: boolean) =>
      ({ kind: 'question', key, fieldId: key, sectionId: 's', level: 0, required, state }) as const;
    const optionalOpen: InterviewStep[] = [
      question('a', 'answered', true),
      question('b', 'answered', true),
      question('c', 'open', false),
      { kind: 'summary', key: 'summary' },
    ];
    expect(nextMissingStep(optionalOpen, 'a').key).toBe('c');
    const allAnswered: InterviewStep[] = [
      question('a', 'answered', true),
      question('b', 'answered', false),
      { kind: 'summary', key: 'summary' },
    ];
    expect(nextMissingStep(allAnswered, 'a').key).toBe('summary');
  });

  it('says "Zurück zur Zusammenfassung" when a change from the summary opens nothing', () => {
    const editing = editFromSummary(person(BASE), 'vorname');
    expect(nextChoice(editing)).toMatchObject({ backToSummary: true });
    const opened = must(answer(editFromSummary(person(BASE), 'bezugRente'), 'bezugRente', true));
    expect(nextChoice(opened)).toMatchObject({ backToSummary: false });
    expect(nextChoice(opened).next?.key).toBe('question:rentenart');
  });

  // Second test report (Tobias 2026-11-01): "beim Nachholen von Angaben fehlt 'Weiter zum nächsten
  // fehlenden Feld'".
  it('offers the next missing answer while catching up from the summary, and stays there', () => {
    const skipped = must(defer(goTo(person(BASE), 'question:geburtsdatum'), 'geburtsdatum'));
    const catchingUp = editFromSummary(goTo(skipped, 'summary'), 'geburtsdatum');
    const choice = nextChoice(catchingUp);
    expect(choice.backToSummary).toBe(true);
    expect(choice.skip?.kind).toBe('question');
    expect(choice.skip?.key).not.toBe('question:geburtsdatum');
    const moved = skipToMissing(catchingUp);
    expect(moved.stepKey).toBe(choice.skip?.key);
    // Still a summary edit: that question offers the way back and the next missing one again.
    expect(moved.editing).toEqual(choice.skip?.kind === 'question' ? [choice.skip.fieldId] : []);
    expect(nextChoice(moved).backToSummary).toBe(true);
  });

  // Second test report (MT-15): confirmations come back with the interim state.
  it('keeps confirmed notices through saving and loading the interim state', () => {
    const notice = form.definition.infoBlocks.find((block) => block.role === 'person');
    if (!notice) throw new Error('the form has no notice for the person');
    const confirmed = acknowledge(person(BASE), notice.id, true);
    expect(confirmed.dirty).toBe(true);
    const reloaded = sessionFromFile(
      {
        questionnaire: JSON.parse(
          JSON.stringify(confirmed.questionnaire),
        ) as Session['questionnaire'],
        form,
        origin: 'published',
      },
      { local: at.local, utc: at.utc, source: 'file' },
    );
    expect(reloaded.acknowledged.person).toEqual([notice.id]);
    const withdrawn = acknowledge(confirmed, notice.id, false);
    expect(withdrawn.questionnaire.parts.person?.[0]).not.toHaveProperty('acknowledged');
  });

  it('leads from the summary to a notice that still needs a confirmation, and back', () => {
    const notice = form.definition.infoBlocks.find((block) => block.role === 'person');
    if (!notice) throw new Error('the form has no notice for the person');
    const atNotice = noticeFromSummary(person(BASE), notice.id);
    expect(atNotice.stepKey).toBe(`notice:${notice.id}`);
    expect(nextChoice(atNotice)).toMatchObject({ backToSummary: true });
    expect(nextStep(atNotice).stepKey).toBe('summary');
  });
});

describe('a voluntary yes/no answer can be taken back', () => {
  it('clears pkvWiderspruch', () => {
    const session = person({
      ...BASE,
      krankenversicherung: 'privat',
      pkvWiderspruch: true,
    });
    const cleared = must(answer(session, 'pkvWiderspruch', null));
    expect(cleared.questionnaire.parts.person?.[0]?.data.pkvWiderspruch).toBeNull();
  });
});

describe('definition rules for fromRole and because', () => {
  const problems = (change: (fields: Map<string, FieldDefinition>, d: FormDefinition) => void) => {
    const definition = structuredClone(form.definition);
    const fields = new Map(
      definition.sections.flatMap((section) => section.fields).map((f) => [f.id, f]),
    );
    change(fields, definition);
    return checkFormDefinition(definition).map((issue) => `${issue.path} ${issue.message}`);
  };
  const steuerart = (fields: Map<string, FieldDefinition>) => {
    const field = fields.get('steuerart');
    if (!field) throw new Error('form changed');
    return field;
  };

  it('accepts the published version as it is', () => {
    expect(problems(() => undefined)).toEqual([]);
  });

  it.each([
    [
      'its own role',
      (f: FieldDefinition) => (f.fromRole = { role: 'person', field: 'agBesteuerung' }),
      'must name another role',
    ],
    [
      'an unknown field',
      (f: FieldDefinition) => (f.fromRole = { role: 'arbeitgeber', field: 'gibtEsNicht' }),
      'unknown field "gibtEsNicht"',
    ],
    [
      'a field of a third role',
      (f: FieldDefinition) => (f.fromRole = { role: 'vertretung', field: 'agBesteuerung' }),
      'belongs to role "arbeitgeber"',
    ],
    [
      'another type',
      (f: FieldDefinition) => (f.fromRole = { role: 'arbeitgeber', field: 'agBefristet' }),
      'must have the type of "agBefristet" (boolean)',
    ],
    [
      'a missing option',
      (f: FieldDefinition) => (f.options = (f.options ?? []).filter((o) => o.id !== 'pauschal5')),
      'option "pauschal5" of the other field is missing',
    ],
    [
      'a preselection',
      (f: FieldDefinition) => (f.initial = 'elstam'),
      'a taken-over field has no preselection',
    ],
  ])('refuses fromRole naming %s', (_name, change, message) => {
    expect(problems((fields) => change(steuerart(fields))).join('\n')).toContain(message);
  });

  // Audit 2026-12-24: accepted, but only top-level fields are ever taken over, so nothing was copied.
  it('refuses fromRole on a table column', () => {
    const found = problems((fields) => {
      const column = fields.get('ueber20hZeiten')?.columns?.find((c) => c.id === 'ueber20hVon');
      if (!column) throw new Error('form changed');
      column.fromRole = { role: 'arbeitgeber', field: 'agBeschaeftigungsbeginn' };
    });
    expect(found).toEqual([expect.stringContaining('table columns cannot have fromRole')]);
  });

  // Audit 2026-12-25: accepted, but a cell shows neither a help link nor quick answers.
  it.each<[string, Partial<FieldDefinition>]>([
    ['explainer', { explainer: 'steuer-id' }],
    ['quickAnswers', { quickAnswers: [{ label: 'Hier', value: 'Hier' }] }],
  ])('refuses %s on a table column', (key, extra) => {
    const found = problems((fields) => {
      const columns = fields.get('ueber20hZeiten')?.columns;
      const column = columns?.find((c) => c.id === 'ueber20hArbeitgeber');
      if (!column) throw new Error('form changed');
      Object.assign(column, extra);
    });
    expect(found).toEqual([expect.stringContaining(`table columns cannot have ${key}`)]);
  });

  it('refuses a because on a field without a condition and on a role that is always needed', () => {
    const found = problems((fields, definition) => {
      const name = fields.get('familienname');
      if (name) name.because = 'Ohne Bedingung.';
      const employer = definition.roles.find((role) => role.id === 'arbeitgeber');
      if (employer) employer.because = 'Immer.';
    });
    expect(found).toEqual([
      expect.stringContaining('only fields with showIf, requiredIf or fromRole explain them'),
      expect.stringContaining('only conditional roles explain their condition'),
    ]);
  });
});

describe('the further page of a table', () => {
  const monat = registeredFrom(readJson(join(FIXTURE_FORMS_DIR, 'lohnmeldung', '0.1.0.json')));
  const PAGE = 'question:mitarbeitende:fehltage';
  const row = (rowId: string, maName: string, more: Readonly<Record<string, unknown>> = {}) => ({
    rowId,
    maName,
    maVerguetungsart: 'monatsentgelt',
    maVerguetung: '2000',
    ...more,
  });

  /** The Monatsmeldung with these employees, at the summary. */
  function monatsmeldung(mitarbeitende: readonly unknown[]): Session {
    let s = must(
      enterRole(
        sessionFromFile(
          {
            questionnaire: createQuestionnaire(QUESTIONNAIRE_ID, monat),
            form: monat,
            origin: 'published',
          },
          { ...at, source: 'file' },
        ),
        'arbeitgeber',
      ),
    );
    for (const [id, value] of Object.entries({
      abrechnungsmonat: '11.2026',
      agFirma: 'Beispiel GmbH',
      agBetriebsnummer: '12345671',
      mandantennummer: '12345',
      ansprechpartner: 'Erika Muster',
      mitarbeitende,
    })) {
      s = must(answer(s, id, value));
    }
    return walked(s);
  }
  const ABSENT = { maFehltage: ['2026-11-03:urlaub'] };

  // Audit 2026-11-14: catching up from the summary dropped the page of a table, so "Zur nächsten
  // fehlenden Angabe" landed on the table's first page again and again and never reached the further
  // page (draft Monatsmeldung: Urlaub und Krankheit per employee).
  it('is reached when catching up, not the first page again', () => {
    let s = editFromSummary(monatsmeldung([row('r1', 'Max')]), 'ansprechpartner');
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      s = skipToMissing(s);
      seen.push(s.stepKey ?? '');
    }
    expect(seen).toContain(PAGE);
    expect(new Set(seen).size).toBeGreaterThan(1);
  });

  // Audit 2026-12-24: "ändern" on a table led back to the summary from its first page. A new
  // employee was never asked for absences once another one had some.
  it('follows the first page after "ändern", also when a row already has values there', () => {
    let s = editFromSummary(monatsmeldung([row('r1', 'Max', ABSENT)]), 'mitarbeitende');
    s = must(answer(s, 'mitarbeitende', [row('r1', 'Max', ABSENT), row('r2', 'Eva')]));
    expect(stepsFor(s).find((step) => step.key === PAGE)).toMatchObject({ state: 'answered' });
    expect(nextChoice(s)).toMatchObject({ next: { key: PAGE }, backToSummary: false });
    s = nextStep(s);
    expect(s.stepKey).toBe(PAGE);
    expect(nextChoice(s).backToSummary).toBe(true);
    s = nextStep(s);
    expect(s.stepKey).toBe('summary');
    expect(s.editing).toBeUndefined();
  });

  // Audit 2026-12-24: the same for a table reached by "Zurück" from another question's change.
  it('follows the first page of a table reached by "Zurück" as well', () => {
    let s = editFromSummary(monatsmeldung([row('r1', 'Max', ABSENT)]), 'monatWerte');
    s = previousStep(previousStep(s));
    expect(s.stepKey).toBe('question:mitarbeitende');
    s = must(answer(s, 'mitarbeitende', [row('r1', 'Max', ABSENT), row('r2', 'Eva')]));
    expect(nextChoice(s)).toMatchObject({ next: { key: PAGE }, backToSummary: false });
    s = nextStep(s);
    expect(s.stepKey).toBe(PAGE);
    expect(nextStep(s).stepKey).toBe('summary');
  });

  it('is offered next to the missing answer that the other button then opens', () => {
    let s = monatsmeldung([row('r1', 'Max', ABSENT)]);
    const later = {
      monatWerte: [
        { rowId: 'r1', monatPerson: 'Max', monatLohnart: 'Überstunden', monatWert: '3' },
      ],
      fragVormonat: false,
      besonderheiten: 'Keine',
    };
    for (const [id, value] of Object.entries(later)) s = must(answer(s, id, value));
    for (const block of monat.definition.infoBlocks) s = acknowledge(s, block.id, true);
    // Only questions before the table are still open: the day of the monthly report is the first.
    s = editFromSummary(s, 'mitarbeitende');
    expect(nextChoice(s)).toMatchObject({
      next: { key: PAGE },
      skip: { key: 'question:abgabetag' },
    });
    expect(skipToMissing(s).stepKey).toBe('question:abgabetag');
  });

  it('is not entered from another question of a summary edit', () => {
    const s = previousStep(
      editFromSummary(monatsmeldung([row('r1', 'Max', ABSENT)]), 'mitarbeitende'),
    );
    expect(nextStep(s).stepKey).toBe('summary');
  });
});
