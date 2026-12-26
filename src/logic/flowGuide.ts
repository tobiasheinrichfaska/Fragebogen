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

/** Who is recommended to begin: the role the form names (`startsWith`), else the organiser. */
export function firstRoleOf(definition: FormDefinition): RoleDefinition | undefined {
  return definition.startsWith === undefined
    ? organiserOf(definition)
    : definition.roles.find((role) => role.id === definition.startsWith);
}

/** Whether the organiser is the recipient itself: „Kanzlei (Zahlungsempfänger)“ for „Kanzlei“. */
export function organiserReceives(definition: FormDefinition): boolean {
  const organiser = organiserOf(definition)?.label ?? '';
  const { label } = definition.recipient;
  return organiser === label || organiser.startsWith(`${label} `);
}

const isDraft = (questionnaire: Questionnaire, role: RoleId): boolean =>
  currentPart(questionnaire, role)?.status === 'draft';
const isSealed = (questionnaire: Questionnaire, role: RoleId): boolean =>
  currentPart(questionnaire, role) !== undefined && !isDraft(questionnaire, role);

/**
 * The roles in the order they take their turn: the recommended one first, but what is completed already and
 * then what is begun before the rest (the order is free), a conditional role right after the one that
 * decides it.
 */
function rolesInTurn(form: RegisteredForm, questionnaire: Questionnaire): RoleDefinition[] {
  const { definition } = form;
  const begins = firstRoleOf(definition);
  const own = definition.roles.filter((role) => !role.requiredIf);
  const recommended = [
    ...own.filter((role) => role === begins),
    ...own.filter((role) => role !== begins),
  ];
  const first = [
    ...recommended.filter((role) => isSealed(questionnaire, role.id)),
    ...recommended.filter((role) => isDraft(questionnaire, role.id)),
    ...recommended.filter((role) => !currentPart(questionnaire, role.id)),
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

/** Whether a signature that has to hold for another part no longer does: it is given again. */
const signsAgain = (blockers: readonly Blocker[], role: RoleId): boolean =>
  blockers.some(
    (blocker) =>
      blocker.role === role &&
      (blocker.code === 'guardianNotBound' || blocker.code === 'conditionalRoleNotBound'),
  );

/** Drafts of parts that are not needed any more: they only stand in the way (review 2026-12-26). */
function leftoverDrafts(questionnaire: Questionnaire, form: RegisteredForm): RoleDefinition[] {
  return form.definition.roles.filter((role) => {
    const { required, reason } = roleRequirement(form.definition, questionnaire, role);
    return isDraft(questionnaire, role.id) && !required && reason !== 'pending';
  });
}

/** The parts in turn with what is known about each: left out once decided not needed. */
function turns(questionnaire: Questionnaire, form: RegisteredForm, blockers: readonly Blocker[]) {
  const all = rolesInTurn(form, questionnaire);
  const begun = all.some((role) => currentPart(questionnaire, role.id));
  const leftover = leftoverDrafts(questionnaire, form);
  return all.flatMap((role) => {
    if (leftover.includes(role)) return [];
    const requirement = roleRequirement(form.definition, questionnaire, role);
    const part = currentPart(questionnaire, role.id);
    const undecided = role.requiredIf !== undefined && requirement.reason === 'pending';
    if (!part && !requirement.required && !undecided) return [];
    // Nobody waits for a preselection once somebody else has begun.
    if (!part && role.prefills === true && begun) return [];
    const sealed = isSealed(questionnaire, role.id) && !signsAgain(blockers, role.id);
    return [{ role, requirement, undecided, sealed }];
  });
}

/** Whose turn it is: the first part still open; undefined when none is. */
export function nextRole(
  questionnaire: Questionnaire,
  form: RegisteredForm,
  blockers: readonly Blocker[] = transmissionBlockers(questionnaire, form),
): RoleDefinition | undefined {
  return turns(questionnaire, form, blockers).find((turn) => !turn.sealed && !turn.undecided)?.role;
}

export const passingOn = (link: boolean): string =>
  `Weitergeben: das Gerät weiterreichen, oder die PDF ${link ? 'oder den Link ' : ''}selbst verschicken, zum Beispiel per E-Mail. Die App verschickt nichts.`;

/**
 * The whole way of the questionnaire; `complete`: every needed part is done (allPartsDone); `link`: a
 * link is offered here.
 */
export function flowGuide(session: Session, complete: boolean, link: boolean): FlowGuide {
  const { questionnaire, form } = session;
  const { definition } = form;
  const finished = link ? 'PDF oder Link' : 'PDF';
  const recipient = definition.recipient.label;
  const organiser = organiserOf(definition);
  const blockers = transmissionBlockers(questionnaire, form);
  const next = nextRole(questionnaire, form, blockers);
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
          what:
            complete && deviceOf(session, organiser) === 'unknown'
              ? `Der fertige Fragebogen geht an: ${recipient}, dort zu den Unterlagen.`
              : `Fertigen Fragebogen (${finished}) selbst schicken an: ${recipient}.`,
          state: complete ? 'now' : 'later',
        },
      ],
      notes: [],
    };
  }
  const turn = turns(questionnaire, form, blockers);
  const leftover = leftoverDrafts(questionnaire, form);
  // Who may join is one step, however many they are; when, the list of the roles says.
  const maybe = turn.filter((one) => one.undecided).map((one) => one.role.label);
  const steps = turn.flatMap(({ role, undecided, sealed }, i): GuideStep[] => {
    if (!undecided) {
      const state = sealed ? 'done' : role === next && leftover.length === 0 ? 'now' : 'later';
      return [{ who: role.label, what: taskOf(role), state }];
    }
    return turn.findIndex((one) => one.undecided) === i
      ? [{ who: 'Nur wenn nötig', what: `${maybe.join(', ')}.`, state: 'later' }]
      : [];
  });
  steps.push(
    ...leftover.map((role): GuideStep => ({
      who: role.label,
      what: 'Nicht mehr nötig. Den angefangenen Teil bitte verwerfen („Entwurf verwerfen“).',
      state: 'now',
    })),
  );
  // Every part is there, but they do not hold together (a part changed later, a special case).
  if (!next && !complete && leftover.length === 0) {
    steps.push({ who: 'Noch offen', what: 'Punkte unter „Stand“ klären.', state: 'now' });
  }
  const receives = organiserReceives(definition);
  const device = complete ? deviceOf(session, organiser) : undefined;
  const named = device === undefined ? !receives : device === 'organiser' || !receives;
  steps.push({
    who: organiser && named && device !== 'unknown' ? organiser.label : 'Zum Schluss',
    what:
      device === 'organiser' && receives
        ? 'Fertige PDF zu den Unterlagen nehmen.'
        : device === 'unknown' || (device === 'other' && receives)
          ? `Der fertige Fragebogen geht an: ${recipient}, dort zu den Unterlagen.`
          : `Fertigen Fragebogen (${finished}) ${receives ? 'zurückschicken' : 'schicken'} an: ${recipient}.`,
    state: complete ? 'now' : 'later',
  });
  const notes = [passingOn(link)];
  const begun = definition.roles.some((role) => currentPart(questionnaire, role.id));
  const begins = firstRoleOf(definition);
  if (!begun && begins && organiser && begins !== organiser) {
    notes.push(
      `Diese Reihenfolge ist empfohlen: So stehen in der Datei, die „${begins.label}“ behält, keine Angaben von „${organiser.label}“. Umgekehrt geht es auch.`,
    );
  } else if (!begun && organiser && organiser.prefills !== true) {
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
  /**
   * Who gets the questionnaire next, for the text that goes with it; undefined: nobody yet. `button`:
   * what leads on there, where it is not „Ich bin: …“ (a part begun already, a signature given again);
   * `perhapsHere`: this may be that station's own device, the app cannot tell.
   */
  to?: {
    label: string;
    as: 'next' | 'forward' | 'recipient';
    button?: string;
    perhapsHere?: true;
  };
}

/** Blockers that only say whose part is still open; any other needs clearing up first. */
const WAITING: ReadonlySet<BlockerCode> = new Set<BlockerCode>([
  'nothingSealed',
  'draftOpen',
  'guardianMissing',
  'guardianNotBound',
  'conditionalRoleMissing',
  'conditionalRoleNotBound',
]);

/**
 * Whose device this is, as far as the app can tell from where the parts came: the organiser's, or one where
 * another part was filled in — mostly that person's own, but the organiser may have opened its file and let
 * them sign there; unknown when every part came from a file or link. Only the first is sure, so the texts for
 * the others name both (review 2026-12-26).
 */
function deviceOf(
  session: Session,
  organiser: RoleDefinition | undefined,
): 'organiser' | 'other' | 'unknown' {
  const here = session.form.definition.roles.flatMap((role) => {
    const hash = latestSealed(session.questionnaire, role.id)?.seal?.contentHash;
    return hash !== undefined && session.arrivals[hash]?.source === 'same-device' ? [role.id] : [];
  });
  if (here.length === 0) return 'unknown';
  return organiser && here.includes(organiser.id) ? 'organiser' : 'other';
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
  const leftover = leftoverDrafts(questionnaire, form);
  if (leftover.length > 0) {
    return {
      title: 'Ein angefangener Teil ist nicht mehr nötig',
      lines: leftover.map(
        (role) =>
          `${role.label}: ${requirementText(definition, role, roleRequirement(definition, questionnaire, role)) ?? ''} Bitte auf der Übersicht „Entwurf verwerfen“ wählen. Vorher lässt sich die PDF nicht erstellen.`,
      ),
    };
  }
  const next = nextRole(questionnaire, form, blockers);
  if (next) {
    const note = next.requiredIf
      ? requirementText(definition, next, roleRequirement(definition, questionnaire, next))
      : undefined;
    const part = currentPart(questionnaire, next.id);
    const button = part && (part.status === 'draft' ? '„Weitermachen“' : '„Neue Fassung beginnen“');
    const send = `Schicken Sie selbst ${link ? 'den Link unten oder ' : ''}`;
    return {
      title: `${next.requiredIf ? 'Jetzt unterschreibt noch' : 'Als Nächstes ist dran'}: ${next.label}`,
      lines: [
        ...(note === undefined ? [] : [note]),
        `Am selben Gerät: Geben Sie das Gerät weiter. Auf der Übersicht geht es mit ${button ?? `„Ich bin: ${next.label}“`} weiter.`,
        blockers.length > 0
          ? `An einem anderen Gerät: ${send}den gespeicherten Zwischenstand. Die PDF lässt sich noch nicht erstellen: ${blockers.map(blockerLine).join(' ')}`
          : `An einem anderen Gerät: ${send}die PDF, zum Beispiel per E-Mail. Die App verschickt nichts.`,
      ],
      to: { label: next.label, as: 'next', ...(button ? { button } : {}) },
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
  const device = deviceOf(session, organiser);
  const single = definition.roles.length === 1;
  const maybe = (label: string, then: string) =>
    `Ist das schon ein Gerät von: ${label}? Dann ${then}`;
  if (organiserReceives(definition)) {
    const file = 'erstellen Sie die PDF, und nehmen Sie sie zu Ihren Unterlagen.';
    const back = `Schicken Sie selbst ${either} zurück an: ${recipient}.`;
    return device === 'organiser'
      ? { title, lines: ['Erstellen Sie die PDF, und nehmen Sie sie zu Ihren Unterlagen.'] }
      : {
          title,
          lines:
            device === 'other'
              ? [back, maybe(recipient, file)]
              : [maybe(recipient, file), `Sonst: ${back}`],
          to: { label: recipient, as: 'recipient', perhapsHere: true },
        };
  }
  if (organiser && !single && device === 'other') {
    return {
      title,
      lines: [
        `Schicken Sie selbst ${either} zurück an: ${organiser.label}. Von dort geht der Fragebogen an: ${recipient}.`,
        maybe(organiser.label, `gleich weiter an: ${recipient}.`),
      ],
      to: { label: organiser.label, as: 'forward', perhapsHere: true },
    };
  }
  const unsure = device === 'unknown';
  return {
    title,
    lines: [
      `${organiser && !single ? `${organiser.label}: ` : ''}Schicken Sie selbst ${either} an: ${recipient}. Die App verschickt nichts.`,
      ...(unsure ? [maybe(recipient, 'ist nichts mehr zu schicken.')] : []),
    ],
    to: { label: recipient, as: 'recipient', ...(unsure ? { perhapsHere: true } : {}) },
  };
}

/**
 * The text that goes with the questionnaire in a message, to copy — without any answer or name.
 * `appAddress`: where the app opens; `locked`: the file or link has a password; `link`: a link is offered.
 */
export function messageFor(
  definition: FormDefinition,
  to: NonNullable<WhatNow['to']>,
  appAddress: string | undefined,
  locked: boolean,
  link: boolean,
): string {
  const recipient = definition.recipient.label;
  const organiser = organiserOf(definition);
  const app = appAddress ?? 'die Fragebogen-App';
  const back = link ? 'PDF oder den Link' : 'PDF';
  const password = locked ? ['Das Kennwort bekommen Sie getrennt von mir.', ''] : [];
  const lines =
    to.as === 'next'
      ? [
          `hier kommt der Fragebogen „${definition.title}“. Als Nächstes ist dran: ${to.label}.`,
          '',
          'So geht es:',
          link
            ? `1. Öffnen Sie den Link in dieser Nachricht. Haben Sie stattdessen eine Datei bekommen, öffnen Sie ${app} und wählen dort „Datei öffnen …“.`
            : `1. Speichern Sie die Datei aus dieser Nachricht, öffnen Sie ${app}, und wählen Sie dort „Datei öffnen …“.`,
          `2. Fragt die App, wer jetzt ausfüllt, wählen Sie ${to.button ? `bei „${to.label}“ den Knopf ${to.button}` : `„Ich bin: ${to.label}“`}. Füllen Sie Ihren Teil aus, und schließen Sie ihn ab.`,
          `3. Zum Schluss sagt die App, wie es weitergeht. ${
            organiser?.label !== to.label
              ? // Not „mir“: the first account holder may have sent it, and it goes to the Kanzlei.
                `Schicken Sie dann die ${back} an: ${organiserReceives(definition) ? recipient : (organiser?.label ?? recipient)}.`
              : organiserReceives(definition)
                ? 'Erstellen Sie dann die PDF, und nehmen Sie sie zu Ihren Unterlagen.'
                : `Schicken Sie dann die ${back} an: ${recipient}.`
          }`,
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
    const { definition } = form;
    const organiser = organiserOf(definition);
    // The person's own copy goes back to the employer first, who sends it on (review 2026-12-26).
    const sender =
      organiser && definition.roles.length > 1 && !organiserReceives(definition)
        ? `${organiser.label}: `
        : '';
    return {
      status: 'Vollständig: alle erforderlichen Teile liegen vor und sind verknüpft.',
      next: `${sender}Diese PDF geht an: ${definition.recipient.label}.`,
    };
  }
  const next = nextRole(questionnaire, form, gaps);
  return {
    status: `Noch nicht vollständig. ${next ? `Als Nächstes ist dran: ${next.label}. ` : ''}Noch offen: ${gaps.map(blockerLine).join(' ')}`,
    ...(next
      ? {
          next: `So geht es weiter: Öffnen Sie die Fragebogen-App${appAddress === undefined ? '' : ' (Adresse unten)'}, wählen Sie „Datei öffnen …“ und diese PDF. Dann füllen Sie Ihren Teil aus.`,
        }
      : {}),
  };
}
