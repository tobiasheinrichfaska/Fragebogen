// Result type and user-facing issue codes of input normalisation and validation. The logic layer
// returns codes; the UI shows ISSUE_MESSAGES (German product text).

import { MAX_ROWS, type ChoiceOption } from './model';

export type IssueCode =
  | 'text.illFormed'
  | 'value.type'
  | 'type.unsupported'
  | 'date.format'
  | 'date.shortYear'
  | 'date.invalid'
  | 'date.year'
  | 'date.tooEarly'
  | 'date.tooLate'
  | 'text.tooLong'
  | 'money.format'
  | 'money.decimals'
  | 'money.tooLarge'
  | 'number.format'
  | 'number.decimals'
  | 'number.negative'
  | 'number.tooLarge'
  | 'number.belowMin'
  | 'number.aboveMax'
  | 'number.step'
  | 'number.unusual'
  | 'month.format'
  | 'month.invalid'
  | 'month.year'
  | 'plz.format'
  | 'kldb.format'
  | 'halbeSchritte.format'
  | 'steuerfaktor.format'
  | 'telefon.format'
  | 'email.format'
  | 'bic.format'
  | 'glaeubigerId.format'
  | 'glaeubigerId.checksum'
  | 'mandatsreferenz.format'
  | 'steuernummer.format'
  | 'jahr.format'
  | 'ziffern.format'
  | 'kennzeichen.format'
  | 'deuev.zeichen'
  | 'deuev.anfang'
  | 'deuev.ende'
  | 'validity.outside'
  | 'iban.format'
  | 'iban.length'
  | 'iban.checksum'
  | 'iban.unknownCountry'
  | 'list.freeEntry'
  | 'taxId.format'
  | 'taxId.leadingZero'
  | 'taxId.digitPattern'
  | 'taxId.checksum'
  | 'svNumber.format'
  | 'svNumber.checksum'
  | 'betriebsnummer.format'
  | 'betriebsnummer.prefix'
  | 'betriebsnummer.checksum'
  | 'choice.unknown'
  | 'choice.exclusive'
  | 'choice.notInList'
  | 'rows.tooMany'
  | 'rows.rowId'
  | 'rows.unknownColumn'
  | 'calendar.format'
  | 'calendar.duplicate'
  | 'calendar.tooMany'
  | 'payroll.wageLabel'
  | 'payroll.tooManyColumns'
  | 'payroll.entryHours'
  | 'payroll.tooManyEntries'
  | 'signature.nameMismatch';

export const ISSUE_MESSAGES: Readonly<Record<IssueCode, string>> = {
  'text.illFormed': 'Der Text enthält ein ungültiges Zeichen.',
  'value.type': 'Der Wert hat ein unerwartetes Format.',
  'type.unsupported': 'Dieser Feldtyp wird noch nicht unterstützt.',
  'date.format':
    'Bitte das Datum als TT.MM.JJJJ eingeben (am Handy genügen die Ziffern, z. B. 17051990).',
  'date.shortYear': 'Bitte das Jahr vierstellig eingeben, z. B. 02.11.2026.',
  'date.invalid': 'Dieses Datum gibt es nicht.',
  'date.year': 'Bitte das Jahr prüfen: Ein Datum vor 1800 nimmt die App nicht an.',
  'date.tooEarly': 'Das Datum liegt zu weit zurück – frühestens {minDate}.',
  'date.tooLate': 'Das Datum liegt zu spät – spätestens {maxDate}.',
  'text.tooLong': 'Höchstens {maxLength} Zeichen.',
  'money.format': 'Bitte einen Betrag wie 1.234,56 eingeben.',
  'money.decimals': 'Bitte höchstens zwei Nachkommastellen angeben.',
  'money.tooLarge': 'Der Betrag ist zu groß.',
  'number.format': 'Bitte eine Zahl wie 12,5 eingeben.',
  'number.decimals': 'Bitte nicht so viele Nachkommastellen angeben.',
  'number.negative': 'Hier ist keine negative Zahl möglich.',
  'number.tooLarge': 'Die Zahl ist zu groß.',
  'number.belowMin': 'Mindestens {min}.',
  'number.aboveMax': 'Höchstens {max}.',
  'number.step': 'Nur in Schritten von {step} möglich.',
  'number.unusual': 'Ungewöhnlich hoher Wert – bitte prüfen.',
  'month.format':
    'Bitte einen Monat wie 03.2026 eingeben (am Handy genügen die Ziffern, z. B. 032026).',
  'month.invalid': 'Diesen Monat gibt es nicht.',
  'month.year':
    'Bitte das Jahr prüfen: Einen Monat vor 1800 nimmt die App nicht an. Gefragt sind nur Monat und Jahr, z. B. 03.2026.',
  'plz.format': 'Bitte eine deutsche Postleitzahl mit 5 Ziffern eingeben.',
  'kldb.format': 'Die Berufskennziffer nach der Klassifikation der Berufe 2010 hat 5 Ziffern.',
  'halbeSchritte.format': 'Bitte eine Zahl in halben Schritten eingeben, zum Beispiel 4 oder 4,5.',
  'steuerfaktor.format':
    'Der Faktor ist kleiner als 1 und hat höchstens drei Nachkommastellen, zum Beispiel 0,912.',
  'telefon.format':
    'Bitte eine Telefonnummer mit Vorwahl eingeben, zum Beispiel 0721 123456 oder +49 721 123456.',
  'email.format': 'Bitte eine E-Mail-Adresse wie name@beispiel.de eingeben.',
  'bic.format':
    'Der BIC hat 8 oder 11 Stellen: 4 Buchstaben für die Bank, 2 für das Land, 2 Zeichen für den Ort und gegebenenfalls 3 für die Filiale.',
  'glaeubigerId.format':
    'Die Gläubiger-Identifikationsnummer beginnt mit dem Länderkürzel und zwei Prüfziffern; in Deutschland hat sie 18 Stellen, zum Beispiel DE98ZZZ09999999999.',
  'glaeubigerId.checksum': 'Die Gläubiger-Identifikationsnummer stimmt nicht (Prüfziffer).',
  'mandatsreferenz.format':
    "Die Mandatsreferenz hat höchstens 35 Zeichen: Buchstaben ohne Umlaute, Ziffern und + ? / - : ( ) . , ', ohne Leerzeichen.",
  'steuernummer.format':
    'Die Steuernummer hat 10 bis 13 Ziffern, auch mit Schrägstrichen oder Leerzeichen geschrieben.',
  'jahr.format': 'Bitte ein Jahr mit vier Ziffern angeben, zum Beispiel 2025.',
  'ziffern.format': 'Bitte nur Ziffern eingeben.',
  'kennzeichen.format':
    'Das Kennzeichen hat die Form „KA-AB 1234“: bis zu 3 Buchstaben für den Ort, 1 oder 2 Buchstaben und eine Zahl bis 9999, gegebenenfalls E oder H.',
  'deuev.zeichen':
    'Hinweis: Die Meldung zur Sozialversicherung nimmt hier nur bestimmte Zeichen an – Buchstaben, Leerzeichen, Bindestrich und je nach Angabe Punkt, Hochkomma, Ziffern oder Klammern. Bitte prüfen.',
  'deuev.anfang':
    'Hinweis: Für die Meldung zur Sozialversicherung muss die Angabe mit einem Buchstaben beginnen (nicht mit „ß“). Bitte prüfen.',
  'deuev.ende':
    'Hinweis: So darf die Angabe für die Meldung zur Sozialversicherung nicht enden. Bitte prüfen.',
  'validity.outside':
    'Dieses Datum liegt außerhalb der Gültigkeit dieser Formularfassung. Unterschreiben und weitergeben lässt sich der Fragebogen so nicht.',
  'iban.format': 'Eine IBAN beginnt mit dem Länderkürzel und zwei Prüfziffern, zum Beispiel DE.',
  'iban.length': 'Die IBAN hat für dieses Land nicht die richtige Länge.',
  'iban.checksum': 'Die IBAN stimmt nicht (Prüfziffer). Bitte noch einmal vergleichen.',
  'list.freeEntry':
    'Nicht in der Liste. Die freie Eingabe ist möglich, kann aber Rückfragen und Zusatzaufwand verursachen – bitte möglichst einen Eintrag aus der Liste wählen.',
  'iban.unknownCountry':
    'Das Länderkürzel kennt die App nicht; die Länge der IBAN wurde daher nicht geprüft.',
  'taxId.format': 'Die Steuer-Identifikationsnummer hat genau 11 Ziffern.',
  'taxId.leadingZero': 'Eine Steuer-Identifikationsnummer beginnt nie mit 0.',
  'taxId.digitPattern': 'Diese Ziffernfolge ist als Steuer-Identifikationsnummer nicht möglich.',
  'taxId.checksum': 'Die Steuer-Identifikationsnummer stimmt nicht (Prüfziffer).',
  'svNumber.format':
    'Die Versicherungsnummer hat 12 Stellen: 8 Ziffern, einen Buchstaben und 3 Ziffern.',
  'svNumber.checksum': 'Die Versicherungsnummer stimmt nicht (Prüfziffer).',
  'betriebsnummer.format': 'Die Betriebsnummer hat genau 8 Ziffern.',
  'betriebsnummer.prefix':
    'Diese Betriebsnummer gibt es nicht: Die ersten drei Ziffern sind 001 bis 099 oder größer als 110.',
  'betriebsnummer.checksum': 'Die Betriebsnummer stimmt nicht (Prüfziffer).',
  'choice.unknown': 'Bitte eine der angebotenen Möglichkeiten wählen.',
  'choice.exclusive': 'Bitte „{exclusive}“ nur allein wählen.',
  'choice.notInList':
    'Diese Angabe steht nicht in der amtlichen Liste. Bitte einen Eintrag aus den Vorschlägen wählen.',
  'rows.tooMany': 'Die Tabelle hat zu viele Zeilen (höchstens {maxRows}).',
  'rows.rowId': 'Eine Tabellenzeile ist fehlerhaft gekennzeichnet.',
  'rows.unknownColumn': 'Eine Tabellenzeile enthält eine unbekannte Spalte.',
  'calendar.format': 'Ein Kalendertag ist fehlerhaft eingetragen.',
  'calendar.duplicate': 'Ein Kalendertag ist doppelt eingetragen.',
  'calendar.tooMany':
    'Es sind mehr Tage markiert, als ein Monat hat. Bitte die Tage außerhalb dieses Monats entfernen.',
  'payroll.wageLabel': 'Bitte die Lohnart benennen, zum Beispiel „Stundenlohn“.',
  'payroll.tooManyColumns': 'Mehr als 20 Lohnarten fasst die Tabelle nicht.',
  'payroll.entryHours': 'Bitte die Stunden eintragen oder den Eintrag entfernen.',
  'payroll.tooManyEntries': 'Mehr als 200 Kalendereinträge je Person sind nicht möglich.',
  'signature.nameMismatch': 'Der getippte Name weicht vom angegebenen Namen ab. Bitte prüfen.',
};

/** A value accepted (possibly with warnings), or rejected with exactly one issue. */
export type Checked<T> =
  { ok: true; value: T; warnings: readonly IssueCode[] } | { ok: false; issue: IssueCode };

export function accept<T>(value: T, warnings: readonly IssueCode[] = []): Checked<T> {
  return { ok: true, value, warnings };
}

export function reject<T = never>(issue: IssueCode): Checked<T> {
  return { ok: false, issue };
}

/** The bounds a message may name; from the field definition. */
export interface IssueBounds {
  maxLength?: number;
  maxRows?: number;
  min?: number;
  max?: number;
  step?: number;
  minDate?: string;
  maxDate?: string;
  /** The field's options: the one chosen only alone is named. */
  options?: readonly ChoiceOption[];
}

const germanNumber = (value: number | undefined) =>
  value === undefined ? '' : String(value).replace('.', ',');
const germanDay = (value: string | undefined) =>
  value === undefined ? '' : value === 'today' ? 'heute' : value.split('-').reverse().join('.');

/** How many details of one kind a line names. */
const MAX_DETAILS_NAMED = 10;

/** The first details and how many more: a crafted file must not flood the screen (audit 2026-12-24). */
export function firstNamed(details: readonly string[]): string[] {
  const more = details.length - MAX_DETAILS_NAMED;
  return more > 0
    ? [...details.slice(0, MAX_DETAILS_NAMED), `… und ${more} weitere`]
    : [...details];
}

/** A text of at most `max` characters: a crafted file may name something with one of any length. */
export function shortened(text: string, max: number): string {
  if (text.length <= max) return text;
  // Cut by characters, not inside a surrogate pair.
  const start = Array.from(text.slice(0, 2 * max + 1));
  return start.length <= max ? text : `${start.slice(0, max).join('')}…`;
}

/** How much of a label a message repeats; those of the published forms are shorter. */
const MAX_LABEL_LENGTH = 200;
export const shortLabel = (label: string): string => shortened(label, MAX_LABEL_LENGTH);

/** A message with its details in brackets, as people read it: „Text (a, b)“; none, no brackets. */
export function withDetail(text: string, detail: readonly string[]): string {
  return detail.length > 0 ? `${text} (${detail.join(', ')})` : text;
}

/** The German message of an issue, with the field's bounds filled in (e.g. „Höchstens 30 Zeichen.“). */
export function issueMessage(issue: IssueCode, bounds: IssueBounds = {}): string {
  return ISSUE_MESSAGES[issue]
    .replace('{maxLength}', germanNumber(bounds.maxLength))
    .replace('{maxRows}', germanNumber(bounds.maxRows ?? MAX_ROWS))
    .replace('{min}', germanNumber(bounds.min))
    .replace('{max}', germanNumber(bounds.max))
    .replace('{step}', germanNumber(bounds.step))
    .replace('{minDate}', germanDay(bounds.minDate))
    .replace('{maxDate}', germanDay(bounds.maxDate))
    .replace(
      '{exclusive}',
      bounds.options?.find((option) => option.exclusive === true)?.label ?? 'diese Antwort',
    );
}
