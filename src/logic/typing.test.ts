import type { FieldDefinition, FieldType } from './model';
import { normalizeDate } from './normalize';
import {
  caretAfterTyping,
  fromPicker,
  maskRest,
  pickerBounds,
  pickerValue,
  typedText,
} from './typing';

// iPhone test report 2026-11-04: the keypad has digits and a comma only, and people typed no
// separator because nothing showed that the dots appear by themselves.
const typing = (type: FieldType, keys: string) =>
  [...keys].reduce<string[]>((shown, key) => {
    shown.push(typedText(type, (shown.at(-1) ?? '') + key));
    return shown;
  }, []);

describe('typedText', () => {
  it('sets the dots of a date while digits are typed', () => {
    expect(typing('date', '02112026')).toEqual([
      '0',
      '02',
      '02.1',
      '02.11',
      '02.11.2',
      '02.11.20',
      '02.11.202',
      '02.11.2026',
    ]);
    expect(typedText('date', '02112026')).toBe('02.11.2026');
  });

  it('shows the comma of the German keypad as a dot', () => {
    expect(typedText('date', '02,11,2026')).toBe('02.11.2026');
    expect(typing('date', '1,2,2026').at(-1)).toBe('1.2.2026');
    expect(typedText('month', '11,2026')).toBe('11.2026');
  });

  it('keeps the dots the person types, also after one-digit days', () => {
    expect(typedText('date', '1.2.2026')).toBe('1.2.2026');
    expect(typedText('date', '02.')).toBe('02.');
    expect(typedText('date', '02.11.')).toBe('02.11.');
    expect(typedText('date', '')).toBe('');
  });

  it('lets backspace remove a dot instead of putting it back', () => {
    expect(typedText('date', '02.1'.slice(0, -1))).toBe('02.');
    expect(typedText('date', '02')).toBe('02');
  });

  it('sets the dot of a month after its two digits', () => {
    expect(typing('month', '112026').at(-1)).toBe('11.2026');
    expect(typedText('month', '1.2026')).toBe('1.2026');
  });

  it('changes nothing it shows again', () => {
    for (const shown of ['02.11.2026', '1.2.2026', '02.1', '29/10/2026', '2026-10-29']) {
      expect(typedText('date', shown)).toBe(shown);
    }
    for (const shown of ['11.2026', '1.2026', '11/2026']) {
      expect(typedText('month', shown)).toBe(shown);
    }
  });

  it('leaves pasted ISO dates and field types without dots or groups as typed', () => {
    expect(typedText('date', '2026-10-29')).toBe('2026-10-29');
    expect(typedText('month', '2026-10')).toBe('2026-10');
    expect(typedText('money', '12,50')).toBe('12,50');
    expect(typedText('number', '7,5')).toBe('7,5');
    expect(typedText('text', 'Müller, Anna 123')).toBe('Müller, Anna 123');
  });

  // Tobias 2026-11-13: „am besten immer formatiert anzeigen 4 4 4 .. 2“.
  it('groups an IBAN in fours while it is typed, the rest last, in capitals', () => {
    expect(typedText('iban', 'de89')).toBe('DE89');
    expect(typedText('iban', 'DE893')).toBe('DE89 3');
    expect(typedText('iban', 'DE89 3704 0044 0532 0130 00')).toBe('DE89 3704 0044 0532 0130 00');
    expect(typedText('iban', 'DE89370400440532013000')).toBe('DE89 3704 0044 0532 0130 00');
    // Backspace after a group removes the character, never a space that comes back.
    expect(typedText('iban', 'DE89 370')).toBe('DE89 370');
    expect(typedText('iban', 'DE89 ')).toBe('DE89');
  });

  it('groups the tax id and the SV number as on the documents', () => {
    expect(typedText('taxId', '86095742719')).toBe('86 095 742 719');
    expect(typedText('svNumber', '65170590m520')).toBe('65 170590 M 520');
  });

  it('leaves a pasted IBAN with other characters as it is, so nothing typed is lost', () => {
    expect(typedText('iban', 'DE89-3704-0044')).toBe('DE89-3704-0044');
  });

  it('turns every typed date into one the check accepts', () => {
    for (const keys of ['02112026', '1,2,2026', '17,05,1990', '29022028']) {
      expect(normalizeDate(typedText('date', keys)).ok).toBe(true);
    }
  });
});

// Audit 2026-12-23: after a correction in the middle the cursor stood at the end.
describe('caretAfterTyping', () => {
  /** The text with the cursor as "|" after typing left `raw`. */
  const after = (raw: string, forward = false, type: FieldType = 'iban') => {
    const caret = raw.indexOf('|');
    const text = raw.replace('|', '');
    const shown = typedText(type, text);
    const at = caretAfterTyping(type, text, caret, shown, forward);
    return `${shown.slice(0, at)}|${shown.slice(at)}`;
  };

  it('stays behind the character typed or before the one removed', () => {
    expect(after('DE89 3|04 0044 0532 0130 00')).toBe('DE89 3|040 0440 5320 1300 0');
    expect(after('DE89 38|040 0440 5320 1300 0')).toBe('DE89 38|04 0044 0532 0130 00');
    expect(after('dE89 3704|')).toBe('DE89 3704|');
    expect(after('d|E89')).toBe('D|E89');
  });

  it('stays at the end while typing there and after pasting', () => {
    expect(after('DE893|')).toBe('DE89 3|');
    expect(after('DE89370400440532013000|')).toBe('DE89 3704 0044 0532 0130 00|');
    expect(after('|')).toBe('|');
  });

  it('is not held by the space between two groups', () => {
    // Backspace took the space: the next one takes the digit before it.
    expect(after('DE89|3704')).toBe('DE89| 3704');
    // Delete took the space: the next one takes the digit behind it.
    expect(after('DE89|3704', true)).toBe('DE89 |3704');
    expect(after('DE89 3704|', true)).toBe('DE89 3704|');
  });

  // Audit 2026-12-23: a date corrected in the middle still threw the cursor to its end, and the next
  // Backspace deleted the year.
  it('stays where a date or month is corrected', () => {
    // Backspace and Delete at the dot, which comes back at once.
    expect(after('17|05.1990', false, 'date')).toBe('17|.05.1990');
    expect(after('17|05.1990', true, 'date')).toBe('17.|05.1990');
    expect(after('17.05|1990', false, 'date')).toBe('17.05|.1990');
    expect(after('03|2026', false, 'month')).toBe('03|.2026');
    expect(after('03|2026', true, 'month')).toBe('03.|2026');
    // A digit typed into the full day.
    expect(after('12|7.05.1990', false, 'date')).toBe('12|.7.05.1990');
  });

  it('stands behind the dot of a comma just typed in a date', () => {
    expect(after('17,|', false, 'date')).toBe('17.|');
    expect(after('17,|05.1990', false, 'date')).toBe('17.|05.1990');
    expect(after('17,|.05.1990', false, 'date')).toBe('17.|.05.1990');
    expect(after('03,|2026', false, 'month')).toBe('03.|2026');
  });

  it('stays at the end while a date is typed key by key', () => {
    for (const keys of ['17,05,1990', '17051990', '1,2,2026', '17.05.1990']) {
      let shown = '';
      for (const key of keys) {
        const typed = shown + key;
        shown = typedText('date', typed);
        expect(caretAfterTyping('date', typed, typed.length, shown)).toBe(shown.length);
      }
    }
  });
});

describe('maskRest', () => {
  it('shows the whole mask before anything is typed', () => {
    expect(maskRest('date', '')).toBe('TT.MM.JJJJ');
    expect(maskRest('month', '')).toBe('MM.JJJJ');
  });

  it('shows what is still to type, the dots included', () => {
    expect(typing('date', '0211').map((shown) => maskRest('date', shown))).toEqual([
      'T.MM.JJJJ',
      '.MM.JJJJ',
      'M.JJJJ',
      '.JJJJ',
    ]);
    expect(maskRest('date', '02.11.2026')).toBe('');
    expect(maskRest('month', '11.2')).toBe('JJJ');
  });

  it('shows no mask where the text does not follow it', () => {
    for (const text of ['1.', '1.2.2026', '2026-10-29', '02.11.20261', 'morgen']) {
      expect(maskRest('date', text)).toBeUndefined();
    }
  });

  it('has no mask for other field types', () => {
    expect(maskRest('text', '')).toBeUndefined();
    expect(maskRest('money', '')).toBeUndefined();
  });
});

describe('the date picker', () => {
  it('opens at the typed date when it is a real one', () => {
    expect(pickerValue('17.05.1990')).toBe('1990-05-17');
    expect(pickerValue('1.2.2026')).toBe('2026-02-01');
    expect(pickerValue('17.05.')).toBe('');
    expect(pickerValue('31.02.2026')).toBe('');
    expect(pickerValue('')).toBe('');
  });

  it('writes the picked date as typed text', () => {
    expect(fromPicker('1990-05-17')).toBe('17.05.1990');
    expect(fromPicker('')).toBe('');
    expect(fromPicker('2026-02-30')).toBe('');
  });

  it('offers the days within the field bounds, today included', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 4, 12));
    try {
      const birth = { id: 'geburtsdatum', type: 'date', maxDate: 'today' } as FieldDefinition;
      expect(pickerBounds(birth)).toEqual({ max: '2026-11-04' });
      const start = { id: 'beginn', type: 'date', minDate: '2025-01-01' } as FieldDefinition;
      expect(pickerBounds(start)).toEqual({ min: '2025-01-01' });
      expect(pickerBounds({ id: 'x', type: 'date' } as FieldDefinition)).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });
});
