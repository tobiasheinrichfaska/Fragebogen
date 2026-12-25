// Personalfragebogen 1.4.0: what its texts, notices and offered answers say (audit of December 2026,
// findings F2.5 to F2.11 and later ones; the reasons stand in docs/rechtliches.md § 12). What the
// form asks, proposes, notes and refuses for given answers stands as cases in
// tests/faelle/personalfragebogen/.
import { fieldsById } from '../../src/logic/form';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { availableOptions } from '../../src/logic/optionConditions';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  newestPublished,
  readJson,
} from '../support/formFiles';
import { before, form } from '../support/svRegeln';

const fieldOf = (id: string) => {
  const field = fieldsById(form.definition).get(id);
  if (field === undefined) throw new Error(id);
  return field;
};
const hintOf = (id: string) => form.definition.checkHints?.find((h) => h.id === id);

it('shows these hints while filling in too, not only to the Kanzlei', () => {
  const ids = [
    ...['pauschalsteuerArt', 'pauschalsteuerArbeitstage', 'pauschalsteuerStundenlohn'],
    ...['pauschalsteuerLandwirtschaft', 'ausbildungsverguetungOhneAusbildung'],
    ...['gdbUnter50', 'gdbGleichgestelltAb50', 'gdbGleichgestelltUnter30'],
    ...['befristungLaengerAlsAushilfe', 'befristungLaengerAlsPraktikum', 'ruhestandOhneRente'],
  ];
  for (const id of ids) expect(hintOf(id)?.showWhileFilling, id).toBe(true);
});

describe('help, questions and reasons', () => {
  it('the chosen Krankenkasse: from the list, and what happens without an answer (§ 175 Abs. 3 SGB V)', () => {
    expect(fieldOf('gewaehlteKrankenkasse').suggestionsFrom).toBe('gkvKrankenkassen202610');
    expect(fieldOf('gewaehlteKrankenkasse').help).toMatch(/zuletzt versichert.*Arbeitgeber/);
  });

  it('the flat-rate wage tax: the limits, the Versorgungswerk and the missing tax data (§ 40a EStG)', () => {
    expect(fieldOf('agBesteuerung').help).toMatch(/18 zusammenhängende/);
    expect(fieldOf('agBesteuerung').help).toMatch(/19 € je Stunde/);
    expect(fieldOf('agBesteuerung').help).toMatch(/2 %[^.]*15 %[^.]*Versorgungswerk/);
    const flat = (form.definition.checkHints ?? []).filter((h) =>
      h.id.startsWith('pauschalsteuer'),
    );
    expect(flat).toHaveLength(11);
    for (const hint of flat) expect(hint.message).toMatch(/Steuerklasse und Kirchensteuer/);
  });

  it('ranks the own pension before the one of a surviving spouse', () => {
    expect(fieldOf('rentenart').help).toMatch(
      /eigene Rente aus der deutschen Rentenversicherung.*Hinterbliebenenrente.*nur, wenn Sie keine eigene/,
    );
  });

  it('the exemption from the RV: for a Werkstudent and an internship too, with the minimum contribution', () => {
    expect(fieldOf('rvBefreiungWunsch').help).toMatch(/Werkstudententätigkeit.*Praktikum.*603 €/);
    expect(fieldOf('rvBefreiungWunsch').help).toContain('175 €');
  });

  it('says how to enter a birth name with its prefix', () => {
    expect(fieldOf('geburtsname').help).toMatch(/mit Vorsatzwort.*„von der Heide“/);
  });

  it('no longer sends the person to a button that leads nowhere', () => {
    expect(fieldOf('steuerId').help).not.toContain('Vorerst überspringen');
    expect(fieldOf('steuerIdVorhanden').help).toMatch(/drei Monate[^.]*vorläufige Steuerklasse/);
  });

  it('lets the employer name a company car without its details', () => {
    const table = fieldOf('agSachbezuege');
    expect(table.help).not.toContain('Dienstwagen tragen Sie hier nicht ein');
    expect(table.help).toMatch(/Dienstwagen[^.]*nur die Art/);
    const kinds = table.columns?.find((c) => c.id === 'sbArt')?.options ?? [];
    expect(kinds.find((o) => o.id === 'dienstwagen')?.label).toMatch(/eigener Fragebogen/);
  });

  it('leaves out in an Inklusionsbetrieb only who comes from a recognised Werkstatt (127)', () => {
    const workshop = /im Anschluss an eine Beschäftigung in einer anerkannten Werkstatt/;
    const field = fieldOf('agEinrichtungTeilnehmer');
    expect(field.question).toMatch(workshop);
    expect(field.help).toMatch(/Andere behinderte Beschäftigte eines Inklusionsbetriebs.*„Nein“/);
    const exclusion = form.definition.exclusions?.find((e) => e.id === 'einrichtung');
    expect(exclusion?.message).toMatch(workshop);
  });

  it('frees the hours over 20 of a student only at the edges of the day and for 26 weeks', () => {
    const help = fieldOf('agVorlesungszeitStunden').help;
    expect(help).not.toContain('überwiegend');
    expect(help).toMatch(/Stunden über 20 hinaus.*26 Wochen/);
  });

  it('nobody is sent to „im Ruhestand“ any more', () => {
    expect(fieldOf('status').help).not.toMatch(/„im Ruhestand“/);
  });

  it('says which pensions do not count: the list has no answer for them', () => {
    expect(fieldOf('bezugRente').help).toContain('Betriebsrente');
    expect(fieldOf('bezugRente').help).toContain('antworten Sie mit „Nein“');
  });

  it('says how to enter a training or an internship without pay', () => {
    expect(fieldOf('agEntgeltArt').help).toContain('„festes Monatsentgelt“ und geben 0 € an');
    expect(hintOf('entgeltOhneVorruhestand')?.message).toContain('„festes Monatsentgelt“ mit 0 €');
  });

  it('names the source of the outlook on further employment; no form in use or draft carries a working note', () => {
    expect(fieldOf('agBefristungAussicht').because).toContain('§ 312 SGB III');
    const drafts = definitionFiles(DRAFTS_DIR).map(({ path }) => readJson(path));
    const inUse = [...new Set(definitionFiles(FORMS_DIR).map(({ folder }) => folder))].map(
      (id) => newestPublished(id).definition,
    );
    expect(drafts.length).toBeGreaterThan(0);
    expect(inUse.length).toBeGreaterThan(3);
    for (const form of [...drafts, ...inUse]) {
      expect(JSON.stringify(form)).not.toMatch(
        /(?:noch|Fundstelle) (?:zu|nicht) (?:prüfen|geprüft|verifiziert)|TODO|FIXME/,
      );
    }
  });

  it('judges and soldiers find their status next to the civil servants, not under „Wehrdienst“', () => {
    const label = fieldOf('status').options?.find((o) => o.id === 'beamter')?.label;
    expect(label).toMatch(/Beamt.*Richter.*Soldat/);
    expect(fieldOf('status').help).toMatch(
      /auf Zeit[^.]*nicht „Freiwilligendienst oder Wehrdienst“/,
    );
    expect(fieldOf('beamtBeihilfe').help).toMatch(/Richter.*Soldat/);
    expect(fieldOf('bezugPension').question).toMatch(/Richter.*Berufssoldat/);
  });

  it('step and adopted children count only within the age limits (§ 55 Abs. 4 SGB XI)', () => {
    const help = fieldOf('kinder').help ?? '';
    expect(help).toMatch(/Stief- und Adoptivkinder zählen nur/);
    expect(help).toMatch(/unter 18.*unter 23.*unter 25.*Behinderung/);
    expect(help).toMatch(/Stiefkind.*Haushalt/);
    const hint = hintOf('kinderNachweise');
    expect(hint?.message).toMatch(/Stief- und Adoptivkinder.*Altersgrenzen.*Haushalt/);
    expect(hint?.source).toContain('§ 55 Abs. 4 SGB XI');
  });

  it('an earlier training with the same employer does not count (BAG, 7 AZR 375/10)', () => {
    expect(hintOf('sachgrundlosVorbeschaeftigung')?.source).toContain('7 AZR 375/10');
    expect(fieldOf('agErsteintritt').because).toMatch(/Berufsausbildung/);
  });

  it('the family name is asked without title and Vorsatzwort, as in the person part', () => {
    const rule = /[Oo]hne Titel wie „Dr\.“ und ohne Vorsatzwort wie „von“/;
    expect(fieldOf('familienname').help).toMatch(rule);
    expect(fieldOf('agFamilienname').help).toMatch(rule);
  });

  it('the tax class of a person living abroad (§ 38b EStG)', () => {
    expect(hintOf('wohnsitzAuslandLohnsteuer')?.source).toContain('§ 38b');
    expect(fieldOf('steuerklasse').help).toMatch(/im Ausland.*Steuerklasse I[ ,;]/);
  });

  it('names the longer limits of farms wherever three months or 70 working days stand', () => {
    const texts = [
      ...['artLautVereinbarung', 'agBeschaeftigungsart'].map(
        (id) =>
          fieldOf(id).options?.find((o) => ['aushilfe', 'kurzfristig'].includes(o.id))?.label ?? '',
      ),
      ...[
        'vorbeschJahr',
        'agKurzfristigBis',
        'agKurzfristigArbeitstage',
        'agRahmenvereinbarung',
      ].map((id) => fieldOf(id).because ?? ''),
      ...[
        'kurzfristigVorbeschaeftigung',
        'befristungLaengerAlsAushilfe',
        'befristungLaengerAlsPraktikum',
      ].map((id) => hintOf(id)?.message ?? ''),
    ];
    for (const text of texts) expect(text).toMatch(/15 Wochen oder 90 Arbeitstage/);
  });

  it('tells who receives two benefits which one to choose (§ 27 Abs. 5 SGB III)', () => {
    expect(fieldOf('leistungArbeitslos').help).toContain('Erhalten Sie beides');
  });

  it('tells a person without tax data yet what to choose', () => {
    expect(fieldOf('steuerklasse').help).toMatch(/noch keine.*I.*IV/);
    expect(fieldOf('kinderfreibetraege').help).toMatch(/noch nichts eingetragen.* 0 /);
  });

  it('names the schools the Werkstudentenregel covers too', () => {
    expect(fieldOf('schulart').because).toContain('Fachschulen und Berufsfachschulen');
  });

  it('an exemption from the KV follows a raised limit, not a high pay (§ 8 Abs. 1 Nr. 1 SGB V)', () => {
    const help = fieldOf('kvBefreiung').help ?? '';
    expect(help).not.toContain('weil Ihr Verdienst die Grenze überschritten hatte');
    expect(help).toMatch(/Verdienstgrenze erhöht wurde.*Bescheid.*nur Ihr Verdienst.*„Nein“/);
  });

  it('tells the employer what to enter for an intern who does not study', () => {
    expect(fieldOf('agVorlesungszeitStunden').help).toMatch(
      /Studiert die Person nicht.*vereinbarten Wochenstunden/,
    );
  });

  it('a fixed term without a Sachgrund may last longer than two years (§ 14 Abs. 2a, 3 TzBfG)', () => {
    const field = fieldOf('agBefristungsgrund');
    expect(field.options?.find((o) => o.id === 'ohneSachgrund')?.label).toContain('in der Regel');
    expect(field.help).toMatch(/Gründung.*vier Jahre.*52.*fünf Jahre.*Tarifvertrag/);
  });

  it('only a prescribed internship during the studies is free; not only high pay is voluntary', () => {
    expect(fieldOf('praktikumArt').because).toMatch(
      /während des Studiums.*Vor- oder Nachpraktikum/,
    );
    expect(fieldOf('agFirmenzahler').because).toMatch(/hauptberuflich Selbständige/);
  });

  it('asks for the semester and the leave at the start of the job, not on the day of filling in', () => {
    expect(fieldOf('urlaubssemester').question).toMatch(/in dem diese Beschäftigung beginnt/);
    expect(fieldOf('elternzeitAnderswo').question).toMatch(/wenn diese Beschäftigung beginnt/);
    expect(fieldOf('ruhendeBeschaeftigung').question).toMatch(/wenn diese Beschäftigung beginnt/);
  });

  it('a pensioner in a short-term job: neither waiver nor Aktivrente matter there', () => {
    expect(fieldOf('rvVerzicht').help).toMatch(/kurzfristige[nr] Aushilfe/);
    expect(fieldOf('aktivrenteMonat').help).toMatch(
      /nicht im Minijob, nicht in einer kurzfristigen/,
    );
  });

  it('no change of an existing job starts a Statusfeststellung (§ 7a Abs. 1 S. 2 SGB IV)', () => {
    expect(fieldOf('agBeziehung').help).toMatch(/Neueinstellung/);
  });

  it('the subsidy to a private health insurance is promised to nobody without a claim', () => {
    expect(fieldOf('pkvBescheinigung').help).toMatch(/Beihilfe.*„Ich möchte keinen Zuschuss\.“/);
  });

  it('a job next to a voluntary service is not berufsmäßig (GfR 2026 B 2.3.3.1)', () => {
    expect(fieldOf('dienstBis').because).toMatch(/neben .* nicht berufsmäßig/i);
  });
});

describe('the privacy notice', () => {
  const notice = (of = form) =>
    of.definition.infoBlocks.find((block) => block.id === 'datenschutz')?.text ?? '';

  it('names the tax data about children, the church and a pension in the privacy notice', () => {
    expect(notice(before)).toContain(
      'Kindern verarbeitet er nur für den Beitrag zur Pflegeversicherung.',
    );
    expect(notice()).not.toContain(
      'Kindern verarbeitet er nur für den Beitrag zur Pflegeversicherung.',
    );
    expect(notice()).toMatch(/Kinderfreibeträge/);
    expect(notice()).toMatch(/Kirche oder Religionsgemeinschaft[^.]*Kirchensteuer/);
    expect(notice()).toMatch(/Rente wegen Erwerbsminderung/);
  });

  it('names every body the data are collected for', () => {
    const recipients = /Empfänger sind [^\n]*/.exec(notice())?.[0] ?? '';
    expect(recipients).toContain('Versorgungswerk');
    expect(recipients).toContain('Sozialkasse');
  });
});

it('offers the A1 for work abroad and for persons insured abroad', () => {
  const offered = (data: Record<string, string | boolean>) =>
    availableOptions(form.definition, fieldOf('agUnterlagen'), data, () => undefined).some(
      (option) => option.id === 'a1',
    );
  expect(offered({ agArbeitsortBundesland: 'ausland' })).toBe(true);
  expect(offered({ agAuslandSvBetrieb: true, agSvAusland: true })).toBe(true);
  expect(offered({ agArbeitsortBundesland: 'BY' })).toBe(false);
});

it('reads a two-digit year of a paper that is already there as a past day', () => {
  for (const id of ['agRvBefreiungEingang', 'agRvVerzichtEingang', 'agBefristungSchriftlichAm']) {
    expect(normalizeFieldValue(fieldOf(id), '20.02.26'), id).toMatchObject({
      ok: true,
      value: '2026-02-20',
    });
  }
});
