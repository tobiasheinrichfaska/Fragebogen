// „So läuft es ab“, „Was jetzt zu tun ist“, the text for the message and the head of the PDF (Tobias
// 2026-12-26: how do several people use one questionnaire?), for the real forms: the employer sends the
// finished PDF to the lohnabrechnende Stelle, the person sends theirs back to the employer.
import {
  flowGuide,
  messageFor,
  nextRole,
  organiserOf,
  organiserReceives,
  pdfHead,
  whatNow,
} from '../../src/logic/flowGuide';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import { startPart } from '../../src/logic/questionnaire';
import { completenessGaps } from '../../src/logic/requirements';
import {
  allPartsDone,
  answer,
  leaveRole,
  sessionFromFile,
  startNewVersion,
  startSession,
  type Session,
} from '../../src/logic/session';
import { completeRole } from '../support/completeForm';
import {
  definitionFiles,
  DRAFTS_DIR,
  FORMS_DIR,
  formVersion,
  readJson,
  registeredFrom,
} from '../support/formFiles';
import { ok, QUESTIONNAIRE_ID } from '../support/sample';

const start = (id: string, version: string) =>
  startSession(formVersion(id, version), QUESTIONNAIRE_ID);
/** The same questionnaire opened from its file on another device. */
const elsewhere = (s: Session): Session =>
  sessionFromFile(
    { questionnaire: s.questionnaire, form: s.form, origin: 'published' },
    {
      local: '2026-12-27T10:00:00.000+01:00',
      utc: '2026-12-27T09:00:00.000Z',
      source: 'file',
      fileSha256: 'ab'.repeat(32),
    },
  );
const guide = (s: Session, link = true) => flowGuide(s, allPartsDone(s), link);
const steps = (s: Session) => guide(s).steps.map((step) => `${step.state} ${step.who}`);

const all: [string, RegisteredForm][] = [FORMS_DIR, DRAFTS_DIR].flatMap((dir) =>
  definitionFiles(dir).map((file): [string, RegisteredForm] => {
    const form = registeredFrom(readJson(file.path));
    return [`${form.definition.id} ${form.definition.version}`, form];
  }),
);

it.each(all)('%s: names who hands the finished PDF on, and every role', (_name, form) => {
  const { definition } = form;
  const organiser = organiserOf(definition);
  expect(organiser?.id).toMatch(/^(arbeitgeber|kanzlei|aussteller)$/);
  expect(organiserReceives(definition)).toBe(organiser?.id === 'kanzlei');
  const { steps: shown } = guide(startSession(form, QUESTIONNAIRE_ID));
  expect(shown.filter((step) => step.state === 'now')).toHaveLength(1);
  if (definition.roles.length === 1) return;
  const named = shown.map((step) => `${step.who} ${step.what}`).join(' ');
  for (const role of definition.roles) expect(named).toContain(role.label);
  expect(shown.at(-1)?.what).toContain(`an: ${definition.recipient.label}.`);
});

describe('the Sofortmeldung, employer first', () => {
  const s0 = start('sofortmeldung', '1.2.0');
  const s1 = completeRole(s0, 'arbeitgeber', 'first');
  const s2 = completeRole(s1, 'person', 'first');

  it('begins with the employer, the guardian only if needed', () => {
    expect(steps(s0)).toEqual([
      'now Arbeitgeber',
      'later Beschäftigte Person',
      'later Nur wenn nötig',
      'later Arbeitgeber',
    ]);
    expect(guide(s0).steps[2]?.what).toBe('Gesetzliche Vertretung, Zweite gesetzliche Vertretung.');
    expect(guide(s0).notes.join(' ')).toContain(
      'Diese Reihenfolge ist empfohlen. Umgekehrt geht es auch.',
    );
    expect(whatNow(s0, false).title).toBe('Als Nächstes ist dran: Arbeitgeber');
  });

  it('then it is the person’s turn: hand the device on, or send the PDF or link', () => {
    expect(steps(s1).slice(0, 2)).toEqual(['done Arbeitgeber', 'now Beschäftigte Person']);
    const now = whatNow(s1, true);
    expect(now.title).toBe('Als Nächstes ist dran: Beschäftigte Person');
    expect(now.lines).toEqual([
      'Am selben Gerät: Geben Sie das Gerät weiter. Auf der Übersicht geht es mit „Ich bin: Beschäftigte Person“ weiter.',
      'An einem anderen Gerät: Schicken Sie selbst den Link unten oder die PDF, zum Beispiel per E-Mail. Die App verschickt nichts.',
    ]);
    expect(whatNow(s1, false).lines[1]).toContain('Schicken Sie selbst die PDF');
    expect(now.to).toEqual({ label: 'Beschäftigte Person', as: 'next' });
  });

  it('is finished after an adult signed; the guardian is gone from the steps', () => {
    expect(steps(s2)).toEqual(['done Arbeitgeber', 'done Beschäftigte Person', 'now Arbeitgeber']);
    expect(guide(s2).steps[2]?.what).toBe(
      'Fertigen Fragebogen (PDF oder Link) schicken an: Lohnabrechnende Stelle.',
    );
  });

  it('at the employer’s device the employer sends it to the lohnabrechnende Stelle', () => {
    expect(whatNow(s2, false)).toEqual({
      title: 'Alle nötigen Teile sind abgeschlossen',
      lines: [
        'Arbeitgeber: Schicken Sie selbst die PDF an: Lohnabrechnende Stelle. Die App verschickt nichts.',
      ],
      to: { label: 'Lohnabrechnende Stelle', as: 'recipient' },
    });
    // The employer who opens the person's PDF as well.
    expect(whatNow(elsewhere(s2), false).to?.label).toBe('Lohnabrechnende Stelle');
  });

  it('at the person’s own device it goes back to the employer first', () => {
    const own = completeRole(elsewhere(s1), 'person', 'first');
    expect(whatNow(own, true)).toEqual({
      title: 'Alle nötigen Teile sind abgeschlossen',
      lines: [
        'Schicken Sie selbst die PDF oder den Link unten zurück an: Arbeitgeber. Von dort geht der Fragebogen an: Lohnabrechnende Stelle.',
      ],
      to: { label: 'Arbeitgeber', as: 'forward' },
    });
  });
});

it('the person may begin: then the employer follows and sends the PDF', () => {
  const s = completeRole(start('sofortmeldung', '1.2.0'), 'person', 'first');
  expect(steps(s)).toEqual(['done Beschäftigte Person', 'now Arbeitgeber', 'later Arbeitgeber']);
  expect(guide(s).notes).toHaveLength(1);
  const now = whatNow(s, false);
  expect(now.title).toBe('Als Nächstes ist dran: Arbeitgeber');
  const text = messageFor(s.form.definition, now.to ?? never(), undefined, false, true);
  expect(text).toContain('Schicken Sie dann die PDF oder den Link an: Lohnabrechnende Stelle.');
});

it('a minor: the guardian signs next, the PDF waits for it', () => {
  const s = completeRole(
    completeRole(start('sofortmeldung', '1.2.0'), 'arbeitgeber', 'first'),
    'person',
    'last',
  );
  expect(nextRole(s.questionnaire, s.form)?.id).toBe('vertretung');
  expect(steps(s).slice(1, 3)).toEqual(['done Beschäftigte Person', 'now Gesetzliche Vertretung']);
  const now = whatNow(s, false);
  expect(now.title).toBe('Jetzt unterschreibt noch: Gesetzliche Vertretung');
  expect(now.lines[0]).toBe('Erforderlich: Die Person ist am Tag ihrer Unterschrift minderjährig.');
  expect(now.lines[2]).toContain(
    'Schicken Sie selbst den gespeicherten Zwischenstand. Die PDF lässt sich noch nicht erstellen: Die Person ist',
  );
});

it('a begun draft is next, with the button that continues it', () => {
  const s = start('sofortmeldung', '1.2.0');
  const begun = { ...s, questionnaire: ok(startPart(s.questionnaire, s.form, 'person')) };
  // The person began and paused: the box said it was the employer's turn (review 2026-12-26).
  expect(steps(begun).slice(0, 3)).toEqual([
    'now Beschäftigte Person',
    'later Nur wenn nötig',
    'later Arbeitgeber',
  ]);
  const employer = completeRole(begun, 'arbeitgeber', 'first');
  const now = whatNow(employer, false);
  expect(now.lines[0]).toContain('mit „Weitermachen“ weiter');
  // The message names the button the page then has, not „Ich bin: …“.
  expect(messageFor(s.form.definition, now.to ?? never(), undefined, false, true)).toContain(
    'wählen Sie bei „Beschäftigte Person“ den Knopf „Weitermachen“.',
  );
});

// Review 2026-12-26: the birth date was corrected, the guardian's begun part was left over, and the app
// sent the device to the guardian: „Jetzt unterschreibt noch …“, next to „Nicht erforderlich“.
describe('a guardian after a new version of the person', () => {
  const minor = completeRole(
    completeRole(start('sofortmeldung', '1.2.0'), 'arbeitgeber', 'first'),
    'person',
    'last',
  );
  const again = (s: Session, geburtsdatum: string) => {
    const opened = startNewVersion(s, 'person');
    if (!opened.ok) throw new Error(opened.message);
    const changed = answer(opened.session, 'geburtsdatum', geburtsdatum);
    if (!changed.ok) throw new Error('the birth date is refused');
    return completeRole(leaveRole(changed.session), 'person', 'first');
  };

  it('is not needed any more: the begun part is to be discarded', () => {
    const begun = {
      ...minor,
      questionnaire: ok(startPart(minor.questionnaire, minor.form, 'vertretung')),
    };
    const adult = again(begun, '17.05.1990');
    const now = whatNow(adult, true);
    expect(now.title).toBe('Ein angefangener Teil ist nicht mehr nötig');
    expect(now.lines).toEqual([
      'Gesetzliche Vertretung: Nicht erforderlich: Die Person ist volljährig. Bitte auf der Übersicht „Entwurf verwerfen“ wählen. Vorher lässt sich die PDF nicht erstellen.',
    ]);
    expect(now.to).toBeUndefined();
    expect(steps(adult)).toEqual([
      'done Arbeitgeber',
      'done Beschäftigte Person',
      'now Gesetzliche Vertretung',
      'later Arbeitgeber',
    ]);
    expect(guide(adult).steps[2]?.what).toContain('„Entwurf verwerfen“');
  });

  it('signs again while the person is still a minor', () => {
    const signed = completeRole(minor, 'vertretung', 'first');
    const s = again(signed, '18.05.2010');
    expect(steps(s).slice(1, 3)).toEqual([
      'done Beschäftigte Person',
      'now Gesetzliche Vertretung',
    ]);
    const now = whatNow(s, true);
    expect(now.title).toBe('Jetzt unterschreibt noch: Gesetzliche Vertretung');
    expect(now.lines.join(' ')).toContain('mit „Neue Fassung beginnen“ weiter');
    expect(now.to?.button).toBe('„Neue Fassung beginnen“');
  });
});

// Review 2026-12-26: a file with a form this app does not carry has no link, but the texts spoke of one.
it('speaks of the PDF only where no link is offered', () => {
  const s = completeRole(start('sofortmeldung', '1.2.0'), 'arbeitgeber', 'first');
  const { steps: shown, notes } = guide(s, false);
  const now = whatNow(s, false);
  const text = messageFor(s.form.definition, now.to ?? never(), undefined, false, false);
  const said = [...shown.map((step) => step.what), ...notes, ...now.lines, text].join(' ');
  expect(said).toContain('PDF');
  expect(said).not.toMatch(/\bLink\b/);
});

describe('a form the Kanzlei prefills (SEPA-Mandat, Zustimmung)', () => {
  it('goes back to the Kanzlei', () => {
    const s0 = start('sepa-mandat', '1.3.0');
    expect(steps(s0).slice(0, 2)).toEqual([
      'now Kanzlei (Zahlungsempfänger)',
      'later Kontoinhaberin oder Kontoinhaber',
    ]);
    expect(guide(s0).steps[0]?.what).toContain('freiwillig');
    const s1 = completeRole(s0, 'kanzlei', 'first');
    expect(whatNow(s1, true).to?.label).toBe('Kontoinhaberin oder Kontoinhaber');
    const s2 = completeRole(elsewhere(s1), 'kontoinhaber', 'first');
    expect(guide(s2).steps.at(-1)).toEqual({
      who: 'Zum Schluss',
      what: 'Fertigen Fragebogen (PDF oder Link) zurückschicken an: Kanzlei.',
      state: 'now',
    });
    expect(whatNow(s2, false).lines).toEqual(['Schicken Sie selbst die PDF zurück an: Kanzlei.']);
    // Opened from the file: at the Kanzlei, which has it back, or once more at the holder's. The box said
    // „zurückschicken an: Kanzlei“ to the Kanzlei itself (review 2026-12-26).
    const opened = elsewhere(s2);
    expect(whatNow(opened, true)).toEqual({
      title: 'Alle nötigen Teile sind abgeschlossen',
      lines: [
        'Hat Kanzlei den Fragebogen vor sich: Erstellen Sie die PDF, und nehmen Sie sie zu Ihren Unterlagen.',
        'Sonst: Schicken Sie selbst die PDF oder den Link unten zurück an: Kanzlei.',
      ],
      to: { label: 'Kanzlei', as: 'recipient', perhapsHere: true },
    });
    expect(guide(opened).steps.at(-1)?.what).toBe(
      'Der fertige Fragebogen geht an: Kanzlei, dort zu den Unterlagen.',
    );
    // Everything at the Kanzlei's own device.
    const here = completeRole(s1, 'kontoinhaber', 'first');
    expect(whatNow(here, true).lines).toEqual([
      'Erstellen Sie die PDF, und nehmen Sie sie zu Ihren Unterlagen.',
    ]);
    expect(guide(here).steps.at(-1)).toEqual({
      who: 'Kanzlei (Zahlungsempfänger)',
      what: 'Fertige PDF zu den Unterlagen nehmen.',
      state: 'now',
    });
  });

  it('does not wait for a preselection once somebody else has begun', () => {
    const s = completeRole(start('steuerfreigabe', '1.2.0'), 'mandant', 'first');
    expect(steps(s)[0]).toBe('done Mandant / Steuerpflichtiger');
    expect(steps(s).join()).not.toContain('Kanzlei');
  });
});

it('one person alone: fill in, make the PDF, send it', () => {
  const s = start('austritt', '0.1.0');
  expect(guide(s)).toEqual({
    steps: [
      { who: 'Arbeitgeber', what: 'Teil ausfüllen und unterschreiben.', state: 'now' },
      {
        who: 'Zum Schluss',
        what: 'Fertigen Fragebogen (PDF oder Link) selbst schicken an: Lohnabrechnende Stelle.',
        state: 'later',
      },
    ],
    notes: [],
  });
  const done = completeRole(s, 'arbeitgeber', 'first');
  expect(guide(done).steps.map((step) => step.state)).toEqual(['done', 'now']);
  expect(whatNow(done, false).lines).toEqual([
    'Schicken Sie selbst die PDF an: Lohnabrechnende Stelle. Die App verschickt nichts.',
  ]);
});

it('parts that no longer hold together send the reader to „Stand“', () => {
  const s1 = completeRole(start('dienstwagen', '1.3.0'), 'arbeitgeber', 'first');
  const s2 = completeRole(s1, 'person', 'first');
  // The person's part of an earlier state next to a new version of the employer that never saw it.
  const again = startNewVersion(s1, 'arbeitgeber');
  if (!again.ok) throw new Error(again.message);
  const newer = completeRole(again.session, 'arbeitgeber', 'last');
  const mixed: Session = {
    ...newer,
    questionnaire: {
      ...newer.questionnaire,
      parts: { ...newer.questionnaire.parts, person: s2.questionnaire.parts.person ?? [] },
    },
  };
  expect(steps(mixed)).toContain('now Noch offen');
  const now = whatNow(mixed, false);
  expect(now.title).toBe('Die Teile passen noch nicht zusammen');
  expect(now.lines.join(' ')).toContain('Zwei Teile verweisen nicht aufeinander');
  expect(now.to).toBeUndefined();
});

describe('the text for the message', () => {
  const { definition } = formVersion('sofortmeldung', '1.2.0');

  it('says how to open it, whose turn it is and where it goes, without any answer', () => {
    const text = messageFor(
      definition,
      { label: 'Beschäftigte Person', as: 'next' },
      'https://fragebogen.example/',
      true,
      true,
    );
    expect(text).toMatchInlineSnapshot(`
      "Guten Tag,

      hier kommt der Fragebogen „Personalfragebogen: Angaben für die Sofortmeldung“. Als Nächstes ist dran: Beschäftigte Person.

      So geht es:
      1. Öffnen Sie den Link in dieser Nachricht. Haben Sie stattdessen eine Datei bekommen, öffnen Sie https://fragebogen.example/ und wählen dort „Datei öffnen …“.
      2. Fragt die App, wer jetzt ausfüllt, wählen Sie „Ich bin: Beschäftigte Person“. Füllen Sie Ihren Teil aus, und schließen Sie ihn ab.
      3. Zum Schluss sagt die App, wie es weitergeht. Schicken Sie mir dann die PDF oder den Link zurück.

      Das Kennwort bekommen Sie getrennt von mir.

      Was Sie eintragen, bleibt auf Ihrem Gerät, bis Sie es selbst weitergeben.

      Viele Grüße"
    `);
    expect(messageFor(definition, { label: 'Arbeitgeber', as: 'forward' }, undefined, false, true))
      .toMatchInlineSnapshot(`
      "Guten Tag,

      hier kommt der fertige Fragebogen „Personalfragebogen: Angaben für die Sofortmeldung“. Alle nötigen Teile sind abgeschlossen.

      Bitte schicken Sie ihn weiter an: Lohnabrechnende Stelle.

      Viele Grüße"
    `);
  });
});

it('the head of the PDF names whose turn it is, or the recipient', () => {
  const s1 = completeRole(start('sofortmeldung', '1.2.0'), 'arbeitgeber', 'first');
  const gaps = completenessGaps(s1.questionnaire, s1.form);
  const open = pdfHead(s1.questionnaire, s1.form, gaps, 'https://fragebogen.example/');
  expect(open.status).toMatch(
    /^Noch nicht vollständig\. Als Nächstes ist dran: Beschäftigte Person\. Noch offen: Ein erforderlicher Teil fehlt noch\./,
  );
  expect(open.next).toContain('(Adresse unten)');
  expect(pdfHead(s1.questionnaire, s1.form, [], undefined)).toEqual({
    status: 'Vollständig: alle erforderlichen Teile liegen vor und sind verknüpft.',
    next: 'Arbeitgeber: Diese PDF geht an: Lohnabrechnende Stelle.',
  });
});

function never(): never {
  throw new Error('no recipient');
}
