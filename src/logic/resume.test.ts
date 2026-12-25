import { canonicalize } from './jcs';
import type { FormDefinition } from './model';
import {
  readResume,
  resumeAction,
  resumeAllowed,
  resumeArrivals,
  resumeMasterData,
  resumePackageText,
  resumeRecord,
  RESUME_MAX_DAYS,
  sealed,
} from './resume';

const SAVED = '2026-11-04T09:00:00.000Z';
const FORM = { id: 'beispiel', version: '1.0.0' } as unknown as FormDefinition;
const QUESTIONNAIRE = { questionnaireId: 'q', parts: { person: [{ data: { a: 'b' } }] } };
const ARRIVALS = {
  ['12'.repeat(32)]: {
    local: '2026-11-04T09:30:00.000+01:00',
    utc: '2026-11-04T08:30:00.000Z',
    source: 'file' as const,
    fileSha256: '34'.repeat(32),
  },
  ['56'.repeat(32)]: {
    local: '2026-11-04T09:45:00.000+01:00',
    utc: '2026-11-04T08:45:00.000Z',
    source: 'same-device' as const,
  },
};
const record = resumeRecord({
  title: 'Sofortmeldung',
  definitionHash: 'ab'.repeat(32),
  questionnaire: QUESTIONNAIRE,
  arrivals: ARRIVALS,
  savedAt: SAVED,
});
const text = JSON.stringify(record);
const later = (days: number, ms = 0) =>
  new Date(Date.parse(SAVED) + days * 24 * 60 * 60 * 1000 + ms).toISOString();

describe('resumeAllowed', () => {
  it('only the hosted app (https) keeps anything', () => {
    expect(resumeAllowed('https:')).toBe(true);
    expect(resumeAllowed('file:')).toBe(false);
    expect(resumeAllowed('http:')).toBe(false);
    expect(resumeAllowed('blob:')).toBe(false);
  });
});

describe('resumeAction', () => {
  const dirty = { dirty: true };
  const saved = { dirty: false };

  it('keeps unsaved changes and removes them once they are saved elsewhere', () => {
    expect(resumeAction({ allowed: true, offerOpen: false, session: dirty })).toBe('save');
    expect(resumeAction({ allowed: true, offerOpen: false, session: saved })).toBe('clear');
  });

  it('removes them when the questionnaire is discarded or closed', () => {
    expect(resumeAction({ allowed: true, offerOpen: false, session: undefined })).toBe('clear');
  });

  it('writes nothing while the offer to continue an earlier questionnaire is open', () => {
    for (const session of [dirty, saved, undefined]) {
      expect(resumeAction({ allowed: true, offerOpen: true, session })).toBe('none');
    }
  });

  it('never touches the storage outside the hosted app', () => {
    for (const session of [dirty, saved, undefined]) {
      expect(resumeAction({ allowed: false, offerOpen: false, session })).toBe('none');
    }
  });
});

describe('the record', () => {
  it('holds the questionnaire only, not the form the app carries', () => {
    expect(record.questionnaireText).toBe(canonicalize(QUESTIONNAIRE));
    expect(record.definitionText).toBeUndefined();
  });

  it('holds the form text when the app does not carry the form', () => {
    const own = resumeRecord({
      title: 'x',
      definitionHash: 'cd'.repeat(32),
      questionnaire: QUESTIONNAIRE,
      definition: FORM,
      arrivals: {},
      savedAt: SAVED,
    });
    expect(own.definitionText).toBe(canonicalize(FORM));
    expect(readResume(JSON.stringify(own), SAVED)).toEqual({ kind: 'found', record: own });
  });

  it('keeps when and how the sealed parts reached this device', () => {
    expect(resumeArrivals(record)).toEqual(ARRIVALS);
  });

  it('is still read without them, as written before 2026-12-24', () => {
    const { format, version, savedAt, title, definitionHash, questionnaireText } = record;
    const older = sealed({ format, version, savedAt, title, definitionHash, questionnaireText });
    expect(readResume(JSON.stringify(older), SAVED)).toEqual({ kind: 'found', record: older });
    expect(resumeArrivals(older)).toEqual({});
  });

  it('keeps the master-data link and what it did, a value the person emptied included', () => {
    const masterData = {
      record: { firma: 'Beispiel Bau GmbH', lohnsteuerMinijob: 'pauschal2' },
      fills: {
        arbeitgeber: {
          agFirma: { key: 'firma', value: null, state: 'released' as const },
          agSozialkassen: { key: 'sozialkassen', value: ['sokaBau'], state: 'filled' as const },
        },
      },
    };
    const kept = resumeRecord({
      title: 'x',
      definitionHash: 'cd'.repeat(32),
      questionnaire: QUESTIONNAIRE,
      arrivals: {},
      masterData,
      savedAt: SAVED,
    });
    expect(readResume(JSON.stringify(kept), SAVED)).toEqual({ kind: 'found', record: kept });
    expect(resumeMasterData(kept)).toEqual(masterData);
    expect(resumeMasterData(record)).toBeUndefined();
    // The same link opened again goes on; a different one of this visit goes first.
    const { lohnsteuerMinijob, firma } = masterData.record;
    expect(resumeMasterData(kept, { lohnsteuerMinijob, firma })).toEqual(masterData);
    expect(resumeMasterData(kept, { firma })).toBeUndefined();
  });

  it.each([
    ['no JSON', '{'],
    ['no fills', canonicalize({ record: {} })],
    ['a number', '{"record":{"firma":1},"fills":{}}'],
    [
      'an unknown state',
      canonicalize({
        record: {},
        fills: { arbeitgeber: { agFirma: { key: 'firma', value: null, state: 'x' } } },
      }),
    ],
  ])('gives the questionnaire back without a link that is unreadable (%s)', (_name, text) => {
    const { format, version, savedAt, title, definitionHash, questionnaireText } = record;
    const body = { format, version, savedAt, title, definitionHash, questionnaireText };
    const odd = sealed({ ...body, masterDataText: text });
    expect(readResume(JSON.stringify(odd), SAVED)).toEqual({ kind: 'found', record: odd });
    expect(resumeMasterData(odd)).toBeUndefined();
  });

  it('opens as a data package with the carried form, else with the stored one', () => {
    const carried = resumePackageText(record, (hash) =>
      hash === record.definitionHash ? FORM : undefined,
    );
    expect(JSON.parse(carried ?? '{}')).toEqual({
      format: 'fragebogen-paket',
      formatVersion: 1,
      questionnaire: QUESTIONNAIRE,
      definition: FORM,
    });
    expect(resumePackageText(record, () => undefined)).toBeUndefined();
  });
});

describe('readResume', () => {
  it('finds a record up to 7 days after the last save', () => {
    expect(readResume(text, SAVED)).toEqual({ kind: 'found', record });
    expect(readResume(text, later(RESUME_MAX_DAYS))).toMatchObject({ kind: 'found' });
  });

  it('calls a record older than 7 days expired', () => {
    expect(readResume(text, later(RESUME_MAX_DAYS, 1))).toEqual({
      kind: 'expired',
      savedAt: SAVED,
    });
  });

  it('has nothing without an entry', () => {
    expect(readResume(null, SAVED)).toEqual({ kind: 'none' });
  });

  it('calls a record of the first app version (whole package) outdated', () => {
    const first = { format: 'fragebogen-merker', version: 1, packageText: '{}', check: 'x' };
    expect(readResume(JSON.stringify(first), SAVED)).toEqual({ kind: 'outdated' });
  });

  const body: Omit<typeof record, 'check'> & { check?: string } = { ...record };
  delete body.check;
  it.each([
    ['no JSON', '{'],
    ['an array', '[]'],
    ['another format', JSON.stringify({ ...record, format: 'x' })],
    ['an extra key', JSON.stringify({ ...record, extra: 1 })],
    ['a missing key', JSON.stringify({ ...record, title: undefined })],
    ['a changed questionnaire', JSON.stringify({ ...record, questionnaireText: '{}' })],
    ['a changed time', JSON.stringify({ ...record, savedAt: later(1) })],
    ['a broken time', JSON.stringify(sealed({ ...body, savedAt: 'gestern' }))],
    ['arrivals that are no JSON', JSON.stringify(sealed({ ...body, arrivalsText: '{' }))],
    [
      'an arrival at two different instants',
      JSON.stringify(
        sealed({
          ...body,
          arrivalsText: canonicalize({
            ['12'.repeat(32)]: { local: '2026-11-04T09:30:00+01:00', utc: SAVED, source: 'file' },
          }),
        }),
      ),
    ],
    ['a number for a text', JSON.stringify(sealed({ ...body, title: 5 as unknown as string }))],
  ])('calls %s damaged', (_name, raw) => {
    expect(readResume(raw, SAVED)).toEqual({ kind: 'damaged' });
  });
});
