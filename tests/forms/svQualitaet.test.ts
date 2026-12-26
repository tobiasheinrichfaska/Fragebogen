// Quality check of the SV proposals (Tobias 2026-11-01: "führe eine Qualitätskontrolle auf der
// Fragebogendefinition aus … für jeden Eingabepunkt, in welchen Kombinationen dies Auswirkungen auf
// die BGS und PGRS hat, und teste denkbare Varianten durch"). Three parts:
// 1. docs/sv-wirkung/: which answer moves which proposal, read off the rule tables;
// 2. docs/sv-varianten/: kinds of employment × pay × person, each with Personengruppe and
//    Beitragsgruppen, for review by a person;
// 3. rules every variant must keep (DEÜV Anlage 16 and more). Fictitious data.
// All three on version 1.0.0; the later versions are held by the case collection (tests/faelle/) and
// the calculators of tests/netz/.
import { join } from 'node:path';
import type { DerivationResult } from '../../src/logic/derivations';
import { derivationImpact, impactReport } from '../../src/logic/derivationImpact';
import { ANLAGE_16 } from '../support/anlage16';
import { FORMS_DIR, readJson, registeredFrom } from '../support/formFiles';
import { JOBS, PERSONS, variantName, variantsOf, type Variant } from '../support/svVarianten';

const form = registeredFrom(readJson(join(FORMS_DIR, 'personalfragebogen', '1.0.0.json')));
const { definition } = form;
const VARIANTS = variantsOf(form);

const shown = (result: DerivationResult | undefined) =>
  result?.status === 'proposed' ? `${result.value ?? ''}${result.check ? ' (prüfen)' : ''}` : '–';

function variantReport(): string {
  const lines = [
    `# Varianten der SV-Vorschläge – ${definition.title} ${definition.version}`,
    '',
    '> Erzeugt aus der Formulardefinition (`npm run catalogue`), nicht von Hand bearbeiten. Je Zeile',
    '> eine erfundene Kombination aus Beschäftigung (Angaben des Arbeitgebers), Person und – im',
    '> Minijob – dem Wunsch nach Befreiung von der Rentenversicherung, Beginn 02.11.2026. „(prüfen)“:',
    '> Der Vorschlag braucht einen Blick der lohnabrechnenden Stelle. „nicht gefragt“: Angaben des',
    '> Profils, die der Fragebogen in diesem Fall gar nicht stellt.',
    '',
    `${VARIANTS.length} Varianten.`,
  ];
  for (const job of JOBS) {
    lines.push(
      '',
      `## ${job.label}`,
      '',
      '| Person | RV-Befreiung | Personengruppe | Beitragsgruppen | Übergangsbereich | nicht gefragt |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const variant of VARIANTS.filter((v) => v.job === job)) {
      lines.push(
        `| ${PERSONS[variant.person]?.label ?? variant.person} | ${variant.rvBefreiung ?? '–'} | ${shown(variant.pgr)} | ${shown(variant.bgr)} | ${shown(variant.uebergang)} | ${variant.skipped.join(', ') || '–'} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

describe('docs/sv-wirkung/ and docs/sv-varianten/', () => {
  it('lists for every answer the proposals it moves', async () => {
    await expect(impactReport(definition)).toMatchFileSnapshot(
      `../../docs/sv-wirkung/${definition.id}-${definition.version}.md`,
    );
  });

  it('lists every variant with its proposals', async () => {
    await expect(variantReport()).toMatchFileSnapshot(
      `../../docs/sv-varianten/${definition.id}-${definition.version}.md`,
    );
  });
});

describe('impact analysis', () => {
  const impact = new Map(derivationImpact(definition).map((entry) => [entry.field.id, entry]));

  it('finds the direct and the deciding answers', () => {
    expect(impact.get('agBeschaeftigungsart')?.direct.map((use) => use.derivation)).toEqual(
      expect.arrayContaining(['personengruppe', 'bgrKv', 'bgrRv', 'bgrAv', 'bgrPv']),
    );
    // Whether the person draws a Rente decides whether its kind is asked, which decides KV, RV, PGR.
    expect(impact.get('bezugRente')?.gates).toContain('rentenart');
    expect(impact.get('geburtsdatum')?.direct.map((use) => use.derivation)).toEqual(
      expect.arrayContaining(['personengruppe', 'bgrRv', 'bgrAv']),
    );
    // A column acts through its table.
    expect(impact.has('agAusbildungsverguetung')).toBe(true);
    expect(impact.has('avBetrag')).toBe(false);
  });

  it('leaves out answers without any effect', () => {
    expect(impact.has('familienname')).toBe(false);
    expect(impact.has('iban')).toBe(false);
  });
});

// Findings of this quality check not decided yet: one line per variant that breaks a rule below;
// fixing the definition must remove it from here. Empty: those of 2026-11-01 are all decided (see
// the decisions below).
const KNOWN_FINDINGS: readonly string[] = [];

/** Rules whose breach is a finding to discuss rather than a plain bug. */
function findingsOf(v: Variant): string[] {
  const [kv = '', , , pv = ''] = [...(v.bgr?.value ?? '')];
  const found: string[] = [];
  // Contributions to KV (1, 3) or as Firmenzahler (9) carry PV; without KV contributions from this
  // job (0, or 6 = Pauschalbeitrag) there is no PV contribution from it either.
  if ('139'.includes(kv) && !['1', '2'].includes(pv)) found.push(`PV ${pv} bei KV ${kv}`);
  if ('06'.includes(kv) && pv !== '0') found.push(`PV ${pv} bei KV ${kv}`);
  // A student in an internship not required by the study rules keeps the Werkstudentenprivileg.
  if (
    v.person === 'student' &&
    v.job.label.startsWith('freiwilliges Praktikum') &&
    !(v.pgr?.value === '106' || v.pgr?.check)
  ) {
    found.push(`Personengruppe ${v.pgr?.value ?? ''} ohne Prüfung des Werkstudentenprivilegs`);
  }
  return found.map((text) => `${variantName(v)}: ${text}`);
}

const variant = (jobLabel: string, person: string, rv?: string) => {
  const found = VARIANTS.find(
    (v) => v.job.label.startsWith(jobLabel) && v.person === person && v.rvBefreiung === rv,
  );
  if (!found) throw new Error(`no variant ${jobLabel} · ${person}`);
  return found;
};
const proposal = (v: Variant) => ({ pgr: v.pgr?.value, pgrCheck: v.pgr?.check, bgr: v.bgr?.value });

// Tobias' decisions on the findings of 2026-11-01 ("es sollen am Ende die korrekten Schlüsse
// gezogen werden").
describe('the decided findings stay decided', () => {
  it('F1: Beihilfe frees KV and with it PV, also with voluntary statutory insurance', () => {
    expect(variant('sv-pflichtig, 3.000', 'beamterGkv').bgr?.value).toBe('0110');
  });

  it('F2: a student in a voluntary internship is judged as a Werkstudent, with a check', () => {
    expect(proposal(variant('freiwilliges Praktikum', 'student'))).toEqual({
      pgr: '106',
      pgrCheck: true,
      bgr: '0100',
    });
  });

  it('F3: Minijobs are added up – without a main job together, next to one from the second', () => {
    expect(proposal(variant('Minijob, 450', 'zweiterMinijob', 'nein'))).toMatchObject({
      pgr: '101',
      pgrCheck: true,
      bgr: '1111',
    });
    // The first Minijob next to a main job stays free …
    expect(proposal(variant('Minijob, 450', 'hauptjob', 'nein'))).toMatchObject({
      pgr: '109',
      bgr: '6100',
    });
    // … a second one is added to the main job: KV, RV, PV, but free in the AV.
    expect(proposal(variant('Minijob, 450', 'hauptjobUndMinijob', 'nein'))).toMatchObject({
      pgr: '101',
      pgrCheck: true,
      bgr: '1101',
    });
  });

  it('F4: berufsmäßig above the limit is not short-term; within the limit it stays short-term', () => {
    expect(proposal(variant('kurzfristige Aushilfe, 1.500', 'arbeitslos'))).toMatchObject({
      pgr: '101',
      pgrCheck: true,
    });
    expect(variant('kurzfristige Aushilfe, 1.500', 'arbeitslos').bgr?.value).not.toBe('0000');
    expect(proposal(variant('kurzfristige Aushilfe, 500', 'arbeitslos'))).toMatchObject({
      pgr: '110',
      bgr: '0000',
    });
    expect(proposal(variant('kurzfristige Aushilfe, 1.500', 'arbeitnehmer'))).toMatchObject({
      pgr: '110',
      bgr: '0000',
    });
  });

  it('F5: "sv-pflichtig" with Minijob pay is judged as a Minijob, with a check', () => {
    expect(proposal(variant('sv-pflichtig, 300', 'arbeitnehmer'))).toEqual({
      pgr: '109',
      pgrCheck: true,
      bgr: '6100',
    });
  });

  it('F6: who is already free in the RV is not asked about the Minijob exemption', () => {
    for (const person of ['vollrenteNachRag', 'vollrenteVerzicht', 'ragOhneRente', 'pensionaer']) {
      expect(variant('Minijob, 450', person, 'ja').skipped).toContain('rvBefreiungWunsch');
    }
    expect(variant('Minijob, 450', 'vollrenteVorRag', 'ja').skipped).not.toContain(
      'rvBefreiungWunsch',
    );
  });
});

describe('every variant keeps the rules of the SV proposals', () => {
  const cases = VARIANTS.map((v) => [variantName(v), v] as const);

  it.each(cases)('%s: proposes a Personengruppe and Beitragsgruppen', (_label, v) => {
    expect(v.pgr?.status).toBe('proposed');
    expect(v.bgr?.status).toBe('proposed');
    expect(v.bgr?.value).toMatch(/^[0-9?]{4}$/);
  });

  it.each(cases)('%s: Beitragsgruppen allowed for the Personengruppe (DEÜV Anlage 16)', (_l, v) => {
    const gruppe = v.pgr?.value ?? '';
    const digits = v.bgr?.value ?? '';
    // An open Personengruppe allows nothing to be compared; an open digit is left out.
    const allowed = gruppe === 'prüfen' ? [] : ANLAGE_16[gruppe];
    expect(allowed, `Personengruppe ${gruppe} not in the table`).toBeDefined();
    const wrong = [...digits].flatMap((digit, i) =>
      allowed?.length === 0 || digit === '?' || allowed?.[i]?.includes(digit)
        ? []
        : [`${['KV', 'RV', 'AV', 'PV'][i] ?? ''} ${digit} with ${gruppe}`],
    );
    expect(wrong).toEqual([]);
  });

  it('breaks the rules to discuss only in the known findings', () => {
    expect(VARIANTS.flatMap(findingsOf)).toEqual(KNOWN_FINDINGS);
  });

  it.each(cases)('%s: Übergangsbereich only for an employment that can have it', (_label, v) => {
    const without = ['102', '105', '109', '110', '121', '190'].includes(v.pgr?.value ?? '');
    expect({ pgr: v.pgr?.value, inside: without && v.uebergang?.value === '1' }).toEqual({
      pgr: v.pgr?.value,
      inside: false,
    });
  });

  it('sets the Übergangsbereich for 1.500 € in an ordinary job', () => {
    const v = VARIANTS.find(
      (x) => x.job.label.startsWith('sv-pflichtig, 1.500') && x.person === 'arbeitnehmer',
    );
    expect(v?.uebergang?.value).toBe('1');
  });

  it('asks every profile answer that matters, except where the case rules it out', () => {
    // Only these may be skipped: questions a case does not ask by design.
    const expected = new Set([
      'rvVerzicht',
      'praktikumArt',
      'rvBefreiungWunsch',
      'agAusserbetrieblich',
      'agBefristet',
    ]);
    const unexpected = VARIANTS.flatMap((v) =>
      v.skipped
        .filter((id) => !expected.has(id))
        .map((id) => `${v.job.label} · ${v.person}: ${id}`),
    );
    expect(unexpected).toEqual([]);
  });
});
