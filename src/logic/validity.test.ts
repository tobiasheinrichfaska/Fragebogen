// A reference date that is no date can only come from a crafted file or link: it is shown as it
// stands and counts as outside the validity — an exception here would take the overview or the whole
// Kanzlei inbox down while the page is drawn (audit 2026-12-23). Fictitious data.
import { join } from 'node:path';
import { FORMS_DIR, readJson, registeredFrom } from '../../tests/support/formFiles';
import { note, ok, QUESTIONNAIRE_ID } from '../../tests/support/sample';
import { registryOf } from './formRegistry';
import { addToInbox, EMPTY_INBOX, mergeInbox } from './kanzlei';
import type { FormDefinition, Questionnaire } from './model';
import { createQuestionnaire, sealPart, setValue, startPart } from './questionnaire';
import { transmissionBlockers } from './requirements';
import { contentHashOf, fieldHashesOf } from './seal';
import { enterRole, sessionFromFile, summaryOf } from './session';
import { outsideValidity, versionValidFor } from './validity';
import { verifyQuestionnaire } from './verify';

const form = registeredFrom(readJson(join(FORMS_DIR, 'sofortmeldung', '1.1.0.json')));
const NOW = { local: '2026-11-03T10:00:00.000+01:00', utc: '2026-11-03T09:00:00.000Z' };
// Some of them sort inside the period (2026) as text, some before or after it.
const NO_DATES = ['1e999', '-', '0000-00-00', '2026-06-99', '2026-13-45', '2026-06', 'morgen'];

function employerDraft(): Questionnaire {
  const empty = createQuestionnaire(QUESTIONNAIRE_ID, form);
  return Object.entries({
    agBranche: 'bau',
    agFirma: 'Beispiel Bau GmbH',
    agBetriebsnummer: '12345671',
    agFamilienname: 'Musterfrau',
    agVorname: 'Erika',
    agBeschaeftigungsbeginn: '02.11.2026',
  }).reduce(
    (q, [id, raw]) => ok(setValue(q, form, 'arbeitgeber', id, raw)),
    ok(startPart(empty, form, 'arbeitgeber')),
  );
}

/** The value put into the part by hand; a sealed one gets the digests that fit it. */
function crafted(questionnaire: Questionnaire, value: string): Questionnaire {
  const q = structuredClone(questionnaire);
  const part = q.parts.arbeitgeber?.[0];
  if (!part) throw new Error('no employer part');
  part.data.agBeschaeftigungsbeginn = value;
  if (part.seal) {
    part.seal.payload.fieldHashes = fieldHashesOf(part.seal.payload.nonce, part.data);
    part.seal.contentHash = contentHashOf(part.seal.payload);
  }
  return q;
}

const sealed = () =>
  ok(
    sealPart(employerDraft(), form, 'arbeitgeber', {
      nonce: 'd4'.repeat(16),
      systemNote: note(NOW.local, NOW.utc),
      acknowledged: [],
    }),
  );

describe('a reference date that is no date', () => {
  it.each(NO_DATES)('%s in a sealed part blocks passing on and is shown as it stands', (value) => {
    const q = crafted(sealed(), value);
    expect(verifyQuestionnaire(q, { registry: registryOf([form]) }).level).not.toBe('invalid');
    const blocker = transmissionBlockers(q, form).find((b) => b.code === 'outsideValidity');
    expect(blocker?.detail.join(' ')).toContain(value);
  });

  it.each(NO_DATES)('%s leaves the Kanzlei inbox readable', (value) => {
    const { inbox } = addToInbox(EMPTY_INBOX, {
      name: 'crafted.json',
      fileSha256: 'a'.repeat(64),
      questionnaire: crafted(sealed(), value),
      form,
      origin: 'published',
      received: { ...NOW, timeZone: 'Europe/Berlin' },
    });
    expect(mergeInbox(inbox, registryOf([form])).groups).toHaveLength(1);
  });

  it.each(NO_DATES)('%s in a draft leaves the summary readable', (value) => {
    const opened = sessionFromFile(
      { questionnaire: crafted(employerDraft(), value), form, origin: 'published' },
      { ...NOW, source: 'file', fileSha256: 'a'.repeat(64) },
    );
    const entered = enterRole(opened, 'arbeitgeber');
    if (!entered.ok) throw new Error(entered.message);
    expect(summaryOf(entered.session)?.readyToSign).toBe(false);
  });

  it('is valid for no other version either; a real date is', () => {
    const older: FormDefinition = { ...form.definition, version: '1.0.0' };
    expect(versionValidFor([older], form.definition, '2026-06-01')).toBe(older);
    for (const value of NO_DATES) {
      expect(versionValidFor([older], form.definition, value)).toBeUndefined();
    }
  });

  it('shows a month that is none as it stands, a real one in German', () => {
    const monthly: FormDefinition = {
      ...form.definition,
      validity: { field: 'monat', from: '2026-01-01', until: '2026-12-31' },
      sections: [
        {
          id: 's',
          title: 'S',
          fields: [{ id: 'monat', role: 'arbeitgeber', type: 'month', label: 'Monat' }],
        },
      ] as unknown as FormDefinition['sections'],
    };
    const shown = (monat: string) => outsideValidity(monthly, 'arbeitgeber', { monat });
    expect(shown('2027-03')).toBe('03.2027');
    expect(shown('nie')).toBe('nie');
    expect(shown('2026-03')).toBeUndefined();
    expect(shown('2026-13')).toBe('2026-13');
    expect(shown('2026-03-01')).toBe('2026-03-01');
  });
});
