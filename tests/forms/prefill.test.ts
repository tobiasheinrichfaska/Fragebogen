// Taking answers over from another questionnaire: the Sofortmeldung into the Personalfragebogen
// 1.0.0, and last month's values into a new questionnaire of the same form with month values
// left empty. Fictitious data.
import { join } from 'node:path';
import {
  createQuestionnaire,
  currentPart,
  presetOf,
  sealPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { fieldsById } from '../../src/logic/form';
import { initialInput } from '../../src/logic/interview';
import { describePrefill, prefillFrom } from '../../src/logic/prefill';
import {
  answer,
  currentStep,
  editFromSummary,
  enterRole,
  leaveRole,
  markSaved,
  nextStep,
  previousStep,
  seal,
  startSession,
  stepsFor,
  takeOver,
  type SessionResult,
} from '../../src/logic/session';
import { transmissionBlockers } from '../../src/logic/requirements';
import type { Questionnaire } from '../../src/logic/model';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { definitionHash } from '../../src/logic/formRegistry';
import { completeForm } from '../support/completeForm';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import {
  guardianForm,
  minorSigned,
  minorWithGuardian,
  NONCE_EMPLOYER,
  NONCE_PERSON,
  note,
  ok,
  personSealInput,
  personSigned,
  PERSON_VALUES,
  tableForm,
} from '../support/sample';
import {
  completeSofortmeldung,
  employerOnly,
  sofortmeldung,
} from '../support/sofortmeldungSession';

const must = (result: SessionResult) => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};

const OTHER_ID = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const personalfragebogen = registeredFrom(
  readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')),
);

describe('prefillFrom — Sofortmeldung into the Personalfragebogen', () => {
  const source = completeSofortmeldung();
  const { questionnaire, reports } = prefillFrom(
    createQuestionnaire(OTHER_ID, personalfragebogen),
    personalfragebogen,
    source.questionnaire,
    source.form,
  );

  it('takes over the person data and the employer data by field id', () => {
    const person = reports.find((r) => r.role === 'person');
    const employer = reports.find((r) => r.role === 'arbeitgeber');
    expect(person?.applied).toEqual(
      expect.arrayContaining([
        'familienname',
        'vorname',
        'geburtsdatum',
        'versicherungsnummer',
        'wohnort',
      ]),
    );
    expect(employer?.applied).toEqual(
      expect.arrayContaining([
        'agFirma',
        'agBetriebsnummer',
        'agFamilienname',
        'agBeschaeftigungsbeginn',
      ]),
    );
    expect(person?.skipped).toEqual([]);
    expect(currentPart(questionnaire, 'person')).toMatchObject({
      status: 'draft',
      data: { familienname: 'Müller-Lüdenscheidt', geburtsdatum: '1990-05-17' },
    });
  });

  it('leaves the new questionnaire to be checked and signed — nothing is sealed', () => {
    expect(currentPart(questionnaire, 'person')?.seal).toBeUndefined();
    expect(currentPart(questionnaire, 'arbeitgeber')?.status).toBe('draft');
    expect(questionnaire.questionnaireId).toBe(OTHER_ID);
  });
});

describe('prefillFrom — last month into a new questionnaire of the same form', () => {
  /** The table form with month values: the children's relationship column and remarks reset. */
  function monthly(): RegisteredForm {
    const definition = structuredClone(tableForm().definition);
    const personal = definition.sections[0];
    const table = personal?.fields.find((f) => f.id === 'kinder');
    const column = table?.columns?.find((c) => c.id === 'kindVerhaeltnis');
    const remarks = personal?.fields.find((f) => f.id === 'bemerkungen');
    if (!column || !remarks) throw new Error('fixture changed');
    column.carryOver = false;
    remarks.carryOver = false;
    definition.version = '1.5.0';
    return { definition, definitionHash: definitionHash(definition) };
  }

  const form = monthly();
  const lastMonth = () => {
    let q = ok(startPart(createQuestionnaire(OTHER_ID, form), form, 'person'));
    q = Object.entries(PERSON_VALUES).reduce(
      (acc, [id, raw]) => ok(setValue(acc, form, 'person', id, raw)),
      q,
    );
    q = ok(
      setValue(q, form, 'person', 'kinder', [
        {
          rowId: 'r1',
          kindName: 'Anna',
          kindGeburtsdatum: '01.02.2015',
          kindVerhaeltnis: 'leiblich',
        },
      ]),
    );
    return ok(sealPart(q, form, 'person', personSealInput({ nonce: NONCE_PERSON })));
  };

  it('keeps carried-over answers and table rows, leaves month values empty', () => {
    const { questionnaire, reports } = prefillFrom(
      createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', form),
      form,
      lastMonth(),
      form,
    );
    const data = currentPart(questionnaire, 'person')?.data ?? {};
    expect(data.nachname).toBe('Musterfrau');
    expect(data.bemerkungen).toBeUndefined();
    expect(data.kinder).toEqual([
      { rowId: 'r1', kindName: 'Anna', kindGeburtsdatum: '2015-02-01', kindVerhaeltnis: null },
    ]);
    expect(reports[0]?.applied).not.toContain('bemerkungen');
  });

  it('keeps answers already given and does not touch a sealed part', () => {
    let target = ok(
      startPart(createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', form), form, 'person'),
    );
    target = ok(setValue(target, form, 'person', 'nachname', 'Anders'));
    const kept = prefillFrom(target, form, lastMonth(), form);
    expect(currentPart(kept.questionnaire, 'person')?.data.nachname).toBe('Anders');
    expect(kept.reports[0]?.kept).toContain('nachname');

    const sealedTarget = lastMonth();
    const untouched = prefillFrom(sealedTarget, form, lastMonth(), form);
    expect(untouched.reports[0]?.untouched).toContain('schon abgeschlossen');
    expect(untouched.questionnaire).toBe(sealedTarget);
  });
});

describe('prefillFrom — preselections and roles without data', () => {
  const sofort = sofortmeldung;
  /** A person draft with a birth name: the preselected "Ja" was changed to "Nein". */
  const source = () => {
    let s = must(enterRole(startSession(sofort, OTHER_ID), 'person'));
    s = must(answer(s, 'familienname', 'Neumann'));
    s = must(answer(s, 'geburtsnameWieFamilienname', false));
    s = must(answer(s, 'geburtsname', 'Altmann'));
    return s.questionnaire;
  };

  it('replaces a preselection with the other file’s answer, so the follow-up is filled too', () => {
    const { questionnaire, reports } = prefillFrom(
      createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', sofort),
      sofort,
      source(),
      sofort,
    );
    expect(currentPart(questionnaire, 'person')?.data).toMatchObject({
      geburtsnameWieFamilienname: false,
      geburtsname: 'Altmann',
    });
    expect(reports[0]?.skipped).toEqual([]);
    expect(reports[0]?.kept).toEqual([]);
  });

  // Tobias 2026-11-14: "klar unterscheiden zwischen gemachten Angaben und Vorbelegungen" — before,
  // an answer equal to the form's preselection counted as one and was replaced.
  it('keeps an answer that merely equals the form’s preselection', () => {
    let target = must(
      enterRole(startSession(sofort, '8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a'), 'person'),
    );
    target = must(answer(target, 'geburtsnameWieFamilienname', false));
    target = must(answer(target, 'geburtsnameWieFamilienname', true));
    const { questionnaire, reports } = prefillFrom(target.questionnaire, sofort, source(), sofort);
    expect(currentPart(questionnaire, 'person')?.data.geburtsnameWieFamilienname).toBe(true);
    expect(reports[0]?.kept).toContain('geburtsnameWieFamilienname');
  });

  it('takes answers only: a preselection in the other file’s draft stays one here', () => {
    const { questionnaire } = prefillFrom(
      createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', sofort),
      sofort,
      source(),
      sofort,
    );
    const part = currentPart(questionnaire, 'person');
    expect(part?.data.anschriftAusland).toBe(false);
    expect(presetOf(part, 'anschriftAusland')).toBe('initial');
    expect(presetOf(part, 'geburtsnameWieFamilienname')).toBeUndefined();
  });

  it('makes a preselection an answer where the other file answered the same', () => {
    const { questionnaire } = prefillFrom(
      createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', sofort),
      sofort,
      completeSofortmeldung().questionnaire,
      sofort,
    );
    const part = currentPart(questionnaire, 'person');
    expect(part?.data.anschriftAusland).toBe(false);
    expect(presetOf(part, 'anschriftAusland')).toBeUndefined();
  });

  it('starts no empty draft for a role the other file has nothing for', () => {
    const employerOnlySource = employerOnly().questionnaire;
    const target = createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', personalfragebogen);
    const { questionnaire } = prefillFrom(target, personalfragebogen, employerOnlySource, sofort);
    expect(currentPart(questionnaire, 'person')).toBeUndefined();
    expect(currentPart(questionnaire, 'arbeitgeber')?.status).toBe('draft');
  });
});

describe('describePrefill and takeOver', () => {
  it('names counts per role, kept answers and every value not taken over with its reason', () => {
    const { lines, applied } = describePrefill(
      [
        {
          role: 'person',
          applied: ['familienname'],
          kept: ['vorname'],
          skipped: [],
          notices: [],
        },
        {
          role: 'arbeitgeber',
          applied: [],
          kept: [],
          skipped: [{ fieldId: 'agFirma', reason: 'Grund X' }],
          notices: [],
        },
        {
          role: 'gesetzlicherVertreter',
          applied: [],
          kept: [],
          skipped: [],
          notices: [],
          untouched: 'fertig',
        },
      ],
      sofortmeldung.definition,
    );
    expect(applied).toBe(1);
    expect(lines[0]).toMatch(
      /^Beschäftigte Person: 1 Angabe übernommen, 1 vorhandene behalten \(Vornamen\)\.$/,
    );
    expect(lines.some((l) => l.includes('nicht übernommen: Grund X'))).toBe(true);
    expect(lines.at(-1)).toMatch(/: fertig$/);
  });

  it('refuses the same questionnaire and an altered file, and takes over otherwise', () => {
    const source = completeSofortmeldung();
    const target = startSession(personalfragebogen, OTHER_ID);
    const same = takeOver(startSession(sofortmeldung, source.questionnaire.questionnaireId), {
      questionnaire: source.questionnaire,
      form: source.form,
      altered: false,
    });
    expect(same).toMatchObject({ ok: false, message: expect.stringContaining('derselbe') });
    const altered = takeOver(target, { ...source, altered: true });
    expect(altered).toMatchObject({ ok: false, message: expect.stringContaining('verändert') });

    const taken = takeOver(target, { ...source, altered: false });
    if (!taken.ok) throw new Error(taken.message);
    expect(taken.applied).toBeGreaterThan(10);
    expect(taken.session.dirty).toBe(true);
    expect(taken.session.questionnaire.questionnaireId).toBe(OTHER_ID);
  });

  // Audit 2026-12-23 (finding 5): a takeover that only made a preselection an answer changed the
  // questionnaire, yet the session stayed "saved" — closing it lost that change without asking.
  describe('the session is changed exactly when the questionnaire is', () => {
    const from = () => ({
      questionnaire: completeSofortmeldung().questionnaire,
      form: sofortmeldung,
      altered: false,
    });
    /** The employer sealed, the person's answers all given here — only preselections left. */
    const answeredHere = () => {
      let s = must(
        enterRole(
          startSession(sofortmeldung, '8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a'),
          'arbeitgeber',
        ),
      );
      for (const [id, raw] of Object.entries({
        agFirma: 'Beispiel Bau GmbH',
        agBetriebsnummer: '12345671',
        agFamilienname: 'Müller-Lüdenscheidt',
        agVorname: 'Jürgen',
        agBeschaeftigungsbeginn: '02.11.2026',
      })) {
        s = must(answer(s, id, raw));
      }
      const at = { local: '2026-10-30T08:30:00.000+01:00', utc: '2026-10-30T07:30:00.000Z' };
      s = must(
        seal(s, {
          nonce: NONCE_EMPLOYER,
          systemNote: note(at.local, at.utc, ['keyboard']),
          now: at,
        }),
      );
      s = must(enterRole(s, 'person'));
      // The same answers as completeSofortmeldung's person.
      for (const [id, raw] of Object.entries({
        familienname: 'Müller-Lüdenscheidt',
        vorname: 'Jürgen',
        geburtsdatum: '17.05.1990',
        geburtsort: 'Musterstadt',
        geburtsland: 'Deutschland',
        geschlecht: 'maennlich',
        staatsangehoerigkeit: 'deutsch',
        versicherungsnummer: '65 170590 M 520',
        strasse: 'Musterweg 1',
        anschriftZusatz: 'Hinterhaus',
        postleitzahl: '12345',
        wohnort: 'Musterstadt',
      })) {
        s = must(answer(s, id, raw));
      }
      return markSaved(s);
    };

    it('marks it changed when the takeover only ends a preselection', () => {
      const target = answeredHere();
      expect(presetOf(currentPart(target.questionnaire, 'person'), 'anschriftAusland')).toBe(
        'initial',
      );
      const taken = takeOver(target, from());
      if (!taken.ok) throw new Error(taken.message);
      expect(taken.applied).toBe(0);
      expect(presetOf(currentPart(taken.session.questionnaire, 'person'), 'anschriftAusland')).toBe(
        undefined,
      );
      expect(taken.session.dirty).toBe(true);
    });

    it('leaves it saved when the takeover changes nothing', () => {
      const target = answeredHere();
      const once = takeOver(target, from());
      if (!once.ok) throw new Error(once.message);
      const again = takeOver(markSaved(once.session), from());
      if (!again.ok) throw new Error(again.message);
      expect(again.session.dirty).toBe(false);
    });
  });
});

// Audit 2026-12-24: the day the old mandate was signed counted as the answer of the new one; the
// question never came and the new mandate was sealed with the old date.
describe('prefillFrom — a day proposed as today', () => {
  const sepa = registeredFrom(readJson(join(FORMS_DIR, 'sepa-mandat', '1.2.0.json')));

  it('leaves the date of signing open and takes over the rest', () => {
    let source = ok(startPart(createQuestionnaire(OTHER_ID, sepa), sepa, 'kontoinhaber'));
    source = ok(setValue(source, sepa, 'kontoinhaber', 'unterschriftOrt', 'Musterstadt'));
    source = ok(setValue(source, sepa, 'kontoinhaber', 'unterschriftDatum', '05.01.2026'));
    const target = startSession(sepa, '8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a');
    const taken = takeOver(target, { questionnaire: source, form: sepa, altered: false });
    if (!taken.ok) throw new Error('refused');
    const holder = must(enterRole(taken.session, 'kontoinhaber'));
    const data = currentPart(holder.questionnaire, 'kontoinhaber')?.data ?? {};
    expect(data.unterschriftOrt).toBe('Musterstadt');
    expect(data.unterschriftDatum).toBeUndefined();
    expect(stepsFor(holder)).toContainEqual(
      expect.objectContaining({ fieldId: 'unterschriftDatum', state: 'open' }),
    );
    const field = fieldsById(sepa.definition).get('unterschriftDatum');
    if (!field) throw new Error('form changed');
    expect(initialInput(sepa.definition, field, data, '2026-12-01')).toEqual({
      text: '01.12.2026',
      suggested: true,
    });
  });
});

// Tobias 2026-12-25: a takeover opened a draft for the guardian of an adult and for a spouse nobody
// asks; it blocked the PDF until "Entwurf verwerfen".
describe('prefillFrom — a role that is not always needed', () => {
  const form = guardianForm();
  const into = (target: Questionnaire) => {
    const { questionnaire, reports } = prefillFrom(target, form, minorWithGuardian(), form);
    return { questionnaire, lines: describePrefill(reports, form.definition).lines, reports };
  };

  it('gets no draft when it is not needed; the report names what was left out', () => {
    const target = personSigned(form);
    const { questionnaire, lines, reports } = into(target);
    expect(questionnaire).toBe(target);
    expect(transmissionBlockers(questionnaire, form)).toEqual([]);
    expect(reports.find((r) => r.role === 'vertretung')).toMatchObject({
      applied: [],
      leftOut: { fields: ['vertretungName'], reason: 'notNeeded' },
    });
    expect(lines.at(-1)).toMatch(
      /^Gesetzliche.*: nicht übernommen \(.+\), weil dieser Teil hier nicht nötig ist\.$/,
    );
  });

  it('gets none while that is open, and the report asks to take the file over again', () => {
    const { questionnaire, lines } = into(createQuestionnaire(OTHER_ID, form));
    expect(currentPart(questionnaire, 'person')?.status).toBe('draft');
    expect(currentPart(questionnaire, 'vertretung')).toBeUndefined();
    expect(lines.at(-1)).toMatch(
      /weil noch nicht feststeht, ob dieser Teil nötig ist\. Wird er nötig, übernehmen Sie die Datei bitte noch einmal\.$/,
    );
  });

  it('is filled once it is needed, and where its draft was begun before', () => {
    const needed = into(minorSigned());
    expect(currentPart(needed.questionnaire, 'vertretung')).toMatchObject({
      status: 'draft',
      data: { vertretungName: 'Max Musterfrau' },
    });
    const begun = into(ok(startPart(createQuestionnaire(OTHER_ID, form), form, 'vertretung')));
    expect(currentPart(begun.questionnaire, 'vertretung')?.data.vertretungName).toBe(
      'Max Musterfrau',
    );
  });
});

describe('prefillFrom — month fields move on by one month', () => {
  function withMonths(): RegisteredForm {
    const definition = structuredClone(tableForm().definition);
    const personal = definition.sections[0];
    if (!personal) throw new Error('fixture changed');
    personal.fields.unshift({
      id: 'abrechnungsmonat',
      role: 'person',
      type: 'month',
      label: 'Abrechnungsmonat',
      required: false,
      purpose: 'Test',
      carryOver: 'nextMonth',
    });
    const table = personal.fields.find((f) => f.id === 'kinder');
    table?.columns?.push({
      id: 'kindBisMonat',
      role: 'person',
      type: 'month',
      label: 'bis Monat',
      required: false,
      purpose: 'Test',
      carryOver: 'nextMonth',
    });
    definition.version = '1.7.0';
    return { definition, definitionHash: definitionHash(definition) };
  }

  it('takes December over as January of the next year, in fields and table cells', () => {
    const form = withMonths();
    let source = ok(startPart(createQuestionnaire(OTHER_ID, form), form, 'person'));
    source = ok(setValue(source, form, 'person', 'abrechnungsmonat', '12.2026'));
    source = ok(
      setValue(source, form, 'person', 'kinder', [
        { rowId: 'r1', kindName: 'Anna', kindGeburtsdatum: '01.02.2015', kindBisMonat: '12.2026' },
      ]),
    );
    const { questionnaire } = prefillFrom(
      createQuestionnaire('8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a', form),
      form,
      source,
      form,
    );
    const data = currentPart(questionnaire, 'person')?.data ?? {};
    expect(data.abrechnungsmonat).toBe('2027-01');
    expect(data.kinder).toEqual([
      {
        rowId: 'r1',
        kindName: 'Anna',
        kindGeburtsdatum: '2015-02-01',
        kindVerhaeltnis: null,
        kindBisMonat: '2027-01',
      },
    ]);
  });
});

// Audit 2026-12-25: the draft a takeover began did not hold yet what the employer's sealed part
// decides. The old "Weiß ich nicht" was refused, and with it the answers the employer's "Ja" opens.
describe('prefillFrom — what another role has already decided', () => {
  const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.3.0.json')));
  const TARGET_ID = '8d2e3f4a-5b6c-4d7e-8f9a-0b1c2d3e4f5a';
  const personData = (q: Questionnaire) => currentPart(q, 'person')?.data ?? {};

  const personFile = (values: Record<string, unknown>) => {
    let q = ok(startPart(createQuestionnaire(OTHER_ID, form), form, 'person'));
    for (const [id, raw] of Object.entries(values)) q = ok(setValue(q, form, 'person', id, raw));
    return { questionnaire: q, form, altered: false };
  };
  const oldFile = () =>
    personFile({
      sozialkasseBetrieb: 'unbekannt',
      sozialkasseNummer: '123456',
      brancheSeit: '03.2019',
    });

  /** The employer's part as sealed; only its data are read here, so the seal is a stand-in. */
  const employerDecided = (data: Record<string, string>, own?: Questionnaire) => {
    const [part] = employerOnly().questionnaire.parts.arbeitgeber ?? [];
    if (!part) throw new Error('fixture changed');
    const target = own ?? createQuestionnaire(TARGET_ID, form);
    return {
      ...startSession(form, TARGET_ID),
      questionnaire: { ...target, parts: { ...target.parts, arbeitgeber: [{ ...part, data }] } },
    };
  };
  const taken = (target: ReturnType<typeof startSession>, source = oldFile()) => {
    const result = takeOver(target, source);
    if (!result.ok) throw new Error(result.message);
    return result;
  };

  it('opens its follow-ups for the answers of the other file', () => {
    const { session, applied, lines } = taken(employerDecided({ agSozialkasse: 'ja' }));
    expect(applied).toBe(2);
    expect(personData(session.questionnaire)).toMatchObject({
      sozialkasseBetrieb: 'ja',
      sozialkasseNummer: '123456',
      brancheSeit: '2019-03',
    });
    expect(lines.filter((line) => line.includes('nicht übernommen'))).toEqual([
      expect.stringContaining('hat eine andere Rolle'),
    ]);
  });

  it('still starts no draft when nothing is taken over', () => {
    const target = employerDecided({ agSozialkasse: 'ja' });
    const { session, applied } = taken(target, personFile({ sozialkasseBetrieb: 'unbekannt' }));
    expect(applied).toBe(0);
    expect(session.questionnaire).toBe(target.questionnaire);
  });

  it('counts an answer equal to a decision as taken over, as an answer', () => {
    const { session, applied } = taken(
      employerDecided({ agSozialkasse: 'ja' }),
      personFile({ sozialkasseBetrieb: 'ja' }),
    );
    expect(applied).toBe(1);
    const part = currentPart(session.questionnaire, 'person');
    expect(part?.data.sozialkasseBetrieb).toBe('ja');
    expect(presetOf(part, 'sozialkasseBetrieb')).toBeUndefined();
  });

  it('names an own answer of a begun draft that the decision replaces', () => {
    let own = ok(startPart(createQuestionnaire(TARGET_ID, form), form, 'person'));
    own = ok(setValue(own, form, 'person', 'sozialkasseBetrieb', 'nein'));
    const target = employerDecided({ agSozialkasse: 'ja' }, own);
    const { session, applied, lines } = taken(target);
    expect(applied).toBe(2);
    expect(personData(session.questionnaire).sozialkasseBetrieb).toBe('ja');
    expect(lines).toContainEqual(expect.stringMatching(/anderen Station übernommen: .* „Ja/));

    // Nothing taken over: the draft stays as it is, entering it copies and names the decision.
    const untouched = taken(target, personFile({ sozialkasseBetrieb: 'unbekannt' }));
    expect(untouched.session.questionnaire).toBe(target.questionnaire);
    expect(untouched.session.dirty).toBe(false);
    expect(untouched.lines.join(' ')).not.toContain('anderen Station übernommen');
    expect(enterRole(untouched.session, 'person')).toMatchObject({
      warnings: [expect.stringContaining('anderen Station übernommen')],
    });
  });
});

// Audit 2026-12-25: the answers taken over stand before and behind a preselected question as if someone
// had passed it; the part opened behind it, and it was never asked.
describe('where a part goes on after answers were taken over', () => {
  const newest = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.4.0.json')));
  const from = (() => {
    const { questionnaire, form } = completeSofortmeldung();
    return { questionnaire, form, altered: false };
  })();
  const employerAfter = (before = startSession(newest, OTHER_ID)) => {
    const taken = takeOver(before, from);
    if (!taken.ok) throw new Error(taken.message);
    return must(enterRole(taken.session, 'arbeitgeber'));
  };
  const at = (session: Parameters<typeof currentStep>[0]) => currentStep(session)?.key;

  it('is the preselected question nobody has seen yet, also after another interruption', () => {
    const s = employerAfter();
    expect(
      presetOf(currentPart(s.questionnaire, 'arbeitgeber'), 'agBetriebsnummer'),
    ).toBeUndefined();
    expect(at(s)).toBe('question:agNummernVorhanden');
    expect(at(must(enterRole(leaveRole(s), 'arbeitgeber')))).toBe('question:agNummernVorhanden');
  });

  it('is the first open question once it was passed', () => {
    let s = employerAfter();
    while (at(s) !== 'question:agSteuernummer') s = nextStep(s);
    expect(at(must(enterRole(leaveRole(s), 'arbeitgeber')))).toBe('question:agSteuernummer');
  });

  // Audit 2026-12-26: left at an earlier step, every preselected question behind it came again.
  it('stays where it was once everything was passed, also when left at an earlier step', () => {
    const again = (s: ReturnType<typeof employerAfter>) =>
      at(must(enterRole(leaveRole(s), 'arbeitgeber')));
    let s = employerAfter();
    while (at(s) !== 'question:agSteuernummer') s = nextStep(s);
    let back = s;
    while (at(back) !== 'question:agFirma') back = previousStep(back);
    expect(again(back)).toBe('question:agSteuernummer');

    while (at(s) !== 'summary') s = nextStep(s);
    expect(again(s)).toBe('question:agSteuernummer');
    expect(again(editFromSummary(s, 'agFirma'))).toBe('question:agSteuernummer');
  });

  it('asks no preselected question again that was passed before the file was read in', () => {
    const begun = must(enterRole(startSession(newest, OTHER_ID), 'arbeitgeber'));
    const named = must(answer(begun, 'agFirma', 'Beispiel GmbH'));
    const numbered = must(answer(named, 'agNummernVorhanden', 'keine'));
    // Its own answer now; what is preselected behind it is unseen still.
    const s = employerAfter(leaveRole(numbered));
    const steps = stepsFor(s).map((step) => step.key);
    expect(steps.indexOf(at(s) ?? '')).toBeGreaterThan(
      steps.indexOf('question:agNummernVorhanden'),
    );
  });
});

// Audit 2026-12-26: a confirmation was taken over for every form as long as the text was the same.
// The consent of last year stood as given for this year's returns, and a paper notice of the former
// employer as handed out by the new one — sealed, though nobody had seen it.
describe('prefillFrom — notices of the other file', () => {
  const at = { local: '2026-11-13T10:00:00.000+01:00', utc: '2026-11-13T09:00:00.000Z' };
  const cases = [
    ['steuerfreigabe', '1.2.0', 'mandant'],
    ['sofortmeldung', '1.2.0', 'person'],
    ['sepa-mandat', '1.3.0', 'kontoinhaber'],
  ] as const;

  it.each(cases)('are asked anew in a new case: %s %s, %s', (id, version, role) => {
    const form = registeredFrom(readJson(join(FORMS_DIR, id, `${version}.json`)));
    const source = completeForm(form, 'first');
    const taken = takeOver(startSession(form, OTHER_ID), {
      questionnaire: source,
      form,
      altered: false,
    });
    if (!taken.ok) throw new Error(taken.message);
    expect(taken.applied).toBeGreaterThan(0);
    expect(taken.lines.join(' ')).not.toContain('schon bestätigt');
    const s = must(enterRole(taken.session, role));
    expect(currentPart(s.questionnaire, role)?.acknowledged ?? []).toEqual([]);
    expect(stepsFor(s).some((step) => step.kind === 'notice')).toBe(true);
    const sealed = seal(s, {
      nonce: NONCE_PERSON,
      systemNote: note(at.local, at.utc, ['keyboard']),
      signature: { method: 'typed', name: 'Erika Musterfrau' },
      now: at,
    });
    expect(sealed.ok).toBe(false);
  });

  it('says of a part that only prefills that it now has to be completed or discarded', () => {
    const form = registeredFrom(readJson(join(FORMS_DIR, 'sepa-mandat', '1.3.0.json')));
    const taken = takeOver(startSession(form, OTHER_ID), {
      questionnaire: completeForm(form, 'first'),
      form,
      altered: false,
    });
    if (!taken.ok) throw new Error(taken.message);
    const [kanzlei = '', holder = ''] = taken.lines;
    expect(kanzlei).toMatch(/^Kanzlei \(Zahlungsempfänger\): \d+ Angaben übernommen\./);
    expect(kanzlei).toContain('Solange dieser Entwurf offen ist, gibt es keine PDF');
    expect(holder).not.toContain('Entwurf');
  });
});
