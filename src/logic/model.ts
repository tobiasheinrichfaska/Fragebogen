// Data model. Behaviour lives next to it in src/logic (normalize, formRegistry, seal, verify,
// merge, …). Keep docs/data-model.html in sync whenever these types change.
// Enumerations are const arrays so that the decoder and the types share one source.

/** Calendar date `YYYY-MM-DD`. Never parsed through `Date` (UTC off-by-one). */
export type IsoDate = string;
/**
 * The key of the bookmark link that names the form it opens (Tobias 2026-11-03: the link leads into
 * a new, partly prefilled questionnaire); reserved, never a master-data key.
 */
export const MASTER_DATA_FORM_KEY = 'formular';
/** The last key of a link that preselects single questions: how many values it holds. Reserved, too. */
export const MASTER_DATA_END_KEY = 'ende';
/** A fixed day or `today`: the device's calendar day when a value is entered or sealed. */
export type DateBound = IsoDate | 'today';
/** Lower-case hex SHA-256 digest. */
export type Sha256Hex = string;
export type RoleId = string;
export type FieldId = string;

// ---------------------------------------------------------------------------
// Form definition (bundled, frozen once published, keyed by definitionHash)
// ---------------------------------------------------------------------------

export const SIGNATURE_REQUIREMENTS = ['required', 'optional', 'none'] as const;
export type SignatureRequirement = (typeof SIGNATURE_REQUIREMENTS)[number];

/** Whether the form's legal form requirement allows the in-app simple e-signature. */
export const SIGNATURE_POLICIES = ['electronic', 'paperRecommended', 'paperRequired'] as const;
export type SignaturePolicy = (typeof SIGNATURE_POLICIES)[number];

/** A role becomes mandatory only when its condition holds (e.g. legal guardian of a minor). */
/**
 * When a conditional role is required — always decided on the latest sealed part of another role:
 * - `minorOnSigning`: that person is under 18 on the local date of their signature (guardian);
 * - `answer`: that role's answers meet the condition (e.g. the spouse when the Kanzlei states a
 *   joint assessment). All fields of the condition belong to one other role.
 */
export type RoleCondition =
  { kind: 'minorOnSigning'; birthDateField: FieldId } | { kind: 'answer'; when: Condition };

export interface RoleDefinition {
  id: RoleId;
  label: string;
  /** PDF heading of this station, e.g. "Fassung Arbeitnehmer". */
  stationHeading: string;
  confirmationText: string;
  /** Conditional roles (`requiredIf`) must have `required`. */
  signature: SignatureRequirement;
  requiredIf?: RoleCondition;
  /** Why the role is needed only under `requiredIf` (the flow plan shows it). */
  because?: string;
  /**
   * Required text field of this role holding the signer's name. Without it, a conditional role
   * (legal guardian) can only sign with a typed name — the name is mandatory either way.
   */
  signerNameField?: FieldId;
  /**
   * The role only prefills answers for the others (Tobias 2026-11-05: the Kanzlei in the
   * SEPA-Mandat): its part is never missing, the overview says "vorbelegt" instead of "offen", and a
   * questionnaire passed on with only such parts opens straight in the one role left to fill. No
   * signature, no `requiredIf`.
   */
  prefills?: boolean;
}

export const FIELD_TYPES = [
  'text',
  'date',
  'choice',
  'multiChoice',
  'boolean',
  'iban',
  'taxId',
  'svNumber',
  'betriebsnummer',
  'money',
  'repeatGroup',
  'file',
  'number',
  'month',
  'calendar',
  'payrollTable',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export interface QuickAnswer {
  label: string;
  value: string | null;
}

export const TEXT_FORMATS = [
  'postleitzahlDe',
  'kldb2010',
  'halbeSchritte',
  'steuerfaktor',
  'telefon',
  'email',
  'bic',
  'steuernummer',
  'jahr',
  'ziffern',
  'kfzKennzeichen',
  'glaeubigerId',
  'mandatsreferenz',
] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];

/** Character rules of the DEÜV data fields (deuevZeichen.ts), checked as hints. */
export const DEUEV_RULES = [
  'familienname',
  'vorname',
  'titel',
  'geburtsort',
  'wohnort',
  'strasse',
  'hausnummer',
  'plzAusland',
] as const;
export type DeuevRule = (typeof DEUEV_RULES)[number];

export interface ChoiceOption {
  id: string;
  label: string;
  /** In a multiple choice: cannot be chosen together with another option („keiner davon“). */
  exclusive?: boolean;
  /**
   * Offered only while this holds (Tobias 2026-11-13: „nur anzeigen, was sinnvoll ist“ — the list
   * of documents). Leaves may name fields of another role: they are read from its sealed part, and
   * while that part is missing the option stays offered (optionConditions.ts).
   */
  showIf?: Condition;
}

/**
 * Condition over answers; the leaf operators and the field types they fit: `CONDITION_OPERATORS`
 * in conditions.ts. A hidden field counts as unanswered. Which fields a leaf may name depends on
 * where the condition stands (checked in formDefinition.ts):
 * - `showIf` / `requiredIf` of a field, `showIf` of a notice, `MasterDataCase.when`: the same role;
 * - `requiredIf` of a role: one other role;
 * - `showIf` of an option, check hints, exclusions, derivation rules: any role;
 * - `showIf` of a table column: earlier columns of the same row; `carryRowsIf`: the table's columns.
 */
export type Condition =
  | { field: FieldId; equals: string | boolean }
  | { field: FieldId; in: string[] }
  | { field: FieldId; contains: string }
  | { field: FieldId; answered: boolean }
  | { field: FieldId; startsWith: string }
  | { field: FieldId; onOrBefore: IsoDate }
  | { field: FieldId; greaterThan: string }
  /** The chosen entry belongs to a set of a reference list (`REFERENCE_SETS`), e.g. states without postcodes. */
  | { field: FieldId; inSet: string }
  | { not: Condition }
  | { all: Condition[] }
  | { any: Condition[] };

export interface FieldDefinition {
  id: FieldId;
  /** Owner of the field — ownership is per field, sections are shared between roles. */
  role: RoleId;
  type: FieldType;
  label: string;
  /** Wording in the interview, e.g. "Wie lautet Ihr Familienname?"; the label otherwise. */
  question?: string;
  /** Short help shown with the question, e.g. where to find a number. */
  help?: string;
  /**
   * Help page ("Wo finde ich …?"): path below the configured address (`explainerBase`, e.g.
   * `versicherungsnummer`). Frozen with the form; the host stays configuration.
   */
  explainer?: string;
  /** Always required while available. Mutually exclusive with `requiredIf`. */
  required: boolean;
  /** Required only while this condition holds (and the field is available). */
  requiredIf?: Condition;
  /**
   * Why the field is collected; listed in the field catalogue for the review. The person never sees
   * it: the Art. 13 GDPR notice is an info block written by hand and must cover it.
   */
  purpose: string;
  /** Answer is voluntary (e.g. severe disability during the first six months). */
  voluntary?: boolean;
  /** `text` only: keep line breaks (e.g. remarks); otherwise all whitespace collapses. */
  multiline?: boolean;
  options?: ChoiceOption[];
  /**
   * `choice` only, instead of `options`: a reference list compiled into the app (`REFERENCE_LISTS`
   * in options.ts, e.g. the DEÜV tables). Asked as a search field; typed labels map to the entry.
   */
  optionsFrom?: string;
  /**
   * `text` only: entries offered while typing (search list) — from a reference list (a chosen entry
   * is stored by its exact name; other text is allowed with a warning, e.g. a health insurer missing
   * from the list causes extra work), or from an earlier answer of the same role: the rows of a
   * table (by `rowTitle`, e.g. the employees) or the lines of a multi-line text (e.g. the Lohnarten
   * from the bookmark link). Suggestions from answers are only offered, never enforced.
   */
  suggestionsFrom?: string;
  /**
   * Columns only: last month's value of another column of the same row, filled when the answers are
   * taken over from the previous file and never typed (e.g. the pay of last month next to this
   * month's pay); the display marks the row "geändert" when they differ.
   */
  carryFrom?: FieldId;
  /** The field is available for input only while this condition holds; otherwise it is hidden. */
  showIf?: Condition;
  /**
   * Why `showIf`, `requiredIf` or `fromRole` apply — the flow plan explains every dependency with
   * it. Only on fields that have one of them.
   */
  because?: string;
  /**
   * The answer is decided by another role (e.g. the kind of wage tax by the employer): while that
   * role's sealed part holds a value, it is copied into this field and the field is fixed (not
   * asked); without it, the field is asked like any other. Same type; a choice must offer every
   * option of the other field. `changeable`: only proposed — copied into the never answered field
   * when the role is entered, asked with it and free to change (e.g. the account data the Kanzlei
   * prefills); a changed value is a check hint for the other role, not a contradiction.
   * `map` (choice fields, 2026-11-26): translates the other role's answer into an own option where
   * the two ask the same at a different grain (the employer's kind of internship → „vorgeschrieben?“);
   * it names every option of the other field, and then the options need not match.
   * `onlyTaken` (2026-12-20): never asked. The field exists only while it holds a taken-over value,
   * so conditions of this role can read another role's decision; not with `changeable`.
   */
  fromRole?: {
    role: RoleId;
    field: FieldId;
    changeable?: boolean;
    map?: Readonly<Record<string, string>>;
    onlyTaken?: boolean;
  };
  /**
   * Columns of a repeat group (table): same role as the table. The only condition a column may have
   * is a `showIf` on earlier columns of the same row; while it does not hold, the cell is null.
   */
  columns?: FieldDefinition[];
  /** Tables only: what one row is called on screen, e.g. "Kind" → "Kind 1", "Kind 2". */
  rowLabel?: string;
  /**
   * Tables only: columns whose answers name the row on screen, e.g. the name → "Mitarbeiter/in 1:
   * Muster, Anna".
   */
  rowTitle?: FieldId[];
  /**
   * Tables only: further pages of the same table, each its own interview step for the rows entered
   * on the first page (Tobias 2026-11-01: Urlaub and Krankheit as a block per person). A page
   * cannot add or remove rows; the columns it names are asked only there.
   */
  pages?: TablePage[];
  /**
   * The answer is about one single person or case (e.g. the first working day): it never goes into a
   * template made of this questionnaire (masterData.ts, `templateOf`; Tobias 2026-12-26).
   */
  personal?: true;
  /**
   * Notice of the form (its id) that this question offers as a sheet to print and sign, e.g. the duty to
   * carry identity papers, which the employer has to point out in writing (Tobias 2026-12-26).
   */
  handout?: string;
  /**
   * How the answer is taken over from another questionnaire (prefill.ts). Default: as it is, when
   * the other form has the same field id and type. `false`: not at all (e.g. the hours of last
   * month's payroll report). `nextMonth` (`month` fields only): one month later. A `date` field
   * proposed as `today` (`suggestedText`) is never taken over.
   */
  carryOver?: false | 'nextMonth';
  /**
   * Tables only: when taken over from another questionnaire, only rows meeting this condition
   * (leaves name columns of this table), e.g. absences that continue past the month's end.
   */
  carryRowsIf?: Condition;
  /**
   * Buttons that answer and move on at once, e.g. "Deutschland", "Kenne ich nicht". `value` is the
   * typed answer (normalised like any input); null leaves an optional field empty.
   */
  quickAnswers?: QuickAnswer[];
  /**
   * An answer the input box proposes while the field was never answered (Tobias 2026-11-05):
   * `text` fields from earlier answers of the same role, e.g. `{mandantennummer}0000001` for the
   * Mandatsreferenz — proposed only when every `{fieldId}` holds a visible answer; several
   * templates are tried in turn (e.g. the deviating holder's name, else the payer's); `date` fields
   * only `today`, asked anew in a new version or after the signature was taken back. Stored like
   * typed text once the person moves on, and can be changed or left empty.
   */
  suggestedText?: string | string[];
  /** `text` only: a named format the answer must have, e.g. a German postcode. */
  textFormat?: TextFormat;
  /**
   * `text` only: at most this many characters; e.g. 30 for a name in the DEÜV report. The input keeps
   * a longer text and says by how much (`excessLength`; never an HTML maxlength, which cuts it off
   * without a word), and normalisation refuses it (`text.tooLong`), also from a file.
   */
  maxLength?: number;
  /**
   * `repeatGroup` and `payrollTable` only: at most this many rows (1–100; without it 30). E.g. 100 for the employees
   * of the monthly report (Tobias 2026-11-15: „30 reichen vorerst, erweitere aber vorsichtshalber
   * auf 100“). Frozen forms keep 30, because they do not name it.
   */
  maxRows?: number;
  /** `text` only: the character rules of a DEÜV data field, checked as hints, never refused. */
  deuevRule?: DeuevRule;
  /** `number` only: the smallest value. */
  min?: number;
  /** `number` only: the largest value. */
  max?: number;
  /** `number` only: the step from `min` (or 0), e.g. 10 for the Grad der Behinderung. */
  step?: number;
  /** `number` only: above this a hint asks to check the value (e.g. more than 10 hours a day). */
  warnAbove?: number;
  /** `date` only: the earliest day, or `today`. */
  minDate?: DateBound;
  /** `date` only: the latest day, or `today` (e.g. a birth date never lies in the future). */
  maxDate?: DateBound;
  /**
   * `date` only: not before the answer of this earlier date field of the same role, e.g. "Befristet
   * bis" and the start of employment (dateOrder.ts, 2026-11-13).
   */
  notBefore?: FieldId;
  /** `date` only: not after the answer of this earlier date field of the same role. */
  notAfter?: FieldId;
  /** `number` only: unit shown after the value, e.g. "Std.", "km", "kWh". */
  unit?: string;
  /** `number` only: decimal places, 0 (default), 1 or 2; stored with exactly that many. */
  decimals?: number;
  /** `number` only: negative values allowed (e.g. a working-time account). */
  signed?: boolean;
  /**
   * `calendar` and `payrollTable` only (required): the top-level `month` field of the same role
   * whose month the calendar shows, e.g. the reporting month. The calendar's `options` are its marks
   * (e.g. Urlaub, krank) in the order a tap cycles through them.
   */
  monthFrom?: FieldId;
  /**
   * `payrollTable` only: the earlier payroll table of the same role this one adds late values to. It
   * holds those of the month before `monthFrom` and starts with that table's people and columns
   * (Tobias 2026-12-26).
   */
  supplements?: FieldId;
  /** Derived value: name of a pure function in the logic layer, never code in data. */
  computed?: { fn: string; args: FieldId[] };
  /**
   * Preselected answer of a yes/no field (boolean) or a choice field (option id), set when the
   * role's first version is opened; it can be changed like any other answer. Not on conditional
   * fields.
   */
  initial?: boolean | string;
  /**
   * Key of a master datum (e.g. `betriebsnummer`) that a station keeps in its bookmark link
   * (masterDataLink.ts) and reuses in every form with the same key. Only for the station's own data, never the person's.
   * A conditional field is filled as soon as its question becomes available.
   */
  masterData?: string;
  /**
   * Master-data keys by case instead of one `masterData` key, e.g. the wage-tax policy for Minijobs
   * and for short-term helpers on the same question: the first case whose condition holds over the
   * role's answers names the key.
   */
  masterDataCases?: MasterDataCase[];
}

/** One case of `FieldDefinition.masterDataCases`. */
export interface MasterDataCase {
  key: string;
  /** Heading of the entry on the link screen, e.g. "Lohnsteuer bei Minijobs". */
  label: string;
  /** Over earlier fields of the same role. */
  when: Condition;
  /** `choice` only: the answers that fit this case (all options when left out). */
  options?: string[];
}

/** A further page of a table (`FieldDefinition.pages`). */
export interface TablePage {
  /** Short id, unique within the table; part of the step key. */
  id: string;
  /** Heading of the step, e.g. "Urlaub und Krankheit". */
  question: string;
  help?: string;
  columns: FieldId[];
}

export interface SectionDefinition {
  id: string;
  title: string;
  fields: FieldDefinition[];
}

/**
 * How a notice is acknowledged:
 * - `read`: shown in the app and confirmed there.
 * - `paperHandout`: the notice is handed out on paper; the form only confirms the handout.
 */
export const ACKNOWLEDGEMENT_KINDS = ['read', 'paperHandout'] as const;
export type AcknowledgementKind = (typeof ACKNOWLEDGEMENT_KINDS)[number];

export interface InfoBlock {
  id: string;
  /** Role that must acknowledge the notice. */
  role: RoleId;
  title: string;
  text: string;
  /** The text of the sheet to print and sign, where another role hands one out (`handout`). */
  sheet?: string;
  /** "Stand" of the text. */
  asOf: IsoDate;
  acknowledgement: AcknowledgementKind;
  /** Path of a help page, as for fields. */
  explainer?: string;
  /**
   * Shown and confirmed only while this condition over the role's own fields holds (Tobias
   * 2026-11-12: one page per return the Kanzlei names); without it, always.
   */
  showIf?: Condition;
  /** Why the notice is conditional — required with `showIf`, only with it. */
  because?: string;
}

export interface ConsistencyRule {
  kind: 'equal';
  fields: [FieldId, FieldId];
  message: string;
}

/**
 * A check hint (Prüfhinweis) for the recipient: answers — of any roles — that call for a closer
 * look, e.g. "registered unemployed" plus "short-term job". Informational only: never blocks and is
 * never sealed, so it may combine roles. It holds when `when` holds and the named `test` (a pure
 * function in hints.ts, e.g. Regelaltersgrenze from the birth date) is met; it is evaluated only
 * once every role it names has a part.
 */
export interface CheckHint {
  id: string;
  when?: Condition;
  test?: { fn: string; args: FieldId[] };
  message: string;
  /** Legal source shown with the hint, e.g. "§ 8 Abs. 1 Nr. 2 SGB IV". */
  source?: string;
  /**
   * Also shown to the one filling in (Tobias 2026-11-04: an SV number that does not fit the birth
   * name went unnoticed): right after an answer the hint reads, and at the top of the summary — a
   * warning that never blocks. Only for hints that read the answers of one role and that a person
   * can act on, not for the Kanzlei's own notes.
   */
  showWhileFilling?: boolean;
}

/** One rule of a derivation: the first rule whose condition and test hold gives the value. */
export interface DerivationRule {
  /**
   * Proposed value, e.g. "109" — or `valueFrom` instead. A rule with neither (then with `check` and
   * a condition or test) gives no value: the table goes on, and the value of the rule found later is
   * shown with this reason, to be checked.
   */
  value?: string;
  /** Instead of `value`: the answer of a top-level text field (e.g. the KldB code); unanswered = no match. */
  valueFrom?: FieldId;
  /** Why, in German — shown with the proposal. */
  reason: string;
  when?: Condition;
  test?: { fn: string; args: FieldId[] };
  /** The proposal needs a closer look (e.g. several jobs to add up). */
  check?: boolean;
}

/**
 * A value the form proposes from the answers of all roles (Tobias 2026-10-30: Personengruppe,
 * Beitragsgruppen). A proposal for the recipient only — never sealed, never decided by the app.
 */
export interface Derivation {
  id: string;
  label: string;
  source?: string;
  /** Rule table, first match wins — or `parts` instead. */
  rules?: DerivationRule[];
  /**
   * Instead of `rules`: other derivations joined in this order (e.g. the Beitragsgruppen KV RV AV PV,
   * the Tätigkeitsschlüssel). Parts are shown only inside the joined proposal.
   */
  parts?: string[];
}

/** One entry of `CommonCases`: holds when its condition and named test hold, as in a derivation rule. */
export interface CommonCase {
  id: string;
  /** Name of the case in German (catalogue). */
  label: string;
  when?: Condition;
  test?: { fn: string; args: FieldId[] };
}

/**
 * The cases the recipient meets every day (Tobias 2026-12-25): a questionnaire is common while one of
 * `cases` holds and none of `except`. Every other one with proposals is marked „Seltene
 * Fallkonstellation – prüfen“, so a combination nobody thought of is marked too (`isRareCase`).
 */
export interface CommonCases {
  cases: CommonCase[];
  /** Circumstances that make any case rare, so not every case has to rule them out. */
  except?: CommonCase[];
}

/** Fields that identify the same person across roles when no shared questionnaire id exists. */
export interface MatchKey {
  label: string;
  fields: Record<RoleId, FieldId>;
}

/** Period a form version applies to, judged by one reference date of the questionnaire. */
export interface FormValidity {
  /** Required, always available date or month field, e.g. the first working day. */
  field: FieldId;
  from: IsoDate;
  /** Open-ended without. */
  until?: IsoDate;
}

export interface FormDefinition {
  id: string;
  version: string;
  title: string;
  signaturePolicy: SignaturePolicy;
  roles: RoleDefinition[];
  recipient: { label: string };
  sections: SectionDefinition[];
  infoBlocks: InfoBlock[];
  consistencyRules: ConsistencyRule[];
  matchKeys: MatchKey[];
  legalNotes: string[];
  /**
   * Pairs of roles whose parts must reference each other: whoever seals later confirms the
   * current version of the other part (`receivedParts`). Without that link the questionnaire is
   * not complete; passing it on to the next station stays possible.
   */
  partLinks?: [RoleId, RoleId][];
  checkHints?: CheckHint[];
  /**
   * Why the signature in the app suffices for this form, with sources — shown on the signature
   * screen ("Warum genügt das?").
   */
  signatureBasis?: string;
  /**
   * The period this version applies to (Tobias 2026-10-30): an entry in October 2026 needs a version
   * valid on that day. Mandatory in drafts (test); the frozen 0.1.0 test version has none.
   */
  validity?: FormValidity;
  /**
   * When this version was last revised, local wall time `YYYY-MM-DDTHH:MM` (Tobias 2026-11-04:
   * "zuletzt überarbeitet am … um …" as a footer). Set by `npm run catalogue` whenever a draft
   * differs from the last commit; part of the definition hash, so it travels with the data. Mandatory
   * in drafts (test); versions frozen before 2026-11-04 have none.
   */
  revised?: string;
  /** What this questionnaire does not cover — shown to every station, in the PDF and the docs. */
  limits?: string[];
  /**
   * Special cases the form is not made for (Tobias 2026-10-30): pre-questions such as "home
   * work?" lead here. While one holds (answers of any role, a draft included), signing and passing
   * on are refused — the form does not know which answers such a case needs.
   */
  exclusions?: CheckHint[];
  /** Proposals for the recipient (Personengruppe, Beitragsgruppen), see derivations.ts. */
  derivations?: Derivation[];
  /** Without it no questionnaire of this form is marked as rare. */
  commonCases?: CommonCases;
  /** Questions asked together on one page of the interview (Tobias 2026-12-26). */
  jointPages?: JointPage[];
  /**
   * The role recommended to begin („So läuft es ab“); without it the one that prepares the
   * questionnaire. In the Sofortmeldung the person: a finished employer part would hand them the
   * Betriebsnummer (Tobias 2026-12-26).
   */
  startsWith?: RoleId;
}

/**
 * Several short questions of one role on one page with one „Weiter“, e.g. the employer's questions about
 * the business. Only preselected yes/no and choice questions that are always asked and follow each other
 * in the form, so the page is complete as it opens and no answer changes what stands on it.
 */
export interface JointPage {
  id: string;
  title: string;
  help?: string;
  fields: FieldId[];
}

// ---------------------------------------------------------------------------
// Questionnaire instance (travels inside the PDF's data pages)
// ---------------------------------------------------------------------------

/** Only strings, booleans, null and nested arrays/objects — never JSON numbers. */
export type FieldValue = string | boolean | null | FieldValue[] | { [key: string]: FieldValue };

/** `sealed` = completed without signature (still hashed and chained). */
export const PART_STATUSES = ['draft', 'sealed', 'signed'] as const;
export type PartStatus = (typeof PART_STATUSES)[number];

export const INPUT_TYPES = ['pen', 'touch', 'mouse', 'keyboard'] as const;
export type InputType = (typeof INPUT_TYPES)[number];

/** Source of browser and OS in the system note: UA Client Hints or the User-Agent string. */
export const UA_SOURCES = ['ua-ch', 'ua-string'] as const;
export const RECEIVED_SOURCES = ['file', 'same-device'] as const;

export interface SystemNote {
  /** ISO 8601 with UTC offset, from the signer's device. */
  signedAtLocal: string;
  /** IANA time zone, e.g. Europe/Berlin. */
  timeZone: string;
  signedAtUtc: string;
  os: string;
  browser: string;
  browserVersion: string;
  uaSource: (typeof UA_SOURCES)[number];
  language: string;
  inputTypes: InputType[];
  appVersion: string;
}

export interface ReceivedPart {
  role: RoleId;
  contentHash: Sha256Hex;
  receivedAtLocal: string;
  receivedAtUtc: string;
  source: (typeof RECEIVED_SOURCES)[number];
  fileSha256?: Sha256Hex;
}

export interface Acknowledgement {
  infoBlockId: string;
  kind: AcknowledgementKind;
  /** Hash of the exact notice text that was shown or handed out. */
  textHash: Sha256Hex;
}

/** Drawn: hash of the encoded strokes (`Part.signatureStrokes`). Typed: the name as typed. */
export type SealSignature =
  { method: 'drawn'; strokesHash: Sha256Hex } | { method: 'typed'; typedName: string };

export interface FormReference {
  id: string;
  version: string;
  definitionHash: Sha256Hex;
}

export interface SealPayload {
  schema: 'fragebogen.siegel/1';
  canon: 1;
  questionnaireId: string;
  form: FormReference;
  role: RoleId;
  /** 1 for the first seal of a role, +1 per re-seal. */
  version: number;
  /** contentHash of the previous version of the same role. */
  supersedes?: Sha256Hex;
  /**
   * Per visible field of the role: SHA-256(JCS({f, n: nonce, v})) truncated to 64 bit. Names the
   * changed fields and is all that binds a value: the 256-bit contentHash covers these digests, not
   * the values. Enough against a change by someone else; a signer working outside the app could
   * prepare two values with the same digest. The nonce makes low-entropy values (tax id, birth date)
   * unguessable from the digest.
   */
  fieldHashes: Record<FieldId, string>;
  confirmationText: string;
  acknowledgements: Acknowledgement[];
  signature?: SealSignature;
  systemNote: SystemNote;
  receivedParts: ReceivedPart[];
  /** 128-bit random, lower-case hex. */
  nonce: string;
}

export interface Seal {
  payload: SealPayload;
  /** SHA-256 over JCS(payload); kept outside the payload, so there is no circularity. */
  contentHash: Sha256Hex;
}

export interface Part {
  role: RoleId;
  status: PartStatus;
  data: Record<FieldId, FieldValue>;
  /** Drawn signature, encoded by strokes.ts (shape only, no timing or pressure). */
  signatureStrokes?: string;
  seal?: Seal;
  /**
   * Drafts only: questions put back with "Vorerst überspringen", in form order. Never sealed; a
   * required one still has to be answered before signing.
   */
  deferred?: FieldId[];
  /**
   * Drafts only: the role's notices confirmed so far (info block ids, sorted), so an interim state
   * keeps them (Tobias 2026-11-01). Never sealed — the seal records the notices by their hashes.
   */
  acknowledged?: string[];
  /**
   * Drafts only: fields whose value the app put in and nobody has changed since, with where it
   * came from (Tobias 2026-11-14: "klar unterscheiden zwischen gemachten Angaben und
   * Vorbelegungen"). Such a value is a preselection, not an answer: the app may replace it (a
   * newer link value, another role's newer proposal, an answer taken over from another file), but
   * never an answer — given, changed or cleared by a person. Kept in the interim file, never sealed:
   * signing makes every value the signer's.
   */
  preset?: Record<FieldId, PresetSource>;
}

/**
 * Where a preselection in a draft comes from: the form's own (`initial`), the master-data link
 * (`link`), or another role's answer copied in (`otherRole`, `fromRole` — fixed or proposed).
 */
export const PRESET_SOURCES = ['initial', 'link', 'otherRole'] as const;
export type PresetSource = (typeof PRESET_SOURCES)[number];

/** Where a receipt time comes from: this app's clock or the DATEV filing date. */
export const RECEIPT_SOURCES = ['app', 'datev'] as const;
export type ReceiptSource = (typeof RECEIPT_SOURCES)[number];

export interface Receipt {
  station: string;
  receivedAtLocal: string;
  receivedAtUtc: string;
  timeZone: string;
  source: ReceiptSource;
  fileName: string;
  fileSha256: Sha256Hex;
  parts: { role: RoleId; contentHash: Sha256Hex }[];
  appVersion: string;
}

/**
 * Human decisions of a merge — the app never takes them itself:
 * - `link`: questionnaires without a shared id belong together (proposed via matchKeys).
 * - `chooseVersion`: of competing versions of a role, this one is kept; the others are dropped.
 */
export type MergeDecision =
  | { kind: 'link'; questionnaireIds: string[] }
  | { kind: 'chooseVersion'; questionnaireId: string; role: RoleId; contentHash: Sha256Hex };

export interface MergeRecord {
  /**
   * The original files. A merged file contributes its own sources, and itself only where a station
   * continued it: a version choice settles the versions of the files named here.
   */
  sources: { fileSha256: Sha256Hex; questionnaireId: string }[];
  decisions: MergeDecision[];
}

export interface Questionnaire {
  format: 'fragebogen';
  formatVersion: 1;
  questionnaireId: string;
  /** Pinned to the form version of the first part. */
  form: FormReference;
  /** Versions per role, oldest first (re-signing appends with `supersedes`). */
  parts: Record<RoleId, Part[]>;
  receipts: Receipt[];
  mergeRecord?: MergeRecord;
  mergeHash?: Sha256Hex;
}

/** Rows of a table without its own `maxRows`. */
export const MAX_ROWS = 30;
/** The most rows a table may name (`maxRows`, 2026-11-15). */
export const TABLE_ROWS_LIMIT = 100;
/**
 * The most roles a form may have (audit 2026-12-24): a file brings its own definition, and a crafted
 * chain of hundreds of conditional roles froze the tab. The published forms have at most four.
 */
export const ROLES_LIMIT = 20;
