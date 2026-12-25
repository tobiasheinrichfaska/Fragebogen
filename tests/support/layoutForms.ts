// Forms opened up for the layout net (tests/e2e/netzOberflaeche.spec.ts): every condition is taken out,
// so that one questionnaire asks every question of every role once — no combination of answers has to
// be found for it. The app takes such a form like any other that only the file describes. All answers
// are as long as the field allows, with German words that do not break by themselves.
import { buildPackage, packageText } from '../../src/logic/dataPackage';
import { fieldDependencies } from '../../src/logic/dependencies';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import type { FieldDefinition, FormDefinition, SystemNote } from '../../src/logic/model';
import { normalizeFieldValue } from '../../src/logic/normalize';
import { suggestionsOf } from '../../src/logic/options';
import { currentPart } from '../../src/logic/questionnaire';
import {
  acknowledge,
  answer,
  enterRole,
  currentStep,
  leaveRole,
  nextStep,
  roleStates,
  seal,
  startSession,
  stepsFor,
  type Session,
} from '../../src/logic/session';
import { registeredFrom } from './formFiles';
import { candidates, type Strategy } from './sampleAnswers';

/** Words of real German forms; the first one is a single word of 79 letters. */
const LONG =
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft ' +
  'Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz und Grundstücksverkehrsgenehmigung';
const LONG_EMAIL = 'annegret.schmidt-luedenscheidt@donaudampfschifffahrtsgesellschaft.example.org';

/** The definition as a file has it, for changes that take keys out. */
type Raw = Record<string, unknown>;
const without = (value: object, ...keys: string[]): Raw =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

const CONDITIONS = ['showIf', 'requiredIf', 'because'];

/** Every question asked whatever was answered; its follow-up level stays, as it narrows the card. */
export function openedForm(definition: FormDefinition): RegisteredForm {
  const levels = fieldDependencies(definition);
  const ofLevel = new Map<string, string>();
  const field = (f: FieldDefinition): Raw => {
    const level = levels.get(f.id)?.level ?? 0;
    // The nearest question before it one level up; answered like every other one.
    const parent = level === 0 ? undefined : ofLevel.get(`${f.role} ${String(level - 1)}`);
    if (level === 0 || parent !== undefined) ofLevel.set(`${f.role} ${String(level)}`, f.id);
    return {
      ...without(f, ...CONDITIONS, 'fromRole', 'columns', 'options', 'masterDataCases'),
      ...(parent === undefined
        ? {}
        : { showIf: { field: parent, answered: true }, because: 'Folgefrage' }),
      ...(f.options ? { options: f.options.map((o) => without(o, 'showIf', 'exclusive')) } : {}),
      ...(f.columns ? { columns: f.columns.map((c) => without(c, ...CONDITIONS)) } : {}),
    };
  };
  return registeredFrom({
    ...without(
      definition,
      ...['checkHints', 'exclusions', 'derivations', 'commonCases', 'consistencyRules'],
      'partLinks',
    ),
    consistencyRules: [],
    roles: definition.roles.map((r) => without(r, 'requiredIf', 'because')),
    infoBlocks: definition.infoBlocks.map((b) => without(b, 'showIf', 'because')),
    sections: definition.sections.map((s) => ({ ...s, fields: s.fields.map(field) })),
  });
}

/** The longest text the field takes, as somebody could type or pick it. */
export function longTexts(field: FieldDefinition): string[] {
  if (field.suggestionsFrom !== undefined) {
    const listed = suggestionsOf(field).map((option) => option.label);
    if (listed.length > 0) return listed.sort((a, b) => b.length - a.length).slice(0, 1);
  }
  if (field.type !== 'text' || (field.textFormat !== undefined && field.textFormat !== 'email')) {
    return [];
  }
  const text = field.textFormat === 'email' ? LONG_EMAIL : LONG;
  const cut = text.slice(0, field.maxLength).trim();
  if (field.textFormat === 'email') return cut === text ? [text] : [];
  return [field.multiline ? `${cut}\n${cut}`.slice(0, field.maxLength) : cut];
}

function longAnswers(
  definition: FormDefinition,
  field: FieldDefinition,
  strategy: Strategy,
  data: Record<string, unknown>,
): unknown[] {
  if (field.type === 'multiChoice') {
    return [(field.options ?? []).map((o) => o.id), ...candidates(definition, field, strategy)];
  }
  if (field.type === 'repeatGroup') {
    const row: Raw = { rowId: 'r1' };
    for (const column of field.columns ?? []) {
      const taken = longAnswers(definition, column, strategy, row).find(
        (raw) => normalizeFieldValue(column, raw).ok,
      );
      if (taken !== undefined) row[column.id] = taken;
    }
    return [[row]];
  }
  return [...longTexts(field), ...candidates(definition, field, strategy, data as never)];
}

const NOW = { local: '2026-11-13T10:00:00.000+01:00', utc: '2026-11-13T09:00:00.000Z' };
const NOTE: SystemNote = {
  signedAtLocal: NOW.local,
  timeZone: 'Europe/Berlin',
  signedAtUtc: NOW.utc,
  os: 'Windows',
  browser: 'Edge',
  browserVersion: '141',
  uaSource: 'ua-ch',
  language: 'de-DE',
  inputTypes: ['mouse', 'touch', 'pen'],
  appVersion: '0.1.0',
};
const SIGNER = 'Annegret Schmidt-Müller-Lüdenscheidt-Leutheusser-Schnarrenberger';

/**
 * The form as it is, filled in and signed by every role it needs (as in walkWithNext.test.ts), with
 * long answers, as the interim file. A special case the form is not made for ends it unsigned:
 * `complete` says so. Another `turn` of the same questionnaire is a competing version of each part.
 */
export function completeForm(
  source: RegisteredForm,
  questionnaireId: string,
  strategy: Strategy,
  turn = 0,
): { file: string; complete: boolean } {
  const { definition } = source;
  const fields = new Map(definition.sections.flatMap((s) => s.fields.map((f) => [f.id, f])));
  let session = startSession(source, questionnaireId);
  let complete = true;
  for (let round = 1; round <= definition.roles.length && complete; round++) {
    const next = roleStates(session).find(
      (r) => r.state === 'missing' && !r.notNeeded && r.requirement.reason !== 'pending',
    );
    if (!next) break;
    const { role } = next;
    session = must(enterRole(session, role.id));
    for (let i = 0; i < 600; i++) {
      const step = currentStep(session);
      if (!step || step.kind === 'summary') break;
      if (step.kind === 'notice') session = acknowledge(session, step.infoBlockId, true);
      const field = step.kind === 'question' ? fields.get(step.fieldId) : undefined;
      if (field && step.kind === 'question' && step.state !== 'answered') {
        const data = currentPart(session.questionnaire, role.id)?.data ?? {};
        for (const raw of longAnswers(definition, field, strategy, data)) {
          const result = answer(session, field.id, raw);
          if (!result.ok) continue;
          session = result.session;
          break;
        }
      }
      session = nextStep(session);
    }
    const sealed = seal(session, {
      nonce: (round + 16 * (turn + 1)).toString(16).padStart(2, '0').repeat(16),
      systemNote: NOTE,
      ...(role.signature === 'none'
        ? {}
        : { signature: { method: 'typed' as const, name: SIGNER } }),
      now: NOW,
    });
    complete = sealed.ok;
    session = sealed.ok ? sealed.session : leaveRole(session);
  }
  return { file: packageText(buildPackage(session.questionnaire, source)), complete };
}

/** Typed into a field to be refused; the first one the field does not take. */
const REFUSED = ['31.02.2000', '13.2026', 'xyz', '12 34', 'DE00 1234', '-7,123', '99999999999999'];

export interface LayoutForm {
  name: string;
  /** The interim file with every part begun and every question answered. */
  file: string;
  roles: { id: string; label: string; steps: string[] }[];
  /** Per question or table cell (`table/column`): an input that must be refused, one that is fine. */
  inputs: Record<string, { refused?: string; fine?: string }>;
}

function inputsOf(definition: FormDefinition, field: FieldDefinition) {
  // A free text takes everything; a list of proposals too, with a warning.
  const refused = REFUSED.find((raw) => !normalizeFieldValue(field, raw).ok);
  const fine = longAnswers(definition, field, 'first', {}).find(
    (raw) => typeof raw === 'string' && normalizeFieldValue(field, raw).ok,
  );
  return {
    ...(refused === undefined ? {} : { refused }),
    ...(typeof fine === 'string' ? { fine } : {}),
  };
}

const TYPED = new Set(['boolean', 'multiChoice', 'repeatGroup', 'calendar', 'file']);
const typed = (field: FieldDefinition) =>
  !TYPED.has(field.type) && !(field.type === 'choice' && field.optionsFrom === undefined);

/** The opened form with every part begun and every question answered as long as possible. */
export function layoutForm(
  source: RegisteredForm,
  questionnaireId: string,
  { empty = false } = {},
): LayoutForm {
  const form = openedForm(source.definition);
  const { definition } = form;
  const fields = new Map(definition.sections.flatMap((s) => s.fields.map((f) => [f.id, f])));
  let session = startSession(form, questionnaireId);
  const roles = definition.roles.map((role) => {
    session = must(enterRole(session, role.id));
    for (const block of definition.infoBlocks.filter((b) => b.role === role.id && !empty)) {
      session = acknowledge(session, block.id, true);
    }
    for (const field of fields.values()) {
      if (field.role !== role.id || empty) continue;
      const data = currentPart(session.questionnaire, role.id)?.data ?? {};
      for (const raw of longAnswers(definition, field, 'first', data)) {
        const result = answer(session, field.id, raw);
        if (!result.ok) continue;
        session = result.session;
        break;
      }
    }
    const steps = stepsFor(session).map((step) => step.key);
    session = leaveRole(session);
    return { id: role.id, label: role.label, steps };
  });
  const inputs: LayoutForm['inputs'] = {};
  for (const field of fields.values()) {
    if (typed(field)) inputs[field.id] = inputsOf(definition, field);
    for (const column of field.columns ?? []) {
      if (typed(column)) inputs[`${field.id}/${column.id}`] = inputsOf(definition, column);
    }
  }
  return {
    name: `${definition.id} ${definition.version}`,
    file: packageText(buildPackage(session.questionnaire, form)),
    roles,
    inputs,
  };
}

function must(result: ReturnType<typeof enterRole>): Session {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
}
