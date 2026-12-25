// Personalfragebogen draft 1.4.0 (audit of 2026-12-25): texts about pensions at the start of the job,
// incomplete papers, relatives and farms; the characters of a missing name, and which papers the
// employer is offered. What the form asks, proposes and
// notes for given answers stands as cases in tests/faelle/personalfragebogen/. Fictitious persons.
import { deuevHints } from '../../src/logic/deuevZeichen';
import { fieldsById, type PartData } from '../../src/logic/form';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { availableOptions } from '../../src/logic/optionConditions';
import { currentPart } from '../../src/logic/questionnaire';
import type { Answers } from '../support/svCase';
import {
  employer,
  form,
  full,
  minijob,
  person,
  praktikum,
  student,
  training,
  withBoth,
} from '../support/svRegeln';

const fieldOf = (id: string) => {
  const field = fieldsById(form.definition).get(id);
  if (field === undefined) throw new Error(id);
  return field;
};

describe('texts', () => {
  it('asks both questions for the start of this job', () => {
    for (const id of ['bezugRente', 'bezugPension']) {
      expect(fieldOf(id).question).toMatch(/wenn diese Beschäftigung beginnt/);
      expect(fieldOf(id).help).toMatch(
        /Es zählt der Beginn dieser Beschäftigung, nicht der heutige/,
      );
    }
  });

  it('says what to enter when the day or month of birth, the place or the street name is missing', () => {
    expect(fieldOf('geburtsdatum').help).toContain(
      'Fehlt im Ausweis Tag oder Monat, tragen Sie dafür 01 ein',
    );
    expect(fieldOf('geburtsort').help).toContain('„unbekannt“');
    expect(fieldOf('strassenname').help).toMatch(/keinen Straßennamen[^.]*Ortsteils/);
  });

  it('names every answer about a reduced ability to work in the privacy notice', () => {
    const text = form.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';
    expect(text).toMatch(
      /Rente wegen Erwerbsminderung oder Berufsunfähigkeit[^.]*Pension wegen Dienstunfähigkeit/,
    );
  });

  it('asks for the relatives the Statuskennzeichen is for, not for every relative', () => {
    const field = fieldOf('agBeziehung');
    expect(field.question).not.toMatch(/verwandt/);
    expect(field.question).toMatch(/Ehegatte.*Lebenspartner.*Abkömmling/);
    expect(field.help).toMatch(/Eltern, Geschwister[^.]*„Nein“/);
  });

  it('claims in no hint that the tax details of the person are missing', () => {
    for (const hint of form.definition.checkHints ?? []) {
      expect(hint.message).not.toMatch(/von der Person noch/);
    }
  });

  it('names the time limits of a farm next to the general ones', () => {
    expect(fieldOf('agBeschaeftigungsart').help).toMatch(
      /in der Landwirtschaft 15 Wochen oder 90 Arbeitstage/,
    );
  });

  it('counts a taxed Pension or Betriebsrente like another employer (§ 38b Abs. 1 S. 2 Nr. 6 EStG)', () => {
    const help = fieldOf('dienstverhaeltnis').help;
    expect(help).toMatch(/nur diesen Arbeitgeber und keine Pension oder Betriebsrente/);
    expect(help).toMatch(/zählt dabei wie ein weiterer Arbeitgeber/);
  });

  it('names the Fachkräfte the 5 % are not for (§ 40a Abs. 3 S. 3 EStG)', () => {
    expect(fieldOf('agBesteuerung').help).toMatch(
      /5 % gelten nur .*nicht für land- und forstwirtschaftliche Fachkräfte/,
    );
  });
});

it('takes „+“ for the missing name without a warning and names it in the help', () => {
  expect(deuevHints('vorname', '+')).toEqual([]);
  expect(deuevHints('familienname', '+')).toEqual([]);
  expect(deuevHints('vorname', 'A+')).toContain('deuev.zeichen');
  expect(deuevHints('vorname', '++')).toContain('deuev.zeichen');
  expect(deuevHints('wohnort', '+')).toContain('deuev.zeichen');
  for (const id of ['vorname', 'agVorname']) expect(fieldOf(id).help).toContain('„+“');
  expect(normalizeFieldValue(fieldOf('vorname'), '+')).toMatchObject({ ok: true, value: '+' });
});

it('offers the request for the RV exemption where the job may be a Minijob (§ 6 Abs. 1b SGB VI)', () => {
  const offered = (p: Answers, a: Answers) => {
    const q = withBoth(p, a, form);
    const data = (role: string): PartData => currentPart(q, role)?.data ?? {};
    return availableOptions(form.definition, fieldOf('agUnterlagen'), data('arbeitgeber'), data)
      .map((option) => option.id)
      .includes('rvBefreiung');
  };
  expect(offered(person(), minijob())).toBe(true);
  expect(offered(person(), employer({ agMonatsentgelt: '500.00' }))).toBe(true);
  expect(offered(student({ artLautVereinbarung: 'festeStelle' }), praktikum())).toBe(false);
  // Not a Minijob, already free of the RV, or a clear „Nein“.
  expect(offered(person(), employer())).toBe(false);
  expect(offered(person(), training({ agMonatsentgelt: '500.00' }))).toBe(false);
  expect(offered(person({ ...full, geburtsdatum: '1955-05-17' }), minijob())).toBe(false);
  expect(
    offered(person({ artLautVereinbarung: 'minijob', rvBefreiungWunsch: 'nein' }), minijob()),
  ).toBe(false);
});
