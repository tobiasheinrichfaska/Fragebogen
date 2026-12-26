// The list of documents offers only what fits the answers (Tobias 2026-11-13: „nur anzeigen was
// sinnvoll ist? dann ja“) — answers with a condition, also over the person's sealed part.
import { join } from 'node:path';
import { parseFormDefinition } from '../../src/logic/formDefinition';
import type { PartData } from '../../src/logic/form';
import type { FieldDefinition } from '../../src/logic/model';
import { availableOptions } from '../../src/logic/optionConditions';
import { FORMS_DIR, formVersion, readJson, registeredFrom } from '../support/formFiles';

const raw = readJson(join(FORMS_DIR, 'personalfragebogen', '1.1.0.json'));
const { definition } = registeredFrom(raw);
const field = definition.sections
  .flatMap((s) => s.fields)
  .find((f) => f.id === 'agUnterlagen') as FieldDefinition;

const offered = (employer: PartData, person?: PartData) =>
  availableOptions(definition, field, employer, (role) =>
    role === 'person' ? person : undefined,
  ).map((option) => option.id);

describe('Personalfragebogen 1.1.0: the documents the employer has', () => {
  it('offers every document that hangs on the person while the person has not finished', () => {
    const shown = offered({}, undefined);
    for (const byPerson of [
      'aufenthaltstitel',
      'kvNachweis',
      'pkvBescheinigung',
      'kvBefreiungsbescheid',
      'rentenbescheid',
      'pensionsbescheid',
      'kinderNachweise',
      'lstbVorarbeitgeber',
      'elternzeitZustimmung',
      'versorgungswerkBefreiung',
      'schulbescheinigung',
      'rvBefreiung',
    ]) {
      expect(shown).toContain(byPerson);
    }
    // The employer's own answers are known: without „VL: Ja“ no VL contract.
    expect(shown).not.toContain('vwlVertrag');
  });

  it('hides what the person’s answers rule out, keeps what is always possible', () => {
    const shown = offered(
      { agBeschaeftigungsart: 'svpflichtig', agVwl: false, agBav: 'keine', agSozialkasse: 'nein' },
      {
        deutscheStaatsangehoerigkeit: true,
        krankenversicherung: 'gesetzlich',
        bezugRente: false,
        bezugPension: false,
        vorbeschJahr: false,
        elternzeitAnderswo: false,
      },
    );
    for (const always of ['arbeitsvertrag', 'steuerId', 'svAusweis', 'jarbschg', 'kirchensteuer']) {
      expect(shown).toContain(always);
    }
    expect(shown).toContain('kvNachweis');
    for (const ruledOut of [
      'aufenthaltstitel',
      'pkvBescheinigung',
      'rentenbescheid',
      'pensionsbescheid',
      'lstbVorarbeitgeber',
      'vwlVertrag',
      'bav',
      'rvVerzicht',
      'praktikumOrdnung',
      'sozialkasse',
    ]) {
      expect(shown).not.toContain(ruledOut);
    }
  });

  it('offers a document as soon as an answer on either side calls for it', () => {
    expect(offered({ agVwl: true }, {})).toContain('vwlVertrag');
    expect(offered({ agSozialkasse: 'nein' }, { sozialkasseBetrieb: 'ja' })).toContain(
      'sozialkasse',
    );
    expect(offered({ agBeschaeftigungsart: 'werkstudent' }, {})).toContain('immatrikulation');
    expect(offered({}, { deutscheStaatsangehoerigkeit: false })).toContain('aufenthaltstitel');
  });

  // Audit 2026-12-25: hidden, a ticked document could not be taken out any more.
  it('keeps offering a document the question was opened with', () => {
    const employer = { agVwl: false, agUnterlagen: ['vwlVertrag'] };
    const ids = (held?: string[]) =>
      availableOptions(definition, field, employer, () => undefined, held).map((o) => o.id);
    expect(ids(['vwlVertrag'])).toContain('vwlVertrag');
    expect(ids([])).not.toContain('vwlVertrag');
    expect(ids()).not.toContain('vwlVertrag');
  });
});

// Audit 2026-12-23: offered in a Minijob only, so the signed waiver of a pensioner in a normal job
// could not be recorded and the hint „liegt noch nicht vor“ never went away.
describe('Personalfragebogen 1.3.0: the waiver of the pension exemption', () => {
  const latest = registeredFrom(
    readJson(join(FORMS_DIR, 'personalfragebogen', '1.3.0.json')),
  ).definition;
  const documents = latest.sections
    .flatMap((s) => s.fields)
    .find((f) => f.id === 'agUnterlagen') as FieldDefinition;
  const waiver = (employer: PartData, person?: PartData) =>
    availableOptions(latest, documents, employer, (role) =>
      role === 'person' ? person : undefined,
    )
      .map((option) => option.id)
      .includes('rvVerzicht');

  it.each(['svpflichtig', 'minijob'])('follows the person’s answer (%s)', (art) => {
    const employer = { agBeschaeftigungsart: art };
    const pensioner = { geburtsdatum: '1958-01-01', bezugRente: true, rentenart: 'altersvoll' };
    expect(waiver(employer, { ...pensioner, rvVerzicht: 'ja' })).toBe(true);
    expect(waiver(employer, { ...pensioner, rvVerzicht: 'beratung' })).toBe(true);
    expect(waiver(employer, { ...pensioner, rvVerzicht: 'nein' })).toBe(false);
    expect(waiver(employer, { geburtsdatum: '1990-05-17', bezugRente: false })).toBe(false);
  });

  it('stays offered while the person has not finished', () => {
    expect(waiver({ agBeschaeftigungsart: 'svpflichtig' })).toBe(true);
  });
});

// Audit 2026-12-24: hidden from ordinary employees, who are never asked about earlier jobs of the
// year — the people whose certificates matter for one-off payments (§ 39b Abs. 3 S. 2 EStG).
describe('Personalfragebogen 1.5.0: the certificates of earlier employers this year', () => {
  const { definition } = formVersion('personalfragebogen', '1.5.0');
  const documents = definition.sections
    .flatMap((s) => s.fields)
    .find((f) => f.id === 'agUnterlagen') as FieldDefinition;

  it.each<[string, PartData | undefined, boolean]>([
    ['the person has not finished', undefined, true],
    ['feste Stelle, never asked', { artLautVereinbarung: 'festeStelle' }, true],
    ['Aushilfe with an earlier job', { artLautVereinbarung: 'aushilfe', vorbeschJahr: true }, true],
    ['Aushilfe without one', { artLautVereinbarung: 'aushilfe', vorbeschJahr: false }, false],
  ])('%s', (_case, person, expected) => {
    const ids = availableOptions(
      definition,
      documents,
      { agBeschaeftigungsart: 'svpflichtig' },
      (role) => (role === 'person' ? person : undefined),
    ).map((option) => option.id);
    expect(ids.includes('lstbVorarbeitgeber')).toBe(expected);
  });
});

describe('answers with a condition — definition rules', () => {
  const withCondition = (condition: unknown) => {
    const copy = structuredClone(raw) as {
      sections: { fields: { id: string; options?: Record<string, unknown>[] }[] }[];
    };
    const target = copy.sections.flatMap((s) => s.fields).find((f) => f.id === 'agUnterlagen');
    const option = target?.options?.[0];
    if (option) option.showIf = condition;
    const parsed = parseFormDefinition(copy);
    return parsed.ok ? [] : parsed.issues.map((issue) => issue.message);
  };

  it('accepts a condition over the person’s and the employer’s earlier answers', () => {
    expect(withCondition({ field: 'kinder', equals: true })).toEqual([]);
    expect(withCondition({ field: 'agVwl', equals: true })).toEqual([]);
  });

  it('refuses an unknown field and a value the field cannot have', () => {
    expect(withCondition({ field: 'gibtEsNicht', equals: true })).toContain(
      'unknown field "gibtEsNicht"',
    );
    expect(withCondition({ field: 'krankenversicherung', equals: 'gibtEsNicht' })).not.toEqual([]);
  });

  it('refuses an answer of the same role asked later', () => {
    const later = definition.sections
      .flatMap((s) => s.fields)
      .filter((f) => f.role === 'arbeitgeber');
    const after = later[later.findIndex((f) => f.id === 'agUnterlagen') + 1];
    if (after === undefined) return;
    expect(withCondition({ field: after.id, answered: true })).toContain(
      `"${after.id}" must come before "agUnterlagen" (interview order)`,
    );
  });
});
