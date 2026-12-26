// The flow plans (docs/ablaufplan.html) of every published form and draft, generated from the
// definitions; every condition in a draft is explained (`because`). `npm run catalogue` rewrites
// the page.
import { join } from 'node:path';
import { flowPlanPage } from '../../src/build/flowPlanPage';
import { flowPlan, unexplainedConditions, type FlowStep } from '../../src/logic/flowPlan';
import { compareVersions, isTestVersion, type RegisteredForm } from '../../src/logic/formRegistry';
import {
  DRAFTS_DIR,
  FIXTURE_FORMS_DIR,
  FORMS_DIR,
  definitionFiles,
  readJson,
  registeredFrom,
} from '../support/formFiles';

// One plan per form: the newest version (a draft before the published one); older versions are named.
const allVersions = [
  ...definitionFiles(FORMS_DIR).map((file) => ({
    file,
    status: isTestVersion(file.file.slice(0, -'.json'.length))
      ? 'Veröffentlicht (Testfassung)'
      : 'Veröffentlicht',
  })),
  ...definitionFiles(DRAFTS_DIR).map((file) => ({
    file,
    status: 'Entwurf zur fachlichen Freigabe',
  })),
]
  .filter(({ file }) => file.file.endsWith('.json'))
  .map(({ file, status }) => ({ form: registeredFrom(readJson(file.path)), status }));
const entries = allVersions
  .filter(
    ({ form }) =>
      !allVersions.some(
        (other) =>
          other.form.definition.id === form.definition.id &&
          compareVersions(other.form.definition.version, form.definition.version) > 0,
      ),
  )
  .map((entry) => ({
    ...entry,
    older: allVersions
      .filter(
        (other) =>
          other.form.definition.id === entry.form.definition.id &&
          other.form.definition.version !== entry.form.definition.version,
      )
      .map((other) => `${other.form.definition.version} (eingefroren)`),
  }));

const personal = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));

function stepsOf(role: string): FlowStep[] {
  const station = flowPlan(personal).stations.find((s) => s.role.id === role);
  return station?.sections.flatMap((section) => section.steps) ?? [];
}

describe('docs/ablaufplan.html', () => {
  it('matches the definitions', async () => {
    const page = flowPlanPage(
      entries.map(({ form, status, older }) => ({ plan: flowPlan(form), status, older })),
    );
    await expect(page).toMatchFileSnapshot('../../docs/ablaufplan.html');
  });

  it('loads nothing from outside and runs no script', () => {
    const page = flowPlanPage(
      entries.map(({ form, status, older }) => ({ plan: flowPlan(form), status, older })),
    );
    expect(page).not.toMatch(/<script|<link|src=|https?:\/\//);
  });
});

describe('every draft explains its conditions', () => {
  it.each(
    allVersions
      .filter((entry) => entry.status.startsWith('Entwurf'))
      .map((entry) => [`${entry.form.definition.id} ${entry.form.definition.version}`, entry.form]),
  )('%s', (_name, form) => {
    expect(unexplainedConditions(form.definition)).toEqual([]);
  });
});

describe('flow plan of the Personalfragebogen', () => {
  it('numbers the questions of a station in interview order', () => {
    const steps = stepsOf('person');
    expect(steps.map((step) => step.number)).toEqual(steps.map((_, i) => i + 1));
  });

  it('marks the decision and why the person is asked about the kind of wage tax', () => {
    const steps = stepsOf('person');
    const art = steps.find((step) => step.fieldId === 'steuerart');
    const dienst = steps.find((step) => step.fieldId === 'dienstverhaeltnis');
    expect(art?.fromRole).toBe('Arbeitgeber: „Art der Lohnsteuer“');
    expect(art?.because).toContain('§ 40a EStG');
    expect(art?.opens).toContain(dienst?.number);
    expect(dienst?.dependsOn).toEqual([art?.number]);
    expect(dienst?.when).toContain('Art der Lohnsteuer');
  });

  it('recommends the employer first because the person then gets fewer questions', () => {
    const order = flowPlan(personal).order.join('\n');
    expect(order).toContain('Empfohlen: Arbeitgeber zuerst');
    expect(order).toContain('„Art der Lohnsteuer“');
  });

  // Audit 2026-12-23: names proposed both ways gave two recommendations that contradict each other.
  it('never recommends both stations of a pair first', () => {
    for (const { form } of allVersions) {
      const { definition } = form;
      const order = flowPlan(form).order;
      const first = (from: string, to: string) =>
        order.some(
          (note) => note.startsWith(`Empfohlen: ${from} zuerst.`) && note.includes(`Teil „${to}“`),
        );
      for (const { label: a } of definition.roles) {
        for (const { label: b } of definition.roles) {
          if (a === b) continue;
          expect(first(a, b) && first(b, a), `${definition.id} ${definition.version}`).toBe(false);
        }
      }
    }
  });

  it('says a proposed answer is asked in any case', () => {
    const form = registeredFrom(readJson(join(FORMS_DIR, 'sofortmeldung', '1.1.0.json')));
    const order = flowPlan(form).order;
    expect(order.join('\n')).not.toContain('Empfohlen');
    expect(order).toContain(
      'Liegt der abgeschlossene Teil „Arbeitgeber“ schon vor, steht im Teil „Beschäftigte ' +
        'Person“ schon da: „Familienname“, „Vornamen“. Gefragt wird es trotzdem und bleibt ' +
        'änderbar.',
    );
  });

  it('explains when the legal guardian is needed', () => {
    const guardian = flowPlan(personal).stations.find((s) => s.role.id === 'vertretung');
    expect(guardian?.needed).toContain('unter 18');
    expect(guardian?.because).toContain('§ 106 BGB');
  });

  it('shows only the newest version of each form', () => {
    // Sofortmeldung 0.1.0 was withdrawn when 0.2.0 was published (Tobias 2026-11-01); the test
    // versions 0.2.0–0.4.0 stay next to the first production version 1.0.0 (2026-11-03) while
    // questionnaires of them are on their way; 1.5.0 (2026-12-26) is the newest.
    const sofort = entries.filter((entry) => entry.form.definition.id === 'sofortmeldung');
    expect(sofort.map((entry) => entry.form.definition.version)).toEqual(['1.5.0']);
    expect(sofort[0]?.older).toEqual([
      '0.2.0 (eingefroren)',
      '0.3.0 (eingefroren)',
      '0.4.0 (eingefroren)',
      '1.0.0 (eingefroren)',
      '1.1.0 (eingefroren)',
      '1.2.0 (eingefroren)',
      '1.3.0 (eingefroren)',
      '1.4.0 (eingefroren)',
    ]);
  });

  // Audit 2026-12-24: every published form was headed „Testfassung“; only 0.x versions are.
  it('calls only the 0.x versions test versions', () => {
    const published = allVersions.filter(({ status }) => status.startsWith('Veröffentlicht'));
    expect(published.length).toBeGreaterThan(0);
    for (const { form, status } of published) {
      const { id, version } = form.definition;
      expect(status.includes('Testfassung'), `${id} ${version}`).toBe(version.startsWith('0.'));
    }
  });

  it('every draft states its validity and what it does not cover', () => {
    for (const { form, status } of allVersions) {
      if (!status.startsWith('Entwurf')) continue;
      expect(form.definition.validity, form.definition.id).toBeDefined();
      expect(form.definition.limits?.length ?? 0, form.definition.id).toBeGreaterThan(0);
    }
  });

  // Audit 2026-12-22 (finding 2): the plan said such fields are asked when the person comes first.
  it('says a field that is only taken over is never asked', () => {
    const dienstwagen = flowPlan(
      registeredFrom(readJson(join(FORMS_DIR, 'dienstwagen', '1.1.0.json'))),
    );
    const steps =
      dienstwagen.stations
        .find((s) => s.role.id === 'person')
        ?.sections.flatMap((section) => section.steps) ?? [];
    const fahrten = steps.find((step) => step.fieldId === 'fahrtenErlaubt');
    expect(fahrten?.onlyTaken).toBe(true);
    expect(steps.find((step) => step.fieldId === 'familienname')?.onlyTaken).toBeUndefined();
    const order = dienstwagen.order.join('\n');
    expect(order).toContain('„Fahrten zur ersten Tätigkeitsstätte erlaubt“ wird dort nie gefragt');
    expect(order).not.toMatch(
      /wird [^.]*„Fahrten zur ersten Tätigkeitsstätte erlaubt“[^.]* gefragt\./,
    );
    const page = flowPlanPage([{ plan: dienstwagen, status: 'Veröffentlicht', older: [] }]);
    expect(page).toContain('Wird nie gefragt');
  });

  // Audit 2026-12-24: the plan said „immer“ for a station that is never missing.
  it('says a station that only prefills is voluntary', () => {
    const mandat = flowPlan(registeredFrom(readJson(join(FORMS_DIR, 'sepa-mandat', '1.2.0.json'))));
    const needed = Object.fromEntries(mandat.stations.map((s) => [s.role.id, s.needed]));
    expect(needed.kanzlei).toBe('freiwillig – belegt nur Angaben der anderen vor');
    expect(needed.kontoinhaber).toBe('immer');
  });

  // Audit 2026-12-24: the plan put every notice first; the interview shows a conditional one after
  // the last asked question its condition reads.
  it('puts conditional notices after the questions they depend on', () => {
    const draft = entries.find(({ form }) => form.definition.id === 'eigenbeleg');
    if (!draft) throw new Error('no Eigenbeleg');
    const plan = flowPlan(draft.form);
    const station = plan.stations.find((s) => s.role.id === 'aussteller');
    const art = station?.sections
      .flatMap((section) => section.steps)
      .find((step) => step.fieldId === 'vorgangsart');
    expect(station?.notices).toContain('Wann ein Eigenbeleg hilft');
    expect(station?.notices.join()).not.toContain('Keine Vorsteuer');
    expect(station?.laterNotices.find((n) => n.title.startsWith('Keine Vorsteuer'))).toEqual({
      title: expect.stringContaining('(nur wenn bei „Art des Vorgangs“'),
      after: [art?.number],
      fixed: false,
    });
    const page = flowPlanPage([{ plan, status: draft.status, older: [] }]);
    expect(page).not.toMatch(/Zuerst die Hinweise:[^<]*Keine Vorsteuer/);
    expect(page).toMatch(new RegExp(`Keine Vorsteuer[^<]*: nach Nr\\. ${art?.number}\\b`));
  });

  it('says a notice comes first once another station has fixed what it depends on', () => {
    const zustimmung = flowPlan(
      registeredFrom(readJson(join(FORMS_DIR, 'steuerfreigabe', '1.1.0.json'))),
    );
    const mandant = zustimmung.stations.find((s) => s.role.id === 'mandant');
    expect(mandant?.laterNotices.length).toBeGreaterThan(0);
    expect(mandant?.laterNotices.every((notice) => notice.fixed)).toBe(true);
    const page = flowPlanPage([{ plan: zustimmung, status: 'Veröffentlicht', older: [] }]);
    expect(page).toContain('ganz am Anfang, wenn eine andere Station das schon festgelegt hat');
  });

  // Audit 2026-12-24: the plan listed such answers and columns as if they were always offered.
  it('says which answers and table columns are offered only under a condition', () => {
    const kindOf = (id: string, fieldId: string) => {
      const entry = entries.find(({ form }) => form.definition.id === id);
      if (!entry) throw new Error(`no ${id}`);
      return kindIn(entry.form, fieldId);
    };
    const kindIn = (form: RegisteredForm, fieldId: string) =>
      flowPlan(form)
        .stations.flatMap((station) => station.sections.flatMap((section) => section.steps))
        .find((step) => step.fieldId === fieldId)?.kind;
    const documents = kindOf('personalfragebogen', 'agUnterlagen');
    expect(documents).toContain(
      'Lohnsteuerbescheinigungen früherer Arbeitgeber in diesem Jahr (nur wenn nicht zutrifft, ' +
        'dass „Frühere Beschäftigungen im Kalenderjahr“ mit „Nein“ beantwortet ist) · ',
    );
    expect(documents).toMatch(/Schwerbehindertenausweis oder Gleichstellungsbescheid \(nur wenn /);
    const hourly = '(nur wenn bei „Art der Vergütung“ „Stundenlohn“ gewählt ist)';
    const firstDraft = registeredFrom(
      readJson(join(FIXTURE_FORMS_DIR, 'lohnmeldung', '0.1.0.json')),
    );
    const employees = kindIn(firstDraft, 'mitarbeitende');
    expect(employees).toContain(`Ausgefallene Stunden Urlaub ${hourly}`);
    expect(employees).toContain(`Ausgefallene Stunden Krankheit ${hourly}`);
  });

  it('names a field without an explanation', () => {
    const definition = structuredClone(personal.definition);
    const field = definition.sections
      .flatMap((section) => section.fields)
      .find((f) => f.id === 'geburtsname');
    if (!field) throw new Error('fixture changed');
    Reflect.deleteProperty(field, 'because');
    expect(unexplainedConditions(definition)).toEqual(['geburtsname']);
  });
});
