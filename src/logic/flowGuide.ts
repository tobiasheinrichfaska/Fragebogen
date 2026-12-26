// „So läuft es ab“ and „Was jetzt zu tun ist“ (Tobias 2026-12-26): who takes part, whose turn it is and
// where the finished PDF goes — read from the form (roles, taken-over answers, recipient) and the
// parts at hand, so every form version gets it. Nothing here decides anything; the overview, the done
// screen and the PDF say it.
import { fieldsById, triggerRoleOf } from './form';
import type { RegisteredForm } from './formRegistry';
import type { FormDefinition, Questionnaire, RoleDefinition, RoleId } from './model';
import { currentPart, latestSealed } from './questionnaire';
import {
  blockerLine,
  completenessGaps,
  requirementText,
  roleRequirement,
  transmissionBlockers,
  type Blocker,
  type BlockerCode,
} from './requirements';
import type { Session } from './session';

/**
 * The role that uses the questionnaire again and again and hands it on to the recipient: the one that
 * prefills, else the one whose data fit into the Stammdaten-Link (the employer); alone with one role.
 */
export function organiserOf(definition: FormDefinition): RoleDefinition | undefined {
  const { roles } = definition;
  if (roles.length === 1) return roles[0];
  const prefilling = roles.find((role) => role.prefills === true);
  if (prefilling) return prefilling;
  const owners = new Set(
    [...fieldsById(definition).values()]
      .filter((field) => field.masterData !== undefined || field.masterDataCases !== undefined)
      .map((field) => field.role),
  );
  return roles.find((role) => owners.has(role.id));
}

/** Whether the organiser is the recipient itself: „Kanzlei (Zahlungsempfänger)“ for „Kanzlei“. */
export function organiserReceives(definition: FormDefinition): boolean {
  const organiser = organiserOf(definition)?.label ?? '';
  const { label } = definition.recipient;
  return organiser === label || organiser.startsWith(`${label} `);
}

const isSealed = (questionnaire: Questionnaire, role: RoleId): boolean => {
  const part = currentPart(questionnaire, role);
  return part !== undefined && part.status !== 'draft';
};

/**
 * The roles in the order they take their turn: the organiser first, what is completed already
 * before what is open (the order is free), a conditional role right after the one that decides it.
 */
function rolesInTurn(form: RegisteredForm, questionnaire: Questionnaire): RoleDefinition[] {
  const { definition } = form;
  const organiser = organiserOf(definition);
  const own = definition.roles.filter((role) => !role.requiredIf);
  const recommended = [
    ...own.filter((role) => role === organiser),
    ...own.filter((role) => role !== organiser),
  ];
  const first = [
    ...recommended.filter((role) => isSealed(questionnaire, role.id)),
    ...recommended.filter((role) => !isSealed(questionnaire, role.id)),
  ];
  const following = new Map<RoleId | undefined, RoleDefinition[]>();
  for (const role of definition.roles) {
    if (!role.requiredIf) continue;
    const trigger = triggerRoleOf(definition, role.requiredIf);
    following.set(trigger, [...(following.get(trigger) ?? []), role]);
  }
  const order: RoleDefinition[] = [];
  const place = (role: RoleDefinition) => {
    if (order.includes(role)) return;
    order.push(role);
    following.get(role.id)?.forEach(place);
  };
  first.forEach(place);
  return order;
}

export interface GuideStep {
  who: string;
  what: string;
  state: 'done' | 'now' | 'later';
}

export interface FlowGuide {
  steps: GuideStep[];
  notes: string[];
}

const taskOf = (role: RoleDefinition): string => {
  if (role.prefills === true) return 'Angaben vorbelegen (freiwillig), dann weitergeben.';
  return role.signature === 'required'
    ? 'Teil ausfüllen und unterschreiben.'
    : 'Teil ausfüllen und abschließen.';
};

/** The parts in turn with what is known about each: left out once decided not needed. */
function turns(questionnaire: Questionnaire, form: RegisteredForm) {
  const all = rolesInTurn(form, questionnaire);
  const begun = all.some((role) => currentPart(questionnaire, role.id));
  return all.flatMap((role) => {
    const requirement = roleRequirement(form.definition, questionnaire, role);
    const part = currentPart(questionnaire, role.id);
    const undecided = role.requiredIf !== undefined && requirement.reason === 'pending';
    if (!part && !requirement.required && !undecided) return [];
    // Nobody waits for a preselection once somebody else has begun.
    if (!part && role.prefills === true && begun) return [];
    return [{ role, requirement, undecided, sealed: isSealed(questionnaire, role.id) }];
  });
}

/** Whose turn it is: the first part still open; undefined when none is. */
export function nextRole(
  questionnaire: Questionnaire,
  form: RegisteredForm,
): RoleDefinition | undefined {
  return turns(questionnaire, form).find((turn) => !turn.sealed && !turn.undecided)?.role;
}

export const PASSING_ON =
  'Weitergeben: das Gerät weiterreichen, oder die PDF oder den Link selbst verschicken, zum Beispiel per E-Mail. Die App verschickt nichts.';

/** The whole way of the questionnaire; `complete`: every needed part is done (allPartsDone). */
export function flowGuide(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  complete: boolean,
): FlowGuide {
  const { definition } = form;
  const recipient = definition.recipient.label;
  const organiser = organiserOf(definition);
  const next = nextRole(questionnaire, form);
  if (definition.roles.length === 1) {
    return {
      steps: [
        {
          who: organiser?.label ?? '',
          what: organiser ? taskOf(organiser) : '',
          state: next ? 'now' : 'done',
        },
        {
          who: 'Zum Schluss',
          what: `PDF oder Link erstellen und selbst schicken an: ${recipient}.`,
          state: complete ? 'now' : 'later',
        },
      ],
      notes: [],
    };
  }
  const turn = turns(questionnaire, form);
  // Who may join is one step, however many they are; when, the list of the roles says.
  const maybe = turn.filter((one) => one.undecided).map((one) => one.role.label);
  const steps = turn.flatMap(({ role, undecided, sealed }, i): GuideStep[] => {
    if (!undecided) {
      const state = sealed ? 'done' : role === next ? 'now' : 'later';
      return [{ who: role.label, what: taskOf(role), state }];
    }
    return turn.findIndex((one) => one.undecided) === i
      ? [{ who: 'Nur wenn nötig', what: `${maybe.join(', ')}.`, state: 'later' }]
      : [];
  });
  // Every part is there, but they do not hold together (a part changed later, a special case).
  if (!next && !complete) {
    steps.push({ who: 'Noch offen', what: 'Punkte unter „Stand“ klären.', state: 'now' });
  }
  const sends = organiserReceives(definition) || !organiser;
  steps.push({
    who: sends ? 'Zum Schluss' : organiser.label,
    what: `Fertigen Fragebogen (PDF oder Link) ${sends && organiser ? 'zurückschicken' : 'schicken'} an: ${recipient}.`,
    state: complete ? 'now' : 'later',
  });
  const notes = [PASSING_ON];
  const begun = definition.roles.some((role) => currentPart(questionnaire, role.id));
  if (!begun && organiser && organiser.prefills !== true) {
    const fewer = [...fieldsById(definition).values()].some(
      (field) => field.fromRole?.role === organiser.id && field.fromRole.changeable !== true,
    );
    notes.push(
      `Diese Reihenfolge ist empfohlen${fewer ? ', dann wird danach weniger gefragt' : ''}. Umgekehrt geht es auch.`,
    );
  }
  return { steps, notes };
}

export interface WhatNow {
  title: string;
  lines: string[];
  /** Who gets the questionnaire next, for the text that goes with it; undefined: nobody yet. */
  to?: { label: string; as: 'next' | 'forward' | 'recipient' };
}

/** Blockers that only say whose part is still open; any other needs clearing up first. */
const WAITING: ReadonlySet<BlockerCode> = new Set<BlockerCode>([
  'nothingSealed',
  'draftOpen',
  'guardianMissing',
  'conditionalRoleMissing',
]);

/** Whether the organiser's side sits at this device, as far as the app can tell from where the parts came. */
function atOrganiser(session: Session, organiser: RoleDefinition): boolean {
  const here = session.form.definition.roles.flatMap((role) => {
    const hash = latestSealed(session.questionnaire, role.id)?.seal?.contentHash;
    return hash !== undefined && session.arrivals[hash]?.source === 'same-device' ? [role.id] : [];
  });
  return here.length === 0 || here.includes(organiser.id);
}

/** What the person at this device does next (done screen, overview). `link`: a link is offered. */
export function whatNow(
  session: Session,
  link: boolean,
  blockers: readonly Blocker[] = transmissionBlockers(session.questionnaire, session.form),
  gaps: readonly Blocker[] = completenessGaps(session.questionnaire, session.form),
): WhatNow {
  const { questionnaire, form } = session;
  const { definition } = form;
  if (blockers.some((blocker) => !WAITING.has(blocker.code))) {
    return {
      title: 'So lässt sich der Fragebogen noch nicht weitergeben',
      lines: blockers.map(blockerLine),
    };
  }
  const next = nextRole(questionnaire, form);
  if (next) {
    const note = next.requiredIf
      ? requirementText(definition, next, roleRequirement(definition, questionnaire, next))
      : undefined;
    const begun = currentPart(questionnaire, next.id) !== undefined;
    const send = `Schicken Sie selbst ${link ? 'den Link unten oder ' : ''}`;
    return {
      title: `${next.requiredIf ? 'Jetzt unterschreibt noch' : 'Als Nächstes ist dran'}: ${next.label}`,
      lines: [
        ...(note === undefined ? [] : [note]),
        `Am selben Gerät: Geben Sie das Gerät weiter. Auf der Übersicht geht es mit ${begun ? '„Weitermachen“' : `„Ich bin: ${next.label}“`} weiter.`,
        blockers.length > 0
          ? `An einem anderen Gerät: ${send}den gespeicherten Zwischenstand. Die PDF lässt sich noch nicht erstellen: ${blockers.map(blockerLine).join(' ')}`
          : `An einem anderen Gerät: ${send}die PDF, zum Beispiel per E-Mail. Die App verschickt nichts.`,
      ],
      to: { label: next.label, as: 'next' },
    };
  }
  if (blockers.length > 0 || gaps.length > 0) {
    return {
      title: 'Die Teile passen noch nicht zusammen',
      lines: (blockers.length > 0 ? blockers : gaps).map(blockerLine),
    };
  }
  const title = 'Alle nötigen Teile sind abgeschlossen';
  const either = link ? 'die PDF oder den Link unten' : 'die PDF';
  const recipient = definition.recipient.label;
  const organiser = organiserOf(definition);
  if (organiser && !atOrganiser(session, organiser)) {
    return organiserReceives(definition)
      ? {
          title,
          lines: [`Schicken Sie selbst ${either} zurück an: ${recipient}.`],
          to: { label: recipient, as: 'recipient' },
        }
      : {
          title,
          lines: [
            `Schicken Sie selbst ${either} zurück an: ${organiser.label}. Von dort geht der Fragebogen an: ${recipient}.`,
          ],
          to: { label: organiser.label, as: 'forward' },
        };
  }
  if (organiser && definition.roles.length > 1 && organiserReceives(definition)) {
    return { title, lines: ['Erstellen Sie die PDF, und nehmen Sie sie zu Ihren Unterlagen.'] };
  }
  return {
    title,
    lines: [
      `${organiser && definition.roles.length > 1 ? `${organiser.label}: ` : ''}Schicken Sie selbst ${either} an: ${recipient}. Die App verschickt nichts.`,
    ],
    to: { label: recipient, as: 'recipient' },
  };
}

/**
 * The text that goes with the questionnaire in a message, to copy — without any answer or name.
 * `appAddress`: where the app opens; `locked`: the file or link has a password.
 */
export function messageFor(
  definition: FormDefinition,
  to: NonNullable<WhatNow['to']>,
  appAddress: string | undefined,
  locked: boolean,
): string {
  const recipient = definition.recipient.label;
  const app = appAddress ?? 'die Fragebogen-App';
  const password = locked ? ['Das Kennwort bekommen Sie getrennt von mir.', ''] : [];
  const lines =
    to.as === 'next'
      ? [
          `hier kommt der Fragebogen „${definition.title}“. Als Nächstes ist dran: ${to.label}.`,
          '',
          'So geht es:',
          `1. Öffnen Sie den Link in dieser Nachricht. Haben Sie stattdessen eine Datei bekommen, öffnen Sie ${app} und wählen dort „Datei öffnen …“.`,
          `2. Fragt die App, wer jetzt ausfüllt, wählen Sie „Ich bin: ${to.label}“. Füllen Sie Ihren Teil aus, und schließen Sie ihn ab.`,
          organiserOf(definition)?.label === to.label
            ? organiserReceives(definition)
              ? '3. Erstellen Sie die PDF, und nehmen Sie sie zu Ihren Unterlagen.'
              : `3. Zum Schluss bietet die App eine PDF und einen Link an. Schicken Sie eins davon an: ${recipient}.`
            : '3. Zum Schluss bietet die App eine PDF und einen Link an. Schicken Sie mir eins davon zurück.',
          '',
          ...password,
          'Was Sie eintragen, bleibt auf Ihrem Gerät, bis Sie es selbst weitergeben.',
        ]
      : [
          `hier kommt der fertige Fragebogen „${definition.title}“. Alle nötigen Teile sind abgeschlossen.`,
          ...(to.as === 'forward' ? ['', `Bitte schicken Sie ihn weiter an: ${recipient}.`] : []),
          ...(locked ? ['', 'Das Kennwort bekommen Sie getrennt von mir.'] : []),
        ];
  return ['Guten Tag,', '', ...lines, '', 'Viele Grüße', ''].join('\n').trimEnd();
}

/** The line at the head of the PDF: complete, or whose turn it is and how to go on. */
export function pdfHead(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  gaps: readonly Blocker[],
  appAddress: string | undefined,
): { status: string; next?: string } {
  if (gaps.length === 0) {
    return {
      status: 'Vollständig: alle erforderlichen Teile liegen vor und sind verknüpft.',
      next: `Diese PDF geht an: ${form.definition.recipient.label}.`,
    };
  }
  const next = nextRole(questionnaire, form);
  return {
    status: `Noch nicht vollständig. ${next ? `Als Nächstes ist dran: ${next.label}. ` : ''}Noch offen: ${gaps.map(blockerLine).join(' ')}`,
    ...(next
      ? {
          next: `So geht es weiter: Öffnen Sie die Fragebogen-App${appAddress === undefined ? '' : ' (Adresse unten)'}, wählen Sie „Datei öffnen …“ und diese PDF. Dann füllen Sie Ihren Teil aus.`,
        }
      : {}),
  };
}
