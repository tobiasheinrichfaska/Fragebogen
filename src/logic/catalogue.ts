// Readable field catalogue of a form definition (German Markdown) for the expert review before a
// form is published. It is generated from the definition alone, so what gets approved is exactly
// what gets frozen; tests/forms/catalogue.test.ts keeps docs/formulare/ in sync with the JSON.
// The flow plan with the reason of every condition is docs/ablaufplan.html (flowPlan.ts).
import { describeCondition } from './conditions';
import { describeDateOrderRules } from './dateOrder';
import { formatGermanDate } from './dates';
import { placeholderIds } from './display';
import { describeHint } from './hints';
import { fieldDependencies } from './dependencies';
import { describeFieldRules, fieldLabel, fieldLabelIn, fieldsById, roleLabel } from './form';
import { isTestVersion, type RegisteredForm } from './formRegistry';
import { describeRule, RARE_CASE } from './derivations';
import { optionsOf, REFERENCE_LISTS } from './options';
import { describeRevised, describeValidity } from './validity';
import type {
  AcknowledgementKind,
  ChoiceOption,
  CommonCase,
  Condition,
  DateBound,
  FieldDefinition,
  FieldType,
  FormDefinition,
  RoleCondition,
  RoleDefinition,
  SignaturePolicy,
  SignatureRequirement,
  TextFormat,
} from './model';

export const FIELD_TYPE_LABELS: Readonly<Record<FieldType, string>> = {
  text: 'Text',
  date: 'Datum',
  choice: 'Auswahl',
  multiChoice: 'Mehrfachauswahl',
  boolean: 'Ja/Nein',
  iban: 'IBAN',
  taxId: 'Steuer-Identifikationsnummer',
  svNumber: 'Versicherungsnummer',
  betriebsnummer: 'Betriebsnummer (8 Ziffern)',
  money: 'Betrag in Euro',
  repeatGroup: 'Tabelle',
  payrollTable: 'Lohntabelle (je Person eine Zeile, je Lohnart eine Spalte)',
  file: 'Datei',
  number: 'Zahl',
  month: 'Monat',
  calendar: 'Kalender',
};

export const SIGNATURE_POLICY_LABELS: Readonly<Record<SignaturePolicy, string>> = {
  electronic: 'Einfache elektronische Unterschrift in der App genügt',
  paperRecommended: 'Unterschrift auf Papier empfohlen',
  paperRequired: 'Unterschrift auf Papier erforderlich',
};

const SIGNATURE_LABELS: Readonly<Record<SignatureRequirement, string>> = {
  required: 'Pflicht',
  optional: 'freiwillig',
  none: 'keine',
};

const ACKNOWLEDGEMENT_LABELS: Readonly<Record<AcknowledgementKind, string>> = {
  read: 'wird in der App gelesen und bestätigt',
  paperHandout: 'wird auf Papier ausgehändigt; im Fragebogen wird die Aushändigung bestätigt',
};

const ROLE_CONDITIONS: Readonly<
  Record<RoleCondition['kind'], (condition: RoleCondition, definition: FormDefinition) => string>
> = {
  minorOnSigning: (condition, definition) =>
    condition.kind === 'minorOnSigning'
      ? `nur wenn die Person laut „${fieldLabel(definition, condition.birthDateField)}“ am Tag ` +
        'ihrer Unterschrift unter 18 ist'
      : '',
  answer: (condition, definition) =>
    condition.kind === 'answer'
      ? `nur wenn ${describeCondition(condition.when, fieldsById(definition))} (nach dem ` +
        'abgeschlossenen Teil, der das angibt)'
      : '',
};

export const CATALOGUE_STATUSES = ['draft', 'published'] as const;
export type CatalogueStatus = (typeof CATALOGUE_STATUSES)[number];

const STATUS_LABELS: Readonly<Record<CatalogueStatus, string>> = {
  draft: 'Entwurf zur fachlichen Freigabe, noch nicht veröffentlicht',
  published: 'Veröffentlicht und eingefroren',
};

const TEST_VERSION_LABEL =
  'Eingefrorene Testfassung (0.x): darf entfernt werden, sobald keine Fragebögen mehr mit ihr ' +
  'unterwegs sind';

function statusLabel(status: CatalogueStatus, version: string): string {
  return status === 'published' && isTestVersion(version)
    ? TEST_VERSION_LABEL
    : STATUS_LABELS[status];
}

/** Escapes a value for one Markdown table cell. */
export function tableCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

function row(cells: readonly string[]): string {
  return `| ${cells.map(tableCell).join(' | ')} |`;
}

function table(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  return [row(header), row(header.map(() => '---')), ...rows.map(row)];
}

function initialLabel(field: FieldDefinition, initial: boolean | string): string {
  if (typeof initial === 'boolean') return initial ? 'Ja' : 'Nein';
  return optionsOf(field).find((option) => option.id === initial)?.label ?? initial;
}

export const TEXT_FORMAT_LABELS: Readonly<Record<TextFormat, string>> = {
  postleitzahlDe: 'deutsche Postleitzahl (5 Ziffern)',
  kldb2010: 'Berufskennziffer KldB 2010 (5 Ziffern)',
  halbeSchritte: 'Zahl in halben Schritten (z. B. 4,5)',
  steuerfaktor: 'Faktor kleiner als 1 (z. B. 0,912)',
  telefon: 'Telefonnummer mit Vorwahl',
  email: 'E-Mail-Adresse',
  bic: 'BIC (8 oder 11 Stellen)',
  steuernummer: 'Steuernummer (10 bis 13 Ziffern)',
  jahr: 'Jahr (4 Ziffern)',
  ziffern: 'nur Ziffern',
  kfzKennzeichen: 'amtliches Kennzeichen',
  glaeubigerId: 'Gläubiger-Identifikationsnummer (mit Prüfziffer)',
  mandatsreferenz: 'Mandatsreferenz (höchstens 35 Zeichen)',
};

const germanNumber = (value: number) => String(value).replace('.', ',');
const germanBound = (bound: DateBound) => (bound === 'today' ? 'heute' : formatGermanDate(bound));

/**
 * An answer as the reviewer reads it; one offered only under a condition says so
 * (optionConditions.ts, 2026-11-13). The flow plan says the same.
 */
export function optionText(option: ChoiceOption, when: (condition: Condition) => string): string {
  return (
    (option.showIf ? `${option.label} (nur wenn ${when(option.showIf)})` : option.label) +
    (option.exclusive === true ? ' (nur allein wählbar)' : '')
  );
}

function fieldKind(
  field: FieldDefinition,
  label: (id: string) => string,
  when: (condition: Condition) => string,
): string {
  let kind = FIELD_TYPE_LABELS[field.type];
  if (field.multiline) kind += ', mehrzeilig';
  if (field.textFormat !== undefined) kind += `, ${TEXT_FORMAT_LABELS[field.textFormat]}`;
  if (field.maxLength !== undefined) kind += `, höchstens ${field.maxLength} Zeichen`;
  if (field.maxRows !== undefined) kind += `, höchstens ${field.maxRows} Zeilen`;
  if (field.deuevRule !== undefined)
    kind += ', Hinweis bei Zeichen, die die Meldung zur Sozialversicherung nicht annimmt';
  if (field.type === 'number') {
    const decimals = field.decimals ?? 0;
    kind += decimals === 0 ? ', ganzzahlig' : `, ${decimals} Nachkommastellen`;
    if (field.unit !== undefined) kind += `, in ${field.unit}`;
    if (field.signed) kind += ', auch negativ';
    if (field.min !== undefined) kind += `, mindestens ${germanNumber(field.min)}`;
    if (field.max !== undefined) kind += `, höchstens ${germanNumber(field.max)}`;
    if (field.step !== undefined) kind += `, in Schritten von ${germanNumber(field.step)}`;
    if (field.warnAbove !== undefined) kind += `, Hinweis über ${germanNumber(field.warnAbove)}`;
  }
  if (field.minDate !== undefined) kind += `, frühestens ${germanBound(field.minDate)}`;
  if (field.maxDate !== undefined) kind += `, spätestens ${germanBound(field.maxDate)}`;
  for (const rule of describeDateOrderRules(field, label)) kind += `, ${rule}`;
  if (field.options) {
    kind += `: ${field.options.map((option) => optionText(option, when)).join(', ')}`;
  }
  const list = field.optionsFrom === undefined ? undefined : REFERENCE_LISTS[field.optionsFrom];
  if (list)
    kind += `: aus der Liste „${list.title}“ (${list.options.length} Einträge; ${list.source})`;
  const hints =
    field.suggestionsFrom === undefined ? undefined : REFERENCE_LISTS[field.suggestionsFrom];
  if (hints)
    kind += `, Vorschläge aus der Liste „${hints.title}“ (${hints.options.length} Einträge; ${hints.source}); freie Eingabe mit Hinweis`;
  else if (field.suggestionsFrom !== undefined)
    kind += `, Vorschläge aus der Angabe „${label(field.suggestionsFrom)}“; freie Eingabe möglich`;
  if (field.carryFrom !== undefined)
    kind += `, Wert des Vormonats aus der Spalte „${label(field.carryFrom)}“; wird nur angezeigt, nie eingegeben`;
  if (field.computed) kind += ` (berechnet: ${field.computed.fn})`;
  if (field.initial !== undefined) kind += `; vorbelegt: ${initialLabel(field, field.initial)}`;
  if (field.masterData !== undefined)
    kind += `; Stammdatum „${field.masterData}“, kann im Stammdaten-Link gemerkt werden`;
  if (field.masterDataCases !== undefined) {
    kind += `; Stammdatum je Fall, kann im Stammdaten-Link gemerkt werden: ${field.masterDataCases
      .map((entry) => `„${entry.label}“ (${entry.key})`)
      .join(', ')}`;
  }
  if (field.carryOver === false) kind += '; wird nicht aus einer anderen Datei übernommen';
  if (field.carryOver === 'nextMonth') kind += '; wird übernommen als der folgende Monat';
  if (field.carryRowsIf) {
    const columns = new Map((field.columns ?? []).map((column) => [column.id, column]));
    kind += `; übernommen werden nur Zeilen, bei denen ${describeCondition(field.carryRowsIf, columns)}`;
  }
  return kind;
}

/** Placeholders as the reviewer reads them: „‹Familienname›“. */
function shownPlaceholders(definition: FormDefinition, text: string): string {
  const fields = fieldsById(definition);
  return placeholderIds(text).reduce(
    (out, id) => out.replace(`{${id}}`, `„‹${fieldLabelIn(fields, id)}›“`),
    text,
  );
}

/** The columns of every table; ids are unique in a form. */
function allColumns(definition: FormDefinition): FieldDefinition[] {
  return definition.sections.flatMap((s) => s.fields.flatMap((field) => field.columns ?? []));
}

function fieldRows(definition: FormDefinition, field: FieldDefinition, prefix = ''): string[][] {
  const { input, requirement } = describeFieldRules(definition, field);
  const name = [
    `${prefix}${field.label} (${field.id})`,
    ...(field.question === undefined
      ? []
      : [`Frage: ${shownPlaceholders(definition, field.question)}`]),
    ...(field.help === undefined ? [] : [`Hilfe: ${shownPlaceholders(definition, field.help)}`]),
    ...(field.quickAnswers === undefined
      ? []
      : [
          `Knöpfe: ${field.quickAnswers
            .map((q) => `„${q.label}“${q.value === null ? ' (leer lassen)' : ''}`)
            .join(', ')}`,
        ]),
    ...(field.suggestedText === undefined
      ? []
      : [
          `Vorschlag im Eingabefeld: ${[field.suggestedText]
            .flat()
            .map((text) =>
              field.type !== 'date'
                ? shownPlaceholders(definition, text)
                : text === 'today'
                  ? 'das heutige Datum'
                  : `das Geburtsdatum aus ${shownPlaceholders(definition, text)}`,
            )
            .join(', sonst ')}`,
        ]),
    ...(field.explainer === undefined ? [] : [`Hilfeseite: ${field.explainer}`]),
  ].join('\n');
  const source = field.fromRole && fieldsById(definition).get(field.fromRole.field);
  const availability = [
    input,
    ...(field.fromRole && source
      ? [
          field.fromRole.onlyTaken === true
            ? `Kommt nur von ${roleLabel(definition, field.fromRole.role)} („${source.label}“): wird nie gefragt; ` +
              'ohne dessen abgeschlossenen Teil bleibt die Angabe weg'
            : field.fromRole.changeable === true
              ? `Belegt ${roleLabel(definition, field.fromRole.role)} vor („${source.label}“): liegt ` +
                'dessen abgeschlossener Teil vor, steht die Angabe schon da, wird gefragt und bleibt änderbar'
              : `Legt ${roleLabel(definition, field.fromRole.role)} fest („${source.label}“): liegt dessen ` +
                'abgeschlossener Teil vor, wird die Angabe übernommen und nicht gefragt',
          ...(field.fromRole.map === undefined
            ? []
            : [`Übersetzt: ${translationText(field, source, field.fromRole.map)}`]),
        ]
      : []),
    ...(field.because === undefined ? [] : [`Warum: ${field.because}`]),
  ].join('\n');
  const labelOf = (id: string) =>
    allColumns(definition).find((column) => column.id === id)?.label ?? fieldLabel(definition, id);
  const own = [
    name,
    roleLabel(definition, field.role),
    fieldKind(field, labelOf, (condition) => describeCondition(condition, fieldsById(definition))),
    availability,
    requirement,
    field.purpose,
  ];
  const columns = field.columns ?? [];
  // A further page asks its columns under a question and help text of its own.
  const pages = (field.pages ?? []).map((page) => [
    [
      `– Weitere Seite der Tabelle (${page.id})`,
      `Frage: ${shownPlaceholders(definition, page.question)}`,
      ...(page.help === undefined ? [] : [`Hilfe: ${shownPlaceholders(definition, page.help)}`]),
    ].join('\n'),
    roleLabel(definition, field.role),
    `Spalten: ${page.columns
      .map((id) => `„${columns.find((column) => column.id === id)?.label ?? id}“`)
      .join(', ')}`,
    'sobald die Tabelle Zeilen hat',
    '–',
    '–',
  ]);
  return [own, ...columns.flatMap((column) => fieldRows(definition, column, '– ')), ...pages];
}

/**
 * Answers that rest on others, as an indented list: a child sits under the parent of the deepest
 * level it depends on. The list shows what opens what; the interview asks in form order.
 */
function dependencyTree(definition: FormDefinition): string[] {
  const dependencies = fieldDependencies(definition);
  const fields = fieldsById(definition);
  const primaryParent = (id: string): string | undefined => {
    const parents = dependencies.get(id)?.availableThrough ?? [];
    return parents.reduce<string | undefined>((best, parent) => {
      const level = dependencies.get(parent)?.level ?? 0;
      return best === undefined || level > (dependencies.get(best)?.level ?? 0) ? parent : best;
    }, undefined);
  };
  const lines: string[] = [];
  const visit = (id: string, depth: number) => {
    const field = fields.get(id);
    if (!field) return;
    const rule = depth === 0 ? '' : ` – ${describeFieldRules(definition, field).input}`;
    const level = depth === 0 ? 'unabhängig' : `Ebene ${dependencies.get(id)?.level ?? depth}`;
    lines.push(
      `${'  '.repeat(depth)}- ${field.label} (${roleLabel(definition, field.role)}; ${level})${rule}`,
    );
    for (const child of dependencies.get(id)?.enables ?? []) {
      if (primaryParent(child) === id) visit(child, depth + 1);
    }
  };
  const roots = [...dependencies.values()].filter(
    (dependency) => dependency.level === 0 && dependency.enables.length > 0,
  );
  if (roots.length === 0) return ['Alle Angaben sind unabhängig voneinander.'];
  for (const root of roots) visit(root.fieldId, 0);
  return [
    'Eingerückte Angaben beruhen auf der Angabe darüber und werden erst abgefragt, wenn diese sie ' +
      'öffnet, in der Reihenfolge des Formulars. Fällt die Voraussetzung später ' +
      'weg, bleibt die Antwort bis zur Unterschrift erhalten (sie kommt zurück, wenn die Voraussetzung wieder gilt), wird aber nicht mit unterschrieben.',
    '',
    ...lines,
    '',
    'Alle übrigen Angaben sind unabhängig.',
  ];
}

/** When a role that only prefills is needed; the flow plan says the same. */
export const PREFILLS_ONLY = 'freiwillig – belegt nur Angaben der anderen vor';

function roleRequired(definition: FormDefinition, role: RoleDefinition): string {
  if (role.prefills === true) return PREFILLS_ONLY;
  if (!role.requiredIf) return 'immer';
  const condition = ROLE_CONDITIONS[role.requiredIf.kind](role.requiredIf, definition);
  return role.because === undefined ? condition : `${condition}\nWarum: ${role.because}`;
}

function quote(text: string): string[] {
  return text.split('\n').map((line) => (line === '' ? '>' : `> ${line}`));
}

function list(items: readonly string[]): string[] {
  return items.length === 0 ? ['Keine.'] : items.map((item) => `- ${item}`);
}

/** The catalogue as German Markdown; deterministic for a given definition and status. */
export function formCatalogue(form: RegisteredForm, status: CatalogueStatus): string {
  const { definition } = form;
  const lines: string[] = [
    `# Feldkatalog: ${definition.title}`,
    '',
    '> Aus der Formulardefinition erzeugt. Nicht von Hand ändern: nach jeder Änderung der',
    '> Definition `npm run catalogue` ausführen.',
    '',
    ...table(
      ['Angabe', 'Wert'],
      [
        ['Formular', `${definition.id}, Version ${definition.version}`],
        ['Status', statusLabel(status, definition.version)],
        ['Gültigkeit', describeValidity(definition) ?? 'nicht angegeben'],
        ['Stand', describeRevised(definition) ?? 'nicht angegeben'],
        ['Definition (SHA-256)', form.definitionHash],
        ['Unterschrift', SIGNATURE_POLICY_LABELS[definition.signaturePolicy]],
        ...(definition.signatureBasis === undefined
          ? []
          : [['Warum die Unterschrift in der App genügt', definition.signatureBasis]]),
        ['Empfänger', definition.recipient.label],
      ],
    ),
    '',
    '## Rollen',
    '',
    ...table(
      [
        'Rolle',
        'Unterschrift',
        'Erforderlich',
        'Name der unterzeichnenden Person',
        'Bestätigungstext',
        'Überschrift beim Ausfüllen',
      ],
      definition.roles.map((role) => [
        `${role.label} (${role.id})`,
        SIGNATURE_LABELS[role.signature],
        roleRequired(definition, role),
        role.signerNameField === undefined
          ? '–'
          : `aus „${fieldLabel(definition, role.signerNameField)}“`,
        role.confirmationText,
        role.stationHeading,
      ]),
    ),
    '',
    '## Felder',
  ];

  definition.sections.forEach((section, i) => {
    lines.push(
      '',
      `### ${i + 1}. ${section.title}`,
      '',
      ...table(
        ['Feld', 'Zuständig', 'Art', 'Eingabe möglich', 'Pflicht', 'Zweck'],
        section.fields.flatMap((field) => fieldRows(definition, field)),
      ),
    );
  });

  lines.push('', '## Abhängigkeiten', '', ...dependencyTree(definition));

  lines.push('', '## Hinweise zur Kenntnisnahme');
  if (definition.infoBlocks.length === 0) lines.push('', 'Keine.');
  for (const block of definition.infoBlocks) {
    lines.push(
      '',
      `### ${block.title}`,
      '',
      `- Kenntnisnahme durch: ${roleLabel(definition, block.role)}`,
      `- Art: ${ACKNOWLEDGEMENT_LABELS[block.acknowledgement]}`,
      `- Stand: ${formatGermanDate(block.asOf)}`,
      ...(block.showIf === undefined
        ? []
        : [
            `- Nur wenn ${describeCondition(block.showIf, fieldsById(definition))}`,
            ...(block.because === undefined ? [] : [`- Warum: ${block.because}`]),
          ]),
      ...(block.explainer === undefined ? [] : [`- Hilfeseite: ${block.explainer}`]),
      '',
      ...quote(block.text),
      ...(block.sheet === undefined
        ? []
        : ['', 'Blatt zum Ausdrucken und Unterschreiben:', '', ...quote(block.sheet)]),
    );
  }

  const fieldWithRole = (id: string) => {
    const field = fieldsById(definition).get(id);
    return field ? `„${field.label}“ (${roleLabel(definition, field.role)})` : id;
  };
  if (definition.jointPages) {
    lines.push('', '## Mehrere Fragen auf einer Seite', '');
    for (const page of definition.jointPages) {
      lines.push(`- „${page.title}“: ${page.fields.map(fieldWithRole).join(', ')}`);
    }
  }
  const personal = [...fieldsById(definition)].filter(([, field]) => field.personal === true);
  if (personal.length > 0) {
    lines.push(
      '',
      '## Was eine Vorlage nicht enthält',
      '',
      '„Vorlage erstellen“ macht aus den Antworten einen Link für weitere Fragebögen. Diese Angaben ' +
        'betreffen nur eine Person oder einen Fall und bleiben draußen, ebenso Tabellen und was ein ' +
        'anderer Teil festlegt:',
      '',
      ...personal.map(([id]) => `- ${fieldWithRole(id)}`),
    );
  }
  lines.push(
    '',
    '## Verknüpfung der Teile',
    '',
    ...list(
      (definition.partLinks ?? []).map(
        ([a, b]) =>
          `${roleLabel(definition, a)} und ${roleLabel(definition, b)}: Wer zuletzt abschließt, ` +
          'bestätigt die aktuelle Fassung des anderen Teils. Ohne diese Verknüpfung ist der ' +
          'Fragebogen nicht vollständig.',
      ),
    ),
    '',
    '## Prüfregeln',
    '',
    ...list(
      definition.consistencyRules.map(
        (rule) =>
          `${fieldWithRole(rule.fields[0])} und ${fieldWithRole(rule.fields[1])} sollen ` +
          `übereinstimmen. Sonst: „${rule.message}“`,
      ),
    ),
    '',
    '## Zuordnung getrennt eingegangener Teile',
    '',
    ...list(
      definition.matchKeys.map(
        (key) => `${key.label}: ${Object.values(key.fields).map(fieldWithRole).join(' = ')}`,
      ),
    ),
  );
  if (definition.matchKeys.length > 0) {
    lines.push(
      '',
      'Ein Vorschlag zur Verknüpfung entsteht nur, wenn alle Merkmale übereinstimmen. Verknüpft wird ' +
        'nur auf menschliche Entscheidung.',
    );
  }
  if ((definition.checkHints ?? []).length > 0) {
    lines.push(
      '',
      `## Prüfhinweise für den Empfänger (${definition.recipient.label})`,
      '',
      'Nur Hinweise: Sie blockieren nichts und werden nicht unterschrieben. Sie erscheinen bei der ' +
        'Zusammenführung, sobald alle genannten Teile vorliegen.',
      '',
      ...list(
        (definition.checkHints ?? []).map(
          (hint) =>
            `„${hint.message}“ – ${describeHint(hint, definition)}` +
            (hint.source === undefined ? '' : ` (${hint.source})`) +
            (hint.showWhileFilling ? ' – wird auch der ausfüllenden Person angezeigt' : ''),
        ),
      ),
    );
  }
  lines.push('', '## Was dieser Fragebogen nicht abdeckt', '', ...list(definition.limits ?? []));
  for (const derivation of definition.derivations ?? []) {
    lines.push(
      '',
      `## Vorschlag ${derivation.label} (erste passende Regel gilt; die App entscheidet nicht)`,
      '',
      ...(derivation.source === undefined ? [] : [`Grundlage: ${derivation.source}`, '']),
      ...(derivation.parts
        ? [
            `Zusammengesetzt aus: ${derivation.parts
              .map((id) => definition.derivations?.find((d) => d.id === id)?.label ?? id)
              .join(' · ')}`,
          ]
        : []),
      ...(derivation.rules ?? []).map((rule, i) => `${i + 1}. ${describeRule(rule, definition)}`),
    );
  }
  const { commonCases } = definition;
  if (commonCases) {
    const entries = (list: readonly CommonCase[] = []) =>
      list.map(
        ({ label, ...entry }) =>
          `${label} – ${describeHint({ ...entry, message: '' }, definition)}`,
      );
    lines.push(
      '',
      '## Häufige Fälle',
      '',
      `Trifft keiner davon zu, steht über den Vorschlägen „${RARE_CASE}“. Die Vorschläge bleiben, wie ` +
        'sie sind; gesperrt wird nichts.',
      '',
      ...entries(commonCases.cases).map((line, i) => `${i + 1}. ${line}`),
      '',
      'Immer selten, auch wenn einer dieser Fälle zutrifft:',
      '',
      ...list(entries(commonCases.except)),
    );
  }
  lines.push(
    '',
    '## Sonderfälle, die Abschließen und Weitergeben sperren',
    '',
    ...list(
      (definition.exclusions ?? []).map(
        (exclusion) =>
          `${exclusion.message} – ${describeHint(exclusion, definition)}` +
          (exclusion.source === undefined ? '' : ` (${exclusion.source})`),
      ),
    ),
  );
  lines.push('', '## Rechtliche Hinweise', '', ...list(definition.legalNotes), '');
  return lines.join('\n');
}

/** A `fromRole.map` in words: „Pflichtpraktikum während des Studiums“ → „Ja, …“; … */
export function translationText(
  field: FieldDefinition,
  source: FieldDefinition,
  map: Readonly<Record<string, string>>,
): string {
  const label = (of: FieldDefinition, id: string) =>
    optionsOf(of).find((option) => option.id === id)?.label ?? id;
  return Object.entries(map)
    .map(([from, to]) => `„${label(source, from)}“ → „${label(field, to)}“`)
    .join('; ');
}
