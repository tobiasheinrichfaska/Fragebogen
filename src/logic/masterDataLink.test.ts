import {
  MASTER_DATA_LINK_MAX_KEYS,
  MASTER_DATA_LINK_MAX_LENGTH,
  MASTER_DATA_LINK_MESSAGES,
  masterDataFragment,
  parseMasterDataFragment,
} from './masterDataLink';

function fragmentOf(data: Record<string, string>): string {
  const result = masterDataFragment(data);
  if (!result.ok) throw new Error(result.issue);
  return result.fragment;
}

describe('masterDataFragment', () => {
  it('writes a marked, sorted fragment', () => {
    expect(fragmentOf({ firma: 'Beispiel Bau GmbH', betriebsnummer: '12345671' })).toBe(
      '#stammdaten=1&betriebsnummer=12345671&firma=Beispiel+Bau+GmbH',
    );
  });

  it('gives equal links for equal data in any key order', () => {
    expect(fragmentOf({ b: '2', a: '1' })).toBe(fragmentOf({ a: '1', b: '2' }));
  });

  it.each<[string, Record<string, string>, string]>([
    ['a key that is no id', { 'Firma Name': 'x' }, 'invalidKey'],
    ['an empty value', { firma: '' }, 'emptyValue'],
    [
      'a value that makes the link too long',
      { firma: 'x'.repeat(MASTER_DATA_LINK_MAX_LENGTH) },
      'tooLong',
    ],
    [
      'too many keys',
      Object.fromEntries(
        Array.from({ length: MASTER_DATA_LINK_MAX_KEYS + 1 }, (_, i) => [`k${i}`, 'x']),
      ),
      'tooManyKeys',
    ],
  ])('refuses %s', (_label, data, issue) => {
    expect(masterDataFragment(data)).toMatchObject({ ok: false, issue });
  });

  it('refuses a value that is not text (linkValue converts yes/no and multiple choices first)', () => {
    expect(() => masterDataFragment({ frage: true })).toThrow(RangeError);
  });
});

describe('parseMasterDataFragment', () => {
  it.each(['Beispiel Bau GmbH', 'Müller & Söhne GmbH, „Bau“ #1 = 100 %', 'a+b?c/d'])(
    'round-trips %j',
    (firma) => {
      const parsed = parseMasterDataFragment(fragmentOf({ firma, betriebsnummer: '12345671' }));
      expect(parsed).toEqual({ ok: true, data: { betriebsnummer: '12345671', firma } });
    },
  );

  it('accepts the hash with or without "#"', () => {
    expect(parseMasterDataFragment('stammdaten=1&firma=X')).toEqual({
      ok: true,
      data: { firma: 'X' },
    });
  });

  it.each(['', '#', '#abschnitt-2', '#firma=Beispiel'])(
    'reads %j as no master-data link',
    (hash) => {
      expect(parseMasterDataFragment(hash)).toEqual({ ok: true, data: undefined });
    },
  );

  it.each<[string, string, string]>([
    ['another version', '#stammdaten=2&firma=X', 'unknownVersion'],
    ['two markers', '#stammdaten=1&stammdaten=1&firma=X', 'unknownVersion'],
    ['a key that is no id', '#stammdaten=1&Firma%20Name=X', 'invalidKey'],
    ['a key starting with a digit', '#stammdaten=1&1firma=X', 'invalidKey'],
    ['a key given twice', '#stammdaten=1&firma=A&firma=B', 'duplicateKey'],
    ['an empty value', '#stammdaten=1&firma=', 'emptyValue'],
    ['a key without value', '#stammdaten=1&firma', 'emptyValue'],
    ['a broken percent-encoding', '#stammdaten=1&firma=%E0%A4%A', 'unreadableValue'],
    [
      'an overlong link',
      `#stammdaten=1&firma=${'x'.repeat(MASTER_DATA_LINK_MAX_LENGTH)}`,
      'tooLong',
    ],
  ])('refuses %s as a whole', (_label, hash, issue) => {
    expect(parseMasterDataFragment(hash)).toMatchObject({ ok: false, issue });
  });

  it('takes a long fragment without the marker for no master-data link', () => {
    const hash = `#abschnitt=${'x'.repeat(MASTER_DATA_LINK_MAX_LENGTH)}`;
    expect(parseMasterDataFragment(hash)).toEqual({ ok: true, data: undefined });
  });

  it('refuses more keys than allowed', () => {
    const keys = Array.from({ length: MASTER_DATA_LINK_MAX_KEYS + 1 }, (_, i) => `k${i}=x`);
    expect(parseMasterDataFragment(`#stammdaten=1&${keys.join('&')}`)).toMatchObject({
      ok: false,
      issue: 'tooManyKeys',
    });
  });

  it('has a German message for every issue', () => {
    for (const message of Object.values(MASTER_DATA_LINK_MESSAGES)) expect(message).toMatch(/\.$/);
  });
});

describe('single answers of the form a link opens (Tobias 2026-12-26)', () => {
  const data = { firma: 'Beispiel GmbH', 'feld.agUrlaubstage': '28.0', 'feld.agBefristet': 'nein' };

  it('writes and reads them under feld.<field id>', () => {
    const made = masterDataFragment(data, 'personalfragebogen');
    expect(made).toEqual({
      ok: true,
      fragment:
        '#stammdaten=1&formular=personalfragebogen&feld.agBefristet=nein&feld.agUrlaubstage=28.0&firma=Beispiel+GmbH&ende=3',
    });
    expect(made.ok && parseMasterDataFragment(made.fragment)).toEqual({
      ok: true,
      data,
      form: 'personalfragebogen',
    });
  });

  it('needs the form: the same field id may ask something else elsewhere', () => {
    expect(masterDataFragment(data)).toMatchObject({ ok: false, issue: 'formMissing' });
    expect(parseMasterDataFragment('#stammdaten=1&feld.agBefristet=nein')).toEqual({
      ok: false,
      issue: 'formMissing',
      detail: ['feld.agBefristet'],
    });
  });

  it.each(['feld.', 'feld.1a', 'feld.a.b', 'feld.Ag', 'frage.agBefristet', 'xfeld.a'])(
    'refuses the key %s',
    (key) => {
      expect(masterDataFragment({ [key]: 'x' }, 'lohnmeldung')).toMatchObject({
        ok: false,
        issue: 'invalidKey',
      });
      expect(parseMasterDataFragment(`#stammdaten=1&formular=a&${key}=x`)).toMatchObject({
        ok: false,
        issue: 'invalidKey',
      });
    },
  );

  it('has room for the questions of a whole part', () => {
    const many = Object.fromEntries(
      Array.from({ length: 120 }, (_, i) => [`feld.agFrage${i}`, 'Eine Antwort mit vier Worten']),
    );
    const made = masterDataFragment(many, 'personalfragebogen');
    expect(made.ok && parseMasterDataFragment(made.fragment)).toMatchObject({ data: many });
  });
});

describe('the form a link opens (Tobias 2026-11-03)', () => {
  it('names the form right after the marker, never a version', () => {
    const made = masterDataFragment({ firma: 'Beispiel Bau GmbH' }, 'sofortmeldung');
    expect(made).toEqual({
      ok: true,
      fragment: '#stammdaten=1&formular=sofortmeldung&firma=Beispiel+Bau+GmbH',
    });
    expect(masterDataFragment({}, 'sofortmeldung')).toEqual({
      ok: true,
      fragment: '#stammdaten=1&formular=sofortmeldung',
    });
  });

  it('reads the form apart from the master data', () => {
    expect(
      parseMasterDataFragment('#stammdaten=1&formular=sofortmeldung&betriebsnummer=12345671'),
    ).toEqual({ ok: true, data: { betriebsnummer: '12345671' }, form: 'sofortmeldung' });
    expect(parseMasterDataFragment('#stammdaten=1&formular=personalfragebogen')).toEqual({
      ok: true,
      data: {},
      form: 'personalfragebogen',
    });
  });

  // 2026-11-05: sepa-mandat was the first form id with a hyphen; the link checked it like a field
  // id and refused every link of that form ("Der Link enthält eine unbekannte oder ungültige Angabe").
  it('writes and reads a form id with a hyphen, as form ids allow', () => {
    const made = masterDataFragment({ glaeubigerId: 'DE98ZZZ09999999999' }, 'sepa-mandat');
    expect(made).toEqual({
      ok: true,
      fragment: '#stammdaten=1&formular=sepa-mandat&glaeubigerId=DE98ZZZ09999999999',
    });
    expect(made.ok && parseMasterDataFragment(made.fragment)).toEqual({
      ok: true,
      data: { glaeubigerId: 'DE98ZZZ09999999999' },
      form: 'sepa-mandat',
    });
  });

  it('keeps links without a form as they were', () => {
    expect(parseMasterDataFragment('#stammdaten=1&firma=X')).toEqual({
      ok: true,
      data: { firma: 'X' },
    });
  });

  it.each([
    ['#stammdaten=1&formular=a&formular=b', 'duplicateKey'],
    ['#stammdaten=1&formular=Sofort-Meldung', 'invalidKey'],
    ['#stammdaten=1&formular=sepa--mandat', 'invalidKey'],
    ['#stammdaten=1&formular=-sepa', 'invalidKey'],
    ['#stammdaten=1&formular=', 'invalidKey'],
  ])('refuses %s', (hash, issue) => {
    expect(parseMasterDataFragment(hash)).toMatchObject({ ok: false, issue });
  });

  it('never writes "formular" as master data or a malformed form', () => {
    expect(masterDataFragment({ formular: 'x' })).toMatchObject({ ok: false, issue: 'invalidKey' });
    expect(masterDataFragment({}, 'Sofort Meldung')).toMatchObject({
      ok: false,
      issue: 'invalidKey',
    });
  });
});
