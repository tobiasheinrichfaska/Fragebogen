// The Austritt against the data set of the electronic Arbeitsbescheinigung (Tobias 2026-11-15:
// „prüfe das mit einem agenten“). Checked that day in the BA's „Datensatz und Datenbausteine sowie
// Fehlerkatalog im BEA-Verfahren“ 4.6 (Datenbaustein DBKE), the Vordruck BA II 2 – 08/2023 and
// § 312 SGB III: what the Bescheinigung requires is asked, in its order; the special cases it treats
// apart are excluded; § 159 Abs. 1 S. 2 Nr. 9 and § 41 Abs. 3 SGB VI read in the law. The cases stand in
// tests/faelle/austritt/; here are the texts, the order of the questions and the notices.
import { join } from 'node:path';
import { activeInfoBlocks } from '../../src/logic/form';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { Questionnaire } from '../../src/logic/model';
import {
  createQuestionnaire,
  currentPart,
  setValue,
  startPart,
} from '../../src/logic/questionnaire';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const form: RegisteredForm = registeredFrom(readJson(join(FORMS_DIR, 'austritt', '1.0.0.json')));
const ROLE = 'arbeitgeber';

function draftWith(values: Record<string, unknown>): Questionnaire {
  return Object.entries(values).reduce(
    (q, [id, value]) => ok(setValue(q, form, ROLE, id, value)),
    ok(startPart(createQuestionnaire(QUESTIONNAIRE_ID, form), form, ROLE)),
  );
}
const fieldOf = (id: string) =>
  form.definition.sections.flatMap((s) => s.fields).find((f) => f.id === id);

describe('Befristung in the order of the Arbeitsbescheinigung (Nr. 62 to 67)', () => {
  it('asks the first end, the day of the contract, an extension, the form and the prospect', () => {
    const ids = form.definition.sections.flatMap((s) => s.fields).map((f) => f.id);
    const block = [
      'agBefristungUrspruenglichBis',
      'agBefristungAbschluss',
      'agBefristungVerlaengert',
      'agBefristungVerlaengertAm',
      'agBefristetBis',
      'agBefristungSchriftlich',
      'agBefristungWeiterbeschaeftigung',
    ];
    expect(ids.filter((id) => block.includes(id))).toEqual(block);
  });

  it('names the law that takes Textform for an end at the Regelaltersgrenze', () => {
    expect(fieldOf('agBefristungSchriftlich')?.help).toContain('§ 41 Abs. 3 SGB VI');
  });
});

// Checked 2026-12-29 (Tobias: „Austritt … dass die Angaben entsprechend erforderlich sind“) against the
// Vordruck Nr. 1 to 119 and the data blocks DBAG, DBAB, DBAZ and DBKE of 4.6: the working time, the
// last job, the place of work, whom to call and the working days were missing.
describe('what the Arbeitsbescheinigung asks besides the end', () => {
  it('knows every reason for a changed working time (AZAEGR 01 to 12)', () => {
    const column = fieldOf('agArbeitszeitAenderungen')?.columns?.find((c) => c.id === 'azGrund');
    expect(column?.options?.map((o) => o.id).sort()).toEqual(
      [
        'altersteilzeit', // 01
        'wertguthaben', // 02
        'elternzeit', // 03
        'pflegezeit', // 04
        'teilzeit', // 05
        'innerhalbTeilzeit', // 06
        'vollzeit', // 07
        'beschaeftigungssicherung', // 08
        'familienpflegezeit', // 09
        'innerhalbVollzeit', // 10
        'sonstiges', // 11
        'begleitung', // 12
      ].sort(),
    );
  });

  it('says which reason goes first and how to state a working time nobody can determine', () => {
    expect(fieldOf('agArbeitszeitAenderungen')?.help).toContain('wählen Sie den anderen');
    expect(fieldOf('agWochenstunden')?.help).toContain('99,99');
    expect(fieldOf('agArbeitsortAbweichend')?.help).toContain('Wechselnde Einsatzorte');
  });

  // The payroll has it of every firm (his decision of 2026-12-26 on the Personalfragebogen).
  it('does not ask for the Betriebsnummer', () => {
    expect(fieldOf('agBetriebsnummer')).toBeUndefined();
  });

  it('names the certificate for the Jobcenter where the paper form is needed', () => {
    const notice = form.definition.infoBlocks.find((b) => b.id === 'hinweisAblauf')?.text;
    for (const text of [notice, fieldOf('agArbeitsbescheinigungVerlangt')?.help]) {
      expect(text).toContain('Jobcenter');
      expect(text).toContain('Vordruck');
    }
  });
});

it('names the two kinds of delivery of the data set', () => {
  expect(fieldOf('agKuendigungZustellung')?.options?.map((o) => o.id)).toEqual([
    'persoenlich',
    'nichtPersoenlich',
  ]);
});

it('leaves out contributions to the Rentenversicherung or a Versorgungswerk from 50 (§ 158 Abs. 1 S. 6, 7)', () => {
  const help = fieldOf('agAbfindung')?.help ?? '';
  expect(help).toContain('§ 187a SGB VI');
  expect(help).toContain('Versorgungswerk');
  expect(help).toContain('50. Lebensjahr');
  expect(help).toContain('„Bemerkungen“');
  expect(fieldOf('agBemerkungen')?.label).toBe('Bemerkungen');
  expect(fieldOf('agAbfindungBrutto')?.help).toContain('nicht mitrechnen');
});

it('names the law on Arbeitsentgelt after the end', () => {
  expect(fieldOf('agEntgeltUeberEnde')?.help).toContain('§ 8 EFZG');
});

it('says the Sperrzeit of a late registration lasts one week, after § 159 Abs. 1 S. 2 Nr. 9', () => {
  const text = form.definition.infoBlocks.find((b) => b.id === 'hinweisArbeitsuche')?.text ?? '';
  expect(text).toContain('Sperrzeit von einer Woche');
  expect(text).toContain('§ 159 Abs. 1 S. 2 Nr. 9, Abs. 6 SGB III');
});

// Audit 2026-11-15: every notice came for every end, the Kündigung ones also after a death, and the
// employer had to confirm that he tells a deceased person to register as a job seeker.
describe('the notices that fit the way the employment ends', () => {
  const notices = (art: string) =>
    activeInfoBlocks(
      form.definition,
      ROLE,
      currentPart(draftWith({ agBeendigungsart: art }), ROLE)?.data ?? {},
    ).map((block) => block.id);
  it.each([
    [
      'kuendigungArbeitgeber',
      [
        'hinweisAblauf',
        'hinweisSchriftform',
        'hinweisZugang',
        'hinweisFristen',
        'hinweisBesondererSchutz',
        'hinweisBetriebsrat',
        'hinweisFreistellungUrlaub',
        'hinweisArbeitsuche',
      ],
    ],
    // Audit 2026-11-16: a Kündigung of the person the employer brought about counts for the
    // Massenentlassung (§ 17 Abs. 1 Satz 2 KSchG).
    [
      'kuendigungPerson',
      [
        'hinweisAblauf',
        'hinweisSchriftform',
        'hinweisZugang',
        'hinweisFristen',
        'hinweisBetriebsrat',
        'hinweisFreistellungUrlaub',
        'hinweisArbeitsuche',
      ],
    ],
    [
      'aufhebungsvertrag',
      [
        'hinweisAblauf',
        'hinweisSchriftform',
        'hinweisFristen',
        'hinweisBetriebsrat',
        'hinweisFreistellungUrlaub',
        'hinweisArbeitsuche',
      ],
    ],
    ['befristung', ['hinweisAblauf', 'hinweisFreistellungUrlaub', 'hinweisArbeitsuche']],
    ['gesetzTarif', ['hinweisAblauf', 'hinweisFreistellungUrlaub', 'hinweisArbeitsuche']],
    ['ausbildungsende', ['hinweisAblauf', 'hinweisFreistellungUrlaub']],
    ['tod', ['hinweisAblauf', 'hinweisFreistellungUrlaub']],
    // Audit 2026-11-16: no end at all (both excluded), and nothing chosen yet.
    ['wechselIntern', ['hinweisAblauf', 'hinweisFreistellungUrlaub']],
    ['betriebsuebergang', ['hinweisAblauf', 'hinweisFreistellungUrlaub']],
  ])('%s', (art, expected) => {
    // The privacy notice comes whatever the way the employment ends.
    expect(notices(art).sort()).toEqual([...expected, 'datenschutz'].sort());
  });

  it('shows no notice of an end before the way it ends is chosen', () => {
    const data = currentPart(draftWith({}), ROLE)?.data ?? {};
    expect(
      activeInfoBlocks(form.definition, ROLE, data)
        .map((block) => block.id)
        .sort(),
    ).toEqual(['datenschutz', 'hinweisAblauf', 'hinweisFreistellungUrlaub']);
  });

  it('keeps the exception for a training in the job-seeker notice', () => {
    const text = form.definition.infoBlocks.find((b) => b.id === 'hinweisArbeitsuche')?.text;
    expect(text).toContain('§ 38 Abs. 1 S. 4 SGB III');
  });

  it('counts what the employer brought about for a Massenentlassung', () => {
    const text = form.definition.infoBlocks.find((b) => b.id === 'hinweisBetriebsrat')?.text;
    expect(text).toContain('§ 17 Abs. 1 Satz 2 KSchG');
  });
});

// § 21 BBiG: the training ends with its time (Abs. 1), earlier on a passed exam (Abs. 2), later on
// a failed one when the person asks (Abs. 3).
it('names every end of a training in the help on the last day', () => {
  const help = fieldOf('agEndeArbeitsverhaeltnis')?.help ?? '';
  for (const part of ['§ 21 Abs. 1 BBiG', '§ 21 Abs. 2 BBiG', '§ 21 Abs. 3 BBiG']) {
    expect(help).toContain(part);
  }
});
