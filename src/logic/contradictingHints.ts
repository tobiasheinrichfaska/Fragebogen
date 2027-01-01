// Which check hints say that two answers do not fit each other. The Kanzlei's „ohne Widersprüche“ looked
// at the form's consistency rules only and stood right below such a hint (audit 2026-12-26). The hints of
// the forms carry no mark for it, and the published forms are frozen: so they are named here by id. A
// test asks for a decision about every hint of a form whose wording speaks of such answers.
import type { HintResult } from './hints';

/** Ids of the forms' own hints (`checkHints`), over all versions. */
export const CONTRADICTING_HINTS: ReadonlySet<string> = new Set([
  // Personalfragebogen: the two parts say different things
  'artWeichtAb',
  'befreiungsantragOhneWunsch',
  'verzichtOhneWunsch',
  'firmenzahlerOhnePflicht',
  'schuelerNebenVollzeit',
  'steuerdatenNichtGefragt',
  'jaegNichtAngegeben',
  'jaegNurAngegeben',
  // … the chosen kind of employment, pay or tax does not go with the other answers
  'entgeltOhneVorruhestand',
  'ausbildungsverguetungOhneAusbildung',
  'praktikumNachweisOhnePflicht',
  'altersteilzeitMinijob',
  'minijobAusbildung',
  'minijobUeberGrenze',
  'svpflichtigUnterGrenze',
  'werkstudentFraglich',
  'minijobAnspruchUeberGrenze',
  'minijobAnspruchUeberGrenzeStudentenjob',
  'entgeltAnspruchUeberUebergangsbereich',
  'entgeltAnspruchUeberUebergangsbereichStudentenjob',
  'minijobAbruf',
  'mindestlohnUnterschritten',
  'kinderNichtGefragtMinijob',
  'kinderNichtGefragtAushilfe',
  'krankenkasseNichtGefragtMinijob',
  'krankenkasseNichtGefragtAushilfe',
  'saisonarbeitNichtGefragt',
  'pauschalsteuerArt',
  'pauschalsteuerUeberGrenze',
  'pauschalsteuerZusammengerechnet',
  'pauschalsteuer20MitRentenbeitrag',
  'pauschalsteuer20MitRentenbeitragBefristet',
  'pauschalsteuer2OhneRentenbeitrag',
  'pauschalsteuerArbeitstage',
  'pauschalsteuerStundenlohn',
  'pauschalsteuerLandwirtschaft',
  // … days and amounts that cannot both be right
  'regelaltersgrenzeNichtAngegeben',
  'regelaltersgrenzeFalschAngegeben',
  'altersrenteVorDem60',
  'renteVorGeburt',
  'renteVorBeginnBeendet',
  'renteNachBeginn',
  'pensionNachBeginn',
  'elternzeitVorBeginnBeendet',
  'studiumVorBeginnBeendet',
  'dienstVorBeginnBeendet',
  'schulendeNachBeginn',
  'arbeitsuchendNachBeginn',
  'altersteilzeitSpaeter',
  'altersteilzeitBeendet',
  'einmalzahlungAusserhalb',
  'einmalzahlungAusserhalbBerufsmaessig',
  'befristungLaengerAlsAushilfe',
  'befristungLaengerAlsPraktikum',
  'befristungKuerzerAlsAusbildung',
  'befristungLaengerAlsAusbildung',
  'arbeitstageAushilfeZuViele',
  'arbeitstageVorbeschaeftigungZuViele',
  'stundenJeArbeitstagUeber24',
  'vollzeitWenigStunden',
  'teilzeitVieleStunden',
  'vwlAnteilUeberSparrate',
  'bavZuschussUeberBeitrag',
  // … one answer lacks what another one says
  'dienstNebenMinijob',
  'schonBefreitOhneMinijob',
  'ruhestandOhneRente',
  'kinderFreibetragOhneKinder',
  'steuerklasse6OhneAnderenArbeitgeber',
  'gdbUnter50',
  'gdbGleichgestelltAb50',
  'gdbGleichgestelltUnter30',
  'auszahlungWeichtAb',
  'grunddatenFehlen',
  // also in the Sofortmeldung and the SEPA-Mandat
  'versicherungsnummerWeichtAb',
  'versicherungsnummerGeburtsdatum',
  'bicPasstNichtZurIban',
  'plzAuslandFormat',
  // Dienstwagen
  'fahrtenTrotzVerbot',
  'fahrtenOhneErsteTaetigkeitsstaette',
  // Austritt
  'schreibenNachZugang',
  'zugangNachEnde',
  'fristlosMitSpaeteremEnde',
  'aufhebungNachEnde',
  'freistellungNachEnde',
  'abmahnungNachKuendigung',
  'sonderregelOhneAngabe',
  'abfindung1aOhneAngebot',
  'endeNachBefristung',
  'endeNachBefristungVerlaengert',
  // Eigenbeleg
  'ausstellungVorVorgang',
]);

/**
 * The hints the app finds by itself (`checkHints` in hints.ts): the parts differ in an answer one role
 * decides or proposes for the other, a paper is ticked that does not go with the answers, a text was
 * changed after a signature.
 */
const OWN_KINDS = ['fromRole', 'notOffered:', 'paperMore', 'prefilledLater'];

/** A proposal the other role was free to change, and changed knowingly: news, no contradiction. */
const PROPOSAL_CHANGED = /“ geändert: .* hatte „/s;

export function namesContradiction({ id, message }: Pick<HintResult, 'id' | 'message'>): boolean {
  if (CONTRADICTING_HINTS.has(id)) return true;
  if (!OWN_KINDS.some((kind) => id.startsWith(kind))) return false;
  return !(id.startsWith('fromRole:') && PROPOSAL_CHANGED.test(message));
}
