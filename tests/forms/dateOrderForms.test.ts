// Date order in the forms (Tobias 2026-11-13, choice "1": a bound to another field, in new form
// versions). Found by the walk over every form: the Personalfragebogen 1.0.0 took an end of a fixed
// term before the start without a word and then called it a term of under a week. Version 1.1.0
// refuses it as it is typed; 1.0.0 stays frozen as it was published.
import { join } from 'node:path';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { dateOrderRules } from '../../src/logic/dateOrder';
import { fieldsById } from '../../src/logic/form';
import { answer, enterRole, startSession, type Session } from '../../src/logic/session';
import { DRAFTS_DIR, FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const pfb100 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const pfb110 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.1.0.json')));

// The extension to a start in 2027 (Tobias 2026-11-14): exactly these texts of 1.1.0 (as they stand
// in its JSON text), each with its wording in 1.0.0.
const UNDO_2027: [string, string][] = [
  ['"until":"2027-12-31"', '"until":"2026-12-31"'],
  ['"onOrBefore":"1961-07-01"', '"onOrBefore":"1960-09-01"'],
  [
    'Nur bei einem Geburtsdatum zwischen dem 02.11.1959 und dem 01.07.1961 hängt es vom Beginn der Beschäftigung in den Jahren 2026 und 2027 ab, ob die Regelaltersgrenze erreicht ist; davor ist sie sicher erreicht, danach nicht (§ 235 Abs. 2 SGB VI).',
    'Nur bei einem Geburtsdatum zwischen dem 02.11.1959 und dem 01.09.1960 hängt es vom Beginn der Beschäftigung im Jahr 2026 ab, ob die Regelaltersgrenze erreicht ist; davor ist sie sicher erreicht, danach nicht (§ 235 Abs. 2 SGB VI).',
  ],
  [
    '"label":"Minijob (2026 bis 603 €, 2027 bis 633 € im Monat)"',
    '"label":"Minijob (bis 603 € im Monat)"',
  ],
  ['einen Minijob (2026 bis 603 €, 2027 bis 633 € im Monat)', 'einen Minijob (bis 603 € im Monat)'],
  [
    'Die Werte dieser Fassung (z. B. die Minijob-Grenze von 603 € im Jahr 2026 und 633 € im Jahr 2027 und die Rechengrößen der Sozialversicherung) gelten für einen Beschäftigungsbeginn in den Jahren 2026 und 2027; maßgeblich sind jeweils die Werte des Jahres, in dem die Beschäftigung beginnt.',
    'Die Werte dieser Fassung (z. B. die Minijob-Grenze von 603 € und die Rechengrößen der Sozialversicherung) gelten für einen Beschäftigungsbeginn im Jahr 2026.',
  ],
  // Review of the drafts 2026-11-15 (X-2): the data also leave as a link; the memory ends with more.
  [
    'verlassen das Gerät nur als Datei oder als Link, die Sie selbst weitergeben.',
    'verlassen das Gerät nur als Datei, die Sie selbst weitergeben.',
  ],
  [
    '– bis Sie eine PDF oder einen Zwischenstand speichern oder den Fragebogen schließen oder verwerfen, höchstens 7 Tage.',
    '– bis die PDF erstellt oder der Fragebogen verworfen ist, höchstens 7 Tage.',
  ],
];
// Rules of 1.1.0 for a further Minijob of a privately insured person next to a main job under the
// JAEG (audit 2026-11-16, loops 4 to 6; pinned in personalfragebogen2027.test.ts and in
// tests/faelle/personalfragebogen/zweiter-minijob-privat-versichert.json).
const MINIJOB_1_1 = [
  'privat oder anderweitig versichert: Ist die Hauptbeschäftigung krankenversicherungspflichtig',
  'und in den letzten fünf Jahren nicht gesetzlich versichert: Die Hauptbeschäftigung',
  'Weiterer Minijob neben einer Hauptbeschäftigung, hauptberuflich selbständig',
];
const austritt = registeredFrom(readJson(join(DRAFTS_DIR, 'austritt', '0.1.0.json')));

function employer(form: RegisteredForm, values: Record<string, unknown>): Session {
  const entered = enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber');
  if (!entered.ok) throw new Error(entered.message);
  return Object.entries(values).reduce((s, [id, raw]) => {
    const result = answer(s, id, raw);
    if (!result.ok) throw new Error(`${id}: ${result.message}`);
    return result.session;
  }, entered.session);
}

const FIXED_TERM = {
  agBeschaeftigungsbeginn: '01.11.2026',
  agBeschaeftigungsart: 'svpflichtig',
  agBefristet: true,
};

describe('Personalfragebogen: the end of a fixed term', () => {
  it('1.1.0 refuses an end before the start of employment, naming the start', () => {
    const result = answer(employer(pfb110, FIXED_TERM), 'agBefristetBis', '17.05.2026');
    expect(result.ok ? '' : result.message).toBe(
      'Das Datum liegt vor „Tag der Beschäftigungsaufnahme“ (01.11.2026).',
    );
  });

  it('1.1.0 takes an end on or after the start', () => {
    expect(answer(employer(pfb110, FIXED_TERM), 'agBefristetBis', '01.11.2026').ok).toBe(true);
    expect(answer(employer(pfb110, FIXED_TERM), 'agBefristetBis', '30.04.2027').ok).toBe(true);
  });

  const EARLIER = { agBeschaeftigungsbeginn: '01.11.2026', agBeschaeftigungsart: 'svpflichtig' };
  it('1.1.0 takes the first entry as TTMMJJ and refuses one after the start of employment', () => {
    const base = employer(pfb110, { ...EARLIER, agFrueherBeschaeftigt: true });
    const typed = answer(base, 'agErsteintritt', '010319');
    expect(typed.ok).toBe(true);
    if (typed.ok) {
      const values = JSON.stringify(typed.session.questionnaire);
      expect(values).toContain('2019-03-01');
    }
    const late = answer(base, 'agErsteintritt', '02.11.2026');
    expect(late.ok ? '' : late.message).toContain('Tag der Beschäftigungsaufnahme');
  });

  it('1.0.0 stays as it was published: frozen, without the rule', () => {
    expect(answer(employer(pfb100, FIXED_TERM), 'agBefristetBis', '17.05.2026').ok).toBe(true);
  });

  // Besides the date rules, 1.1.0 carries the wording of the Chrome evaluation (B3, B4, B14–B16,
  // B27; tests/forms/chromeEvaluierung.test.ts) — help texts only.
  // And (2026-11-13) the employer's proposed names, the second representative under joint custody,
  // the documents offered only where they fit (option conditions, tests/forms/unterlagen.test.ts).
  it('1.1.0 differs from 1.0.0 only by the changes listed here', () => {
    const SECOND = ['vertretung2', 'vertretungUnterschrift'];
    // 2026-11-15 (Tobias: „ja“): alone, alone with the other parent's consent, or together — the
    // guardian's confirmation says so, a legal note names the consent to the contract.
    const CUSTODY = {
      confirmation:
        'Als gesetzliche Vertretung der minderjährigen Person schließe ich mich ihrer Erklärung an.',
      note: 'Die Unterschrift der gesetzlichen Vertretung bestätigt die Angaben im Fragebogen.',
    };
    // 2026-11-15 (Tobias: „ich folge deiner Empfehlung“): the question about 31.12.2026 and its
    // answer as the last argument of the JAEG tests (tests/forms/personalfragebogen2027.test.ts).
    const BESTAND_2026 = 'pkvBestand2026';
    const CHANGE_LIMIT = 'Eine Änderung eines bestehenden Arbeitsverhältnisses';
    const text = JSON.stringify(pfb110.definition);
    for (const [now] of UNDO_2027) expect(text, now).toContain(now);
    const undone = UNDO_2027.reduce((all, [now, before]) => all.split(now).join(before), text);
    const strip = (definition: unknown) =>
      JSON.stringify(definition, function (this: unknown, key, value: unknown) {
        if (
          ['version', 'revised', 'notBefore', 'notAfter', 'help', 'fromRole'].includes(key) ||
          // Bounds of the first-entry date (typing aid TTMMJJ, order to the start of employment).
          (['minDate', 'maxDate'].includes(key) &&
            (this as { id?: unknown }).id === 'agErsteintritt')
        ) {
          return undefined;
        }
        // The condition of an answer (an option has a label but no role), not of a field.
        const parent = this as { id?: unknown; label?: unknown; role?: unknown };
        // Audit 2026-11-16: 31.12.2002 is asked in a Minijob next to another job too, the JAEG
        // hints count a Minijob only where it is added up (tests/forms/personalfragebogen2027.test.ts
        // pins both).
        if (parent.id === 'pkvBestand2002' && (key === 'showIf' || key === 'because')) {
          return undefined;
        }
        if (
          ['jaeg', 'jaegNichtAngegeben'].includes(String(parent.id)) &&
          ['test', 'message', 'source'].includes(key)
        ) {
          return undefined;
        }
        // Change of an existing employment (Tobias 2026-11-24): the cause question, the field for
        // what changes, the conditions of the earlier-employment pair and the limit sentence
        // (tests/forms/aenderung.test.ts).
        if (
          ['agFrueherBeschaeftigt', 'agErsteintritt'].includes(String(parent.id)) &&
          ['showIf', 'because', 'initial'].includes(key)
        ) {
          return undefined;
        }
        if (key === 'showIf' && parent.label !== undefined && parent.role === undefined) {
          return undefined;
        }
        if (key === 'because' && typeof value === 'string' && value.includes('vorbelegt')) {
          return undefined;
        }
        if (key === 'confirmationText' && typeof value === 'string') {
          return value.startsWith(CUSTODY.confirmation) ? CUSTODY.confirmation : value;
        }
        if (Array.isArray(value)) {
          return value.filter(
            (item: unknown) =>
              item !== BESTAND_2026 &&
              !(typeof item === 'string' && item.startsWith(CHANGE_LIMIT)) &&
              // Audit 2026-11-16, rounds 4 and 5: a privately insured person in a further Minijob
              // next to a main job below the JAEG (KV and PV rule, pinned in
              // personalfragebogen2027.test.ts).
              !(
                typeof item === 'object' &&
                item !== null &&
                MINIJOB_1_1.some((marker) =>
                  String((item as { reason?: unknown }).reason).includes(marker),
                )
              ) &&
              !(typeof item === 'string' && item.startsWith(CUSTODY.note)) &&
              !(
                typeof item === 'object' &&
                item !== null &&
                [...SECOND, BESTAND_2026, 'agAnlass', 'agAenderungWas'].includes(
                  (item as { id?: string }).id ?? '',
                )
              ),
          );
        }
        return value;
      });
    expect(strip(JSON.parse(undone))).toBe(strip(pfb100.definition));
  });
});

// Ist-Stand (2026-12-02): date order binds only fields (`notBefore`/`notAfter`), not table columns
// (CLAUDE.md, Known Limitations: „Table columns have no order yet“). The previous jobs of the
// Personalfragebogen 1.2.0 take a „bis“ before the „von“ without a word.
describe('Personalfragebogen 1.2.0: the columns of the earlier employments', () => {
  const pfb120 = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.2.0.json')));
  const table = fieldsById(pfb120.definition).get('vorbeschaeftigungen');
  const columns = new Map((table?.columns ?? []).map((column) => [column.id, column]));

  it('carries no date order on von / bis', () => {
    expect(columns.get('vbVon')?.type).toBe('date');
    expect(columns.get('vbBis')?.type).toBe('date');
    for (const id of ['vbVon', 'vbBis']) {
      const column = columns.get(id);
      expect(column?.notBefore, id).toBeUndefined();
      expect(column?.notAfter, id).toBeUndefined();
      expect(column ? dateOrderRules(column) : undefined, id).toEqual([]);
    }
  });

  it('takes a row whose end lies before its start', () => {
    const entered = enterRole(startSession(pfb120, QUESTIONNAIRE_ID), 'person');
    if (!entered.ok) throw new Error(entered.message);
    const row = {
      rowId: 'r1',
      vbArbeitgeber: 'Beispiel GmbH',
      vbVon: '30.06.2026',
      vbBis: '01.03.2026',
      vbArt: 'kurzfristig',
    };
    const base = [
      ['artLautVereinbarung', 'aushilfe'],
      ['vorbeschJahr', true],
    ].reduce<Session>((session, [id, value]) => {
      const step = answer(session, String(id), value);
      if (!step.ok) throw new Error(`${String(id)}: ${step.message}`);
      return step.session;
    }, entered.session);
    const result = answer(base, 'vorbeschaeftigungen', [row]);
    expect(result.ok, result.ok ? '' : result.message).toBe(true);
  });
});

describe('Austritt: the notice', () => {
  const NOTICE = {
    agBeendigungsart: 'kuendigungArbeitgeber',
    agEndeArbeitsverhaeltnis: '31.12.2026',
    agKuendigungDatum: '20.11.2026',
  };

  it('refuses a notice received after the end (it used to read as a notice period under a week)', () => {
    const result = answer(employer(austritt, NOTICE), 'agKuendigungZugang', '02.01.2027');
    expect(result.ok ? '' : result.message).toBe(
      'Das Datum liegt nach „Ende des Arbeitsverhältnisses“ (31.12.2026).',
    );
  });

  it('refuses a notice received before the letter was written', () => {
    const result = answer(employer(austritt, NOTICE), 'agKuendigungZugang', '19.11.2026');
    expect(result.ok ? '' : result.message).toBe(
      'Das Datum liegt vor „Datum des Kündigungsschreibens“ (20.11.2026).',
    );
  });

  it('takes a notice between the letter and the end', () => {
    expect(answer(employer(austritt, NOTICE), 'agKuendigungZugang', '21.11.2026').ok).toBe(true);
  });
});
