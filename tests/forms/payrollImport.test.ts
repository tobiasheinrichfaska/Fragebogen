// The monthly report as a file for the payroll program (Tobias 2026-12-29), with an invented program
// (tests/fixtures/export/monatswerte.json): one line per sum of the month, one per day of absence,
// and by name everything the file cannot hold. Fictitious data.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { FieldValue, Questionnaire } from '../../src/logic/model';
import { parsePayrollFormat, type PayrollFormat } from '../../src/logic/payrollFormat';
import {
  payrollDescription,
  payrollImport,
  type PayrollEntries,
  type PayrollImport,
} from '../../src/logic/payrollImport';
import { nextMonthPayroll } from '../../src/logic/payrollTable';
import { createQuestionnaire, setValue, startPart } from '../../src/logic/questionnaire';
import { encodeWindows1252 } from '../../src/logic/windows1252';
import { formVersion, readJson } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form = formVersion('lohnmeldung', '1.1.0');
const read = (path: string): unknown =>
  readJson(fileURLToPath(new URL(`../../${path}`, import.meta.url)));
const FIXTURE = 'tests/fixtures/export/monatswerte.json';
const formatOf = (raw: unknown): PayrollFormat => {
  const parsed = parsePayrollFormat(raw);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.format;
};
const FORMAT = formatOf(read(FIXTURE));

const COLUMNS = [
  { id: 'c1', kind: 'gehalt', number: '2000', label: 'Gehalt' },
  { id: 'c2', kind: 'stunden', number: '1000', label: 'Stundenlohn' },
  { id: 'c3', kind: 'zuschlag', number: '1100', label: 'Nachtzuschlag 25 %' },
  { id: 'c4', kind: 'betrag', number: '3000', label: 'Prämie' },
  { id: 'urlaubslohn', kind: 'urlaubslohn', number: '1500', label: 'Urlaubslohn' },
  { id: 'krankheitslohn', kind: 'krankheitslohn', number: '1600', label: 'Krankheitslohn' },
];
type Row = Record<string, unknown>;
const person = (n: number, row: Row): Row => ({
  rowId: `r${n}`,
  number: String(30 + n),
  name: `Person ${n}`,
  ...row,
});
const table = (rows: Row[], columns: unknown[] = COLUMNS) => ({ columns, rows });

/** A report of November 2026; `raw` as it is typed. */
const report = (rows: Row[], more: Record<string, unknown> = {}): Questionnaire =>
  Object.entries({
    abrechnungsmonat: '11.2026',
    agFirma: 'Beispiel Bau GmbH',
    mandantennummer: '10001',
    lohntabelle: table(rows),
    ...more,
  }).reduce(
    (q, [id, value]) => ok(setValue(q, form, 'arbeitgeber', id, value)),
    ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, 'arbeitgeber')),
  );
const ADVISOR: PayrollEntries = { advisor: '1234567', numbers: {} };
const made = (q: Questionnaire, entries = ADVISOR, format = FORMAT): PayrollImport =>
  payrollImport(q, form.definition, format, entries);
/** The lines of a file without its head. */
const lines = (result: PayrollImport, file = 0) =>
  (result.files[file]?.text ?? '').split('\r\n').slice(1, -1);
const only = (row: Row, entries = ADVISOR) => made(report([person(1, row)]), entries);

describe('sums of the month', () => {
  it('begins with adviser, client and month and ends every line', () => {
    const { files, blocking } = only({ cells: { c4: '100' } });
    expect(blocking).toEqual([]);
    expect(files).toHaveLength(1);
    expect(files[0]?.text).toBe('1234567;10001;11/2026\r\n31;3000;100,00;;;;;;\r\n');
  });

  it('writes hours with the rate of the report, surcharges and amounts without', () => {
    expect(
      lines(only({ cells: { c2: '142,5', c3: '10', c4: '1.250' }, rates: { c2: '15,5' } })),
    ).toEqual(['31;1000;142,50;15,50;;;;;', '31;1100;10,00;;;;;;', '31;3000;1250,00;;;;;;']);
  });

  it('writes no salary, which would be paid twice, and names it to compare', () => {
    const result = only({ cells: { c1: '1.500', c4: '10' } });
    expect(lines(result)).toEqual(['31;3000;10,00;;;;;;']);
    expect(result.left).toEqual([
      'Gehälter, zum Vergleich mit dem Programm (ohne Meldung des Vormonats): 31 Person 1 1.500,00 €',
    ]);
  });

  it('names hours without a rate, for which the program takes its own', () => {
    const result = only({ cells: { c2: '10' } });
    expect(lines(result)).toEqual(['31;1000;10,00;;;;;;']);
    expect(result.notes).toEqual([
      'Ohne Stundensatz in der Meldung, das Programm nimmt seinen eigenen: 31 Person 1 (Stundenlohn (1000)).',
    ]);
  });

  it('makes no file of a report without anything to pay, but names the rest', () => {
    const result = made(
      report([person(1, { cells: { c1: '1.500' }, leaves: true })], {
        besonderheiten: 'Umzug\nneue Anschrift folgt',
      }),
      { advisor: '', numbers: {} },
    );
    expect(result.files).toEqual([]);
    expect(result.blocking).toEqual([]);
    expect(result.left).toEqual([
      '31 Person 1: scheidet aus – das Ende der Beschäftigung',
      expect.stringContaining('1.500,00 €'),
      'Besonderheiten: Umzug / neue Anschrift folgt',
    ]);
  });
});

describe('what changed since last month', () => {
  const last = report([
    person(1, { cells: { c1: '1.500' } }),
    person(2, { rates: { c2: '15' } }),
    person(3, { cells: { c1: '900' } }),
  ]);
  const next = readRows(nextMonthPayroll(dataOf(last)));
  const changed = (n: number, row: Row) => ({ ...next[n], ...row });

  it('names a changed salary to be entered, not an unchanged one', () => {
    const { left } = made(
      report([
        changed(0, { cells: { c1: '1.600' } }),
        changed(1, {}),
        changed(2, {}),
        person(4, { cells: { c1: '700' } }),
      ]),
    );
    expect(left).toEqual([
      '31 Person 1: Gehalt (2000) 1.600,00 € (geändert, bisher 1.500,00 €)',
      '34 Person 4: Gehalt (2000) 700,00 € (neu)',
    ]);
  });

  it('reckons with a changed rate and says that the program still holds the former one', () => {
    const result = made(
      report([changed(1, { cells: { c2: '10' }, rates: { c2: '16' } }), changed(0, {})]),
    );
    expect(lines(result)).toEqual(['32;1000;10,00;16,00;;;;;']);
    expect(result.notes).toEqual([
      '32 Person 2: Stundensatz Stundenlohn (1000) 16,00 € (geändert, bisher 15,00 €). Bitte auch im Programm hinterlegen; Zuschläge rechnet es mit seinem eigenen Satz.',
    ]);
  });
});

describe('holidays and sickness', () => {
  const hourly = (days: string[], row: Row = {}) => only({ rates: { c2: '15' }, days, ...row });

  it('writes each day with its hours, wage type and rate', () => {
    expect(
      lines(hourly(['2026-11-03:c2:8', '2026-11-04:urlaub:8', '2026-11-05:halberUrlaub:4'])),
    ).toEqual([
      '31;1000;8,00;15,00;;;;;',
      '31;1500;;15,00;4;UR;8,00;1,00;',
      '31;1500;;15,00;5;UR;4,00;0,50;',
    ]);
  });

  it('takes a rate of its own for them', () => {
    expect(
      lines(hourly(['2026-11-04:krank:8'], { rates: { c2: '15', krankheitslohn: '16,2' } })),
    ).toEqual(['31;1600;;16,20;4;KR;8,00;1,00;']);
  });

  it('counts sickness that begins during the day as no whole day', () => {
    expect(lines(hourly(['2026-11-03:c2:4', '2026-11-03:krank:4']))).toEqual([
      '31;1000;4,00;15,00;;;;;',
      '31;1600;;15,00;3;KR;4,00;;',
    ]);
  });

  it('makes one line of several entries of a day', () => {
    expect(lines(hourly(['2026-11-03:halberUrlaub:4', '2026-11-03:halberUrlaub:3']))).toEqual([
      '31;1500;;15,00;3;UR;7,00;1,00;',
    ]);
  });

  it('writes a weekend within a sickness as days off and names one left out', () => {
    // 07. and 08.11.2026 are Saturday and Sunday.
    const whole = hourly([
      '2026-11-06:krank:8',
      '2026-11-07:krank',
      '2026-11-08:krank',
      '2026-11-09:krank:8',
    ]);
    expect(lines(whole)).toEqual([
      '31;1600;;15,00;6;KR;8,00;1,00;',
      '31;;;;7;KR;;;',
      '31;;;;8;KR;;;',
      '31;1600;;15,00;9;KR;8,00;1,00;',
    ]);
    expect(whole.notes).toEqual([]);
    const gap = hourly(['2026-11-06:krank:8', '2026-11-09:krank:8']);
    expect(lines(gap)).toHaveLength(2);
    expect(gap.notes).toEqual([
      '31 Person 1: krank vor und nach dem 07.–08.11.: Dauerte die Krankheit an, braucht das Programm auch diese Tage: beim Einlesen Lücken auffüllen lassen oder nachtragen.',
    ]);
    expect(hourly(['2026-11-03:krank:8', '2026-11-05:krank:8']).notes).toEqual([]);
  });

  it('names days without hours: a holiday stays without pay, a sick day out of the file', () => {
    const result = hourly(['2026-11-03:urlaub', '2026-11-04:krank']);
    expect(lines(result)).toEqual(['31;;;;3;UR;;1,00;']);
    expect(result.left).toEqual([
      '31 Person 1: Urlaub am 03.11. ohne alle Stunden: Der Tag steht in der Datei, der Lohn dafür nicht oder nur zum Teil',
      '31 Person 1: Krank am 04.11.: Das Programm braucht zu jedem Krankheitstag die ausgefallenen Stunden',
    ]);
  });

  it('pays hours typed as a sum once and names days without a date', () => {
    const result = only({
      rates: { c2: '15' },
      cells: { urlaubslohn: '16', urlaub: '2' },
    });
    expect(lines(result)).toEqual(['31;1500;16,00;15,00;;;;;']);
    expect(result.left).toEqual([
      '31 Person 1: Urlaub 2 Tage im Kalender, die Meldung nennt keine Daten',
    ]);
    // The same sum beside the days of the calendar: these carry no wage type of their own.
    expect(
      lines(
        only({
          rates: { c2: '15' },
          cells: { urlaubslohn: '16' },
          days: ['2026-11-03:urlaub', '2026-11-04:urlaub'],
        }),
      ),
    ).toEqual(['31;1500;16,00;15,00;;;;;', '31;;;;3;UR;;1,00;', '31;;;;4;UR;;1,00;']);
  });
});

describe('days of somebody with a salary', () => {
  const days = ['2026-11-03:urlaub', '2026-11-04:halberUrlaub', '2026-11-05:krank'];
  const salaried = (entries = ADVISOR) => only({ cells: { c1: '1.500' }, days }, entries);

  it('carry no wage type; for sickness the station asks for the hours of a day', () => {
    const open = salaried();
    expect(lines(open)).toEqual(['31;;;;3;UR;;1,00;', '31;;;;4;UR;;0,50;']);
    expect(open.left[0]).toBe(
      '31 Person 1: Krank am 05.11.: Das Programm braucht zu jedem Krankheitstag die ausgefallenen Stunden',
    );
    const box = open.numbers.find(({ label }) => label.startsWith('Stunden je Krankheitstag'));
    expect(box).toMatchObject({ label: 'Stunden je Krankheitstag für 31 Person 1', value: '' });
    const typed = salaried({ advisor: '1234567', numbers: { [box?.key ?? '']: '7,5' } });
    expect(lines(typed).at(-1)).toBe('31;;;;5;KR;7,50;1,00;');
    expect(typed.left).toHaveLength(1);
    const wrong = salaried({ advisor: '1234567', numbers: { [box?.key ?? '']: '25' } });
    expect(lines(wrong)).toHaveLength(2);
    expect(wrong.numbers.find(({ key }) => key === box?.key)?.problem).toBe('Bitte 0,01 bis 24.');
  });
});

describe('the late values for the month before', () => {
  const late = made(
    report([person(1, { cells: { c4: '10' } }), person(2, { cells: { c1: '900' } })], {
      fragVormonat: true,
      lohntabelleVormonat: table([
        person(1, {
          cells: { c1: '100' },
          rates: { c2: '15' },
          days: ['2026-10-05:c2:3', '2026-10-06:urlaub:8'],
        }),
        person(2, { cells: { urlaubslohn: '4' } }),
      ]),
    }),
  );

  it('come as a file of their own, sums only, because a calendar would replace the whole month', () => {
    expect(late.files.map(({ month, late: isLate }) => [month, isLate])).toEqual([
      ['11/2026', false],
      ['10/2026', true],
    ]);
    expect(late.files[1]?.text).toBe('1234567;10001;10/2026\r\n31;1000;3,00;15,00;;;;;\r\n');
  });

  it('take the number the report gives where they lack it', () => {
    const q = report([person(1, { cells: { c4: '10' } })], {
      fragVormonat: true,
      lohntabelleVormonat: table([person(1, { number: null, cells: { c4: '5' } })]),
    });
    expect(made(q).files[1]?.text).toBe('1234567;10001;10/2026\r\n31;3000;5,00;;;;;;\r\n');
  });

  it('name what cannot come as a sum', () => {
    expect(late.left).toEqual(
      expect.arrayContaining([
        '31 Person 1 (Nachtrag): Gehalt (2000) 100,00 €',
        '31 Person 1 (Nachtrag): Urlaub 1 Tag im Kalender (06.10.)',
        '32 Person 2 (Nachtrag): Urlaub 4,00 Std. neben dem Gehalt',
      ]),
    );
  });
});

describe('numbers', () => {
  const COLUMNS_OPEN = [{ id: 'c1', kind: 'betrag', number: null, label: 'Prämie' }];
  const open = report([], {
    lohntabelle: table(
      [
        { rowId: 'r1', number: null, name: 'Erika', cells: { c1: '10' } },
        { rowId: 'r2', number: '123456', name: 'Max', cells: { c1: '20' } },
        { rowId: 'r3', number: null, name: 'Ohne Werte' },
      ],
      COLUMNS_OPEN,
    ),
  });

  it('asks only for those the lines need and blocks the file until all are there', () => {
    const result = made(open, { advisor: '', numbers: {} });
    expect(result.numbers.map(({ label }) => label)).toEqual([
      'Beraternummer',
      'Mandantennummer',
      'Personalnummer für Erika',
      'Lohnart für Prämie',
      'Personalnummer für Max',
    ]);
    expect(result.blocking).toEqual([
      'Beraternummer fehlt (1000 bis 9999999).',
      'Personalnummer für Erika fehlt (1 bis 99999).',
      'Lohnart für Prämie fehlt (1 bis 5999 oder 8000 bis 9999).',
      'Personalnummer für Max fehlt (1 bis 99999).',
    ]);
    expect(result.files[0]?.lines).toHaveLength(2);
    expect(result.files[0]?.text).toBeUndefined();
    expect(result.numbers.at(-1)?.help).toBe(
      'in der Meldung steht „123456“, das Programm nimmt 1 bis 99999',
    );
  });

  const fill = (values: string[]) => {
    const keys = made(open)
      .numbers.slice(2)
      .map(({ key }) => key);
    return {
      advisor: '1234567',
      numbers: Object.fromEntries(keys.map((key, i) => [key, values[i] ?? ''])),
    };
  };

  it('takes typed ones without leading zeros', () => {
    expect(lines(made(open, fill(['007', '3000', '8'])))).toEqual([
      '7;3000;10,00;;;;;;',
      '8;3000;20,00;;;;;;',
    ]);
  });

  it('refuses one number for two people and one out of range', () => {
    expect(made(open, fill(['7', '3000', '7'])).blocking).toEqual([
      'Personalnummer 7 steht bei Erika und bei Max.',
    ]);
    const wrong = made(open, fill(['7', '6000', '8']));
    expect(wrong.blocking).toHaveLength(1);
    expect(wrong.numbers.find(({ label }) => label.startsWith('Lohnart'))?.problem).toBe(
      'Bitte 1 bis 5999 oder 8000 bis 9999.',
    );
  });

  it('asks again for a number the report gives to two people', () => {
    const q = report([
      person(1, { cells: { c4: '10' } }),
      person(2, { number: '31', cells: { c4: '20' } }),
    ]);
    const open = made(q);
    expect(open.numbers.slice(2).map(({ label, help }) => [label, help])).toEqual([
      ['Personalnummer für Person 1', 'in der Meldung steht „31“ auch bei einer anderen Person'],
      ['Personalnummer für Person 2', 'in der Meldung steht „31“ auch bei einer anderen Person'],
    ]);
    const typed = Object.fromEntries(
      open.numbers.slice(2).map(({ key }, i) => [key, String(31 + i)]),
    );
    expect(lines(made(q, { advisor: '1234567', numbers: typed }))).toEqual([
      '31;3000;10,00;;;;;;',
      '32;3000;20,00;;;;;;',
    ]);
  });

  it('takes one number under two spellings of a name in the two tables for one person', () => {
    const q = report([person(1, { cells: { c4: '10' } })], {
      fragVormonat: true,
      lohntabelleVormonat: table([person(1, { name: 'P. Eins', cells: { c4: '5' } })]),
    });
    expect(made(q).blocking).toEqual([]);
  });

  it('keeps two people of one name apart', () => {
    const twins = report([], {
      lohntabelle: table(
        [
          { rowId: 'r1', number: null, name: 'Max', cells: { c1: '10' } },
          { rowId: 'r2', number: null, name: 'Max', cells: { c1: '20' } },
        ],
        COLUMNS_OPEN,
      ),
    });
    expect(made(twins).numbers.filter(({ label }) => label.includes('Max'))).toHaveLength(2);
  });

  it('takes the client of the report unless another is typed', () => {
    const q = report([person(1, { cells: { c4: '10' } })], { mandantennummer: '123456' });
    expect(made(q).blocking).toEqual(['Mandantennummer fehlt (1 bis 99999).']);
    expect(made(q, { ...ADVISOR, client: '77' }).files[0]?.text).toMatch(/^1234567;77;11\/2026/);
  });
});

describe('a table made outside the app', () => {
  // Values the input refuses reach the file only by a crafted one.
  const crafted = (row: Row): PayrollImport => {
    const q = structuredClone(report([person(1, { cells: { c4: '10' } })]));
    const data = q.parts.arbeitgeber?.[0]?.data as Record<string, FieldValue>;
    data.lohntabelle = { columns: COLUMNS, rows: [person(1, row)] } as unknown as FieldValue;
    return made(q);
  };

  it('names values no line can hold and never writes a text into the file', () => {
    const result = crafted({
      cells: { c2: '800.00', c3: 'viel;1', c4: '10.00' },
      rates: { c2: '15.00' },
    });
    expect(lines(result)).toEqual(['31;3000;10,00;;;;;;']);
    expect(result.left).toHaveLength(2);
    expect(crafted({ cells: { c2: '8.00' }, rates: { c2: '1000.00' } }).files).toEqual([]);
  });

  it('names days whose hours no line could pay as the report says', () => {
    const days = ['2026-11-04:krank:8.00', '2026-11-05:urlaub:8.00'];
    const result = crafted({ rates: { c2: '1000.00' }, cells: { c4: '10.00' }, days });
    expect(lines(result)).toEqual(['31;3000;10,00;;;;;;']);
    expect(result.left).toEqual([
      '31 Person 1: Urlaub 8,00 Std. zu 1.000,00 €',
      '31 Person 1: Krank 8,00 Std. zu 1.000,00 €',
    ]);
    const typed = crafted({
      cells: { c1: '1500.00', krankheitslohn: '8.00' },
      days: ['2026-11-04:krank'],
    });
    expect(typed.left).toContain('31 Person 1: Krank 8,00 Std. neben dem Gehalt');
  });

  it('books no day of another month under this one', () => {
    const result = crafted({
      rates: { c2: '15.00' },
      cells: { c4: '10.00' },
      days: ['2026-10-05:urlaub:8.00'],
    });
    expect(lines(result)).toEqual(['31;3000;10,00;;;;;;']);
    expect(result.left).toEqual([
      '31 Person 1: Kalendertage eines anderen Monats (05.10.2026): Gearbeitete Stunden stehen in den Summen der Datei, Urlaub und Krankheit nicht',
    ]);
  });
});

describe('the description of the lines', () => {
  it('is refused with a slot twice, an unknown key or a range upside down', () => {
    const raw = read(FIXTURE) as Record<string, unknown>;
    const issues = (change: Record<string, unknown>) => {
      const parsed = parsePayrollFormat({ ...raw, ...change });
      return parsed.ok ? [] : parsed.issues.map(({ path }) => path);
    };
    expect(issues({})).toEqual([]);
    expect(issues({ columns: [...FORMAT.columns, 'day'] })).toEqual(['$.columns']);
    expect(issues({ mehr: 1 })).toEqual(['$.mehr']);
    expect(issues({ version: 2 })).toEqual(['$.version']);
    expect(issues({ numbers: { ...FORMAT.numbers, client: [9, 1] } })).toEqual([
      '$.numbers.client',
    ]);
  });

  it('ends every line as the program expects', () => {
    expect(payrollDescription(FORMAT).startsWith('[Kopf]\r\nSpalten = 9\r\n')).toBe(true);
  });
});

// The real program's names stay local (config/monatswerte.local.json, gitignored).
const LOCAL = fileURLToPath(new URL('../../config/monatswerte.local.json', import.meta.url));
describe.skipIf(!existsSync(LOCAL))('the local description', () => {
  it('names as many columns as the lines have, in a text the program can read', () => {
    const format = formatOf(JSON.parse(readFileSync(LOCAL, 'utf8')));
    const named = format.description.lines.filter((line) => /^\S+\d+ = \S/.test(line));
    expect(named.length === format.columns.length).toBe(true);
    expect(format.description.lines.some((line) => line.endsWith(` = ${named.length}`))).toBe(true);
    expect(encodeWindows1252(payrollDescription(format)).ok).toBe(true);
    expect(format.form).toBe(form.definition.id);
    const written = lines(made(report([person(1, { cells: { c4: '10' } })]), ADVISOR, format));
    expect(written.map((line) => line.split(';').length === named.length)).toEqual([true]);
  });
});

function dataOf(q: Questionnaire): FieldValue {
  return q.parts.arbeitgeber?.[0]?.data.lohntabelle ?? null;
}
function readRows(value: FieldValue): Row[] {
  return (value as unknown as { rows: Row[] }).rows;
}
