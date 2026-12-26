// Two halves of one case that were begun as two questionnaires (audit 2026-12-26). The app proposes the
// pair only when every match key agrees; a second first name, a typing error or an older version of the
// form kept them apart with nothing but „Es fehlt noch: …“ on both cards. Now each card names the
// questionnaires that hold its missing part, and a human may join them. Real forms, invented people.
import { registryOf, type RegisteredForm } from '../../src/logic/formRegistry';
import { joinOffers } from '../../src/logic/joining';
import {
  addToInbox,
  completeText,
  decide,
  describeDecision,
  EMPTY_INBOX,
  mergeInbox,
  withdraw,
  type Inbox,
} from '../../src/logic/kanzlei';
import { MERGE_NOTE_MESSAGES } from '../../src/logic/merge';
import type { MergeDecision } from '../../src/logic/model';
import { latestSealed } from '../../src/logic/questionnaire';
import {
  acknowledge,
  enterRole,
  seal,
  sessionFromFile,
  startNewVersion,
  stepsFor,
} from '../../src/logic/session';
import { buildStartPoint, type StartPart } from '../../src/logic/startPoints';
import { formatLocalDateTime } from '../../src/logic/time';
import { formVersion, registeredFrom } from '../support/formFiles';
import { note } from '../support/sample';

const NO_FORMS = registryOf([]);
const at = (minute: number) => ({
  local: `2026-11-03T10:${String(minute).padStart(2, '0')}:00.000+01:00`,
  utc: `2026-11-03T09:${String(minute).padStart(2, '0')}:00.000Z`,
});

let count = 0;
beforeEach(() => {
  count = 0;
});
const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

interface Half {
  name: string;
  form: RegisteredForm;
  parts: StartPart[];
}
const questionnaireOf = ({ name, form, parts }: Half, n: number) => {
  const built = buildStartPoint(
    { id: 'halb', title: name, form: form.definition.id, parts, open: 'overview' },
    form,
    {
      questionnaireId: idOf(n),
      nonce: () => String(n).padStart(32, '0'),
      now: at(n % 60),
      systemNote: note(at(n % 60).local, at(n % 60).utc, ['keyboard']),
    },
  );
  if (!built.ok) throw new Error(built.problems.join('\n'));
  return built.session.questionnaire;
};
const withHalf = (inbox: Inbox, half: Half): Inbox => {
  count += 1;
  return addToInbox(inbox, {
    name: half.name,
    fileSha256: String(count).padStart(64, '0'),
    questionnaire: questionnaireOf(half, count),
    form: half.form,
    origin: 'published',
    received: { ...at(50), timeZone: 'Europe/Berlin' },
  }).inbox;
};
const inboxOf = (...halves: Half[]) => halves.reduce(withHalf, EMPTY_INBOX);
const offersOf = (inbox: Inbox) => {
  const merged = mergeInbox(inbox, NO_FORMS);
  return { merged, offers: joinOffers(merged, inbox, inboxForms(inbox)) };
};
const inboxForms = (inbox: Inbox) => registryOf(inbox.files.map((file) => file.form));

const SOFORT = formVersion('sofortmeldung', '1.2.0');
const person = (familienname: string, vorname: string, form = SOFORT): Half => ({
  name: `Person_${familienname}_${vorname}.pdf`.replace(/ /g, '_'),
  form,
  parts: [
    {
      role: 'person',
      answers: {
        familienname,
        vorname,
        namensbestandteile: false,
        geburtsnameWieFamilienname: true,
        geburtsdatum: '17.05.1990',
        geborenInDeutschland: true,
        geburtsort: 'Musterstadt',
        geschlecht: 'weiblich',
        deutscheStaatsangehoerigkeit: true,
        anschriftAusland: false,
        strassenname: 'Musterweg',
        hausnummer: '1',
        postleitzahl: '12345',
        wohnort: 'Musterstadt',
      },
      seal: { typed: `${vorname} ${familienname}` },
    },
  ],
});
const employer = (agFamilienname: string, agVorname: string, form = SOFORT): Half => ({
  name: `Firma_${agFamilienname}_${agVorname}.pdf`.replace(/ /g, '_'),
  form,
  parts: [
    {
      role: 'arbeitgeber',
      answers: {
        agFirma: 'Beispiel Bau GmbH',
        agBetriebsnummer: '12345671',
        agBranche: 'bau',
        agFamilienname,
        agVorname,
        agBeschaeftigungsbeginn: '02.11.2026',
      },
      seal: 'unsigned',
    },
  ],
});

const SEPA = formVersion('sepa-mandat', '1.3.0');
const kanzlei = (mandantName: string): Half => ({
  name: 'Mandat_Kanzlei.pdf',
  form: SEPA,
  parts: [
    {
      role: 'kanzlei',
      answers: {
        glaeubigerName: 'Musterkanzlei Beispiel',
        glaeubigerStrasse: 'Beispielweg 1',
        glaeubigerPlzOrt: '12345 Musterstadt',
        glaeubigerLand: 'Deutschland',
        glaeubigerId: 'DE98ZZZ09999999999',
        mandantennummer: '10001',
        mandantName,
        mandatsreferenz: '100010000001',
      },
      seal: 'unsigned',
    },
  ],
});
const holder = (vertragMit: string): Half => ({
  name: 'Mandat_Kontoinhaber.pdf',
  form: SEPA,
  parts: [
    {
      role: 'kontoinhaber',
      answers: {
        zahlungsempfaenger: 'Musterkanzlei Beispiel',
        zahlungsempfaengerGlaeubigerId: 'DE98ZZZ09999999999',
        vertragMit,
        mandatKontoinhaberArt: 'identisch',
        mandatZahlungsart: 'wiederkehrend',
        weitereKontoinhaber: false,
        anschriftAusland: false,
        kontoinhaberStrasse: 'Musterstraße 5',
        postleitzahl: '12345',
        kontoinhaberOrt: 'Musterstadt',
        iban: 'DE89 3704 0044 0532 0130 00',
        unterzeichnerName: 'Erika Musterfrau',
        unterschriftOrt: 'Musterstadt',
        unterschriftDatum: '02.11.2026',
      },
      seal: { typed: 'Erika Musterfrau' },
    },
  ],
});

const roleName = (role: string, form = SOFORT) =>
  form.definition.roles.find(({ id }) => id === role)?.label;

describe('questionnaires that hold a missing part', () => {
  it('names one whose first names differ, and joins it by hand, with the difference named after', () => {
    let inbox = inboxOf(person('Musterfrau', 'Erika Maria'), employer('Musterfrau', 'Erika'));
    const { merged, offers } = offersOf(inbox);
    expect(merged.proposals).toEqual([]);
    expect(offers.get(idOf(1))).toEqual({
      near: [
        {
          questionnaireId: idOf(2),
          who: 'Musterfrau, Erika',
          parts: [roleName('arbeitgeber')],
          files: ['Firma_Musterfrau_Erika.pdf'],
          agreeing: ['Familienname'],
          differing: ['Vornamen verschieden: Erika Maria / Erika'],
        },
      ],
      others: [],
      more: 0,
    });
    // The other card sees it the other way round, its own answer first.
    expect(offers.get(idOf(2))?.near).toEqual([
      expect.objectContaining({
        questionnaireId: idOf(1),
        who: 'Musterfrau, Erika Maria',
        parts: [roleName('person')],
        differing: ['Vornamen verschieden: Erika / Erika Maria'],
      }),
    ]);

    const link: MergeDecision = { kind: 'link', questionnaireIds: [idOf(1), idOf(2)] };
    inbox = decide(inbox, link);
    const joined = offersOf(inbox);
    expect(joined.offers.size).toBe(0);
    const [group, ...others] = joined.merged.groups;
    expect(others).toEqual([]);
    expect(Object.keys(group?.questionnaire?.parts ?? {}).sort()).toEqual([
      'arbeitgeber',
      'person',
    ]);
    expect(group?.contradictions).toHaveLength(1);
    // Taken back, both stand apart and are named again.
    expect(offersOf(withdraw(inbox, link)).offers.size).toBe(2);
  });

  it('names one whose family name was misspelt', () => {
    const { offers } = offersOf(inboxOf(person('Nowak', 'Marek'), employer('Novak', 'Marek')));
    expect(offers.get(idOf(1))?.near).toEqual([
      expect.objectContaining({
        agreeing: ['Vornamen'],
        differing: ['Familienname verschieden: Nowak / Novak'],
      }),
    ]);
  });

  it('keeps those without any agreement apart from the others, sorted by name', () => {
    const { offers } = offersOf(
      inboxOf(
        person('Musterfrau', 'Erika'),
        employer('Zander', 'Paul'),
        employer('Musterfrau', 'Erika Maria'),
        employer('Nowak', 'Marek'),
        person('Musterfrau', 'Lena'),
      ),
    );
    const offer = offers.get(idOf(1));
    expect(offer?.near.map((c) => c.who)).toEqual(['Musterfrau, Erika Maria']);
    expect(offer?.others.map((c) => c.who)).toEqual(['Nowak, Marek', 'Zander, Paul']);
    expect(offer?.others[0]).toMatchObject({
      agreeing: [],
      differing: [
        'Familienname verschieden: Musterfrau / Nowak',
        'Vornamen verschieden: Erika / Marek',
      ],
    });
  });

  it('does not name a pair again that the app proposes', () => {
    const { merged, offers } = offersOf(
      inboxOf(
        person('Musterfrau', 'Erika'),
        employer('Musterfrau', 'Erika'),
        employer('Musterfrau', 'Erika Maria'),
      ),
    );
    expect(merged.proposals.map((p) => p.questionnaireIds)).toEqual([[idOf(1), idOf(2)]]);
    expect(offers.get(idOf(1))?.near.map((c) => c.questionnaireId)).toEqual([idOf(3)]);
    expect(offers.has(idOf(2))).toBe(false);
  });

  it('names nothing for a complete questionnaire, two of one role or another form', () => {
    const complete: Half = {
      ...person('Musterfrau', 'Erika'),
      name: 'komplett.pdf',
      parts: [...employer('Musterfrau', 'Erika').parts, ...person('Musterfrau', 'Erika').parts],
    };
    const { merged, offers } = offersOf(
      inboxOf(
        complete,
        person('Musterfrau', 'Erika'),
        person('Musterfrau', 'Lena'),
        kanzlei('Erika Musterfrau'),
      ),
    );
    expect(merged.groups).toHaveLength(4);
    expect(offers.size).toBe(0);
  });

  // The Kanzlei only prefills the mandate: its part is never missing, so only its own card asks.
  it('names the mandate the holder began alone on the card of the Kanzlei', () => {
    const { offers } = offersOf(
      inboxOf(kanzlei('Musterfrau GmbH'), holder('Erika Musterfrau'), kanzlei('Max Mustermann')),
    );
    expect([...offers.keys()].sort()).toEqual([idOf(1), idOf(3)]);
    expect(offers.get(idOf(1))).toMatchObject({
      near: [],
      others: [
        {
          questionnaireId: idOf(2),
          who: 'Erika Musterfrau',
          differing: ['Vertrag mit verschieden: Musterfrau GmbH / Erika Musterfrau'],
        },
      ],
    });
  });
});

describe('two halves in different versions of the form', () => {
  const OLD = formVersion('sofortmeldung', '1.1.0');

  it('says why they cannot be joined and what to do, also where every name agrees', () => {
    const { merged, offers } = offersOf(
      inboxOf(person('Musterfrau', 'Erika', OLD), employer('Musterfrau', 'Erika')),
    );
    expect(merged.proposals).toEqual([]);
    const [candidate, ...others] = offers.get(idOf(1))?.near ?? [];
    expect(others).toEqual([]);
    expect(candidate?.agreeing).toEqual(['Familienname', 'Vornamen']);
    expect(candidate?.obstacle).toBe(
      'Die beiden Teile wurden mit verschiedenen Fassungen des Formulars (hier 1.1.0, dort 1.2.0) ausgefüllt und lassen sich deshalb nicht zusammenführen. Einer davon muss neu ausgefüllt werden: Geben Sie dazu die Datei mit dem anderen Teil weiter; darin wird der fehlende Teil ausgefüllt.',
    );
    expect(offers.get(idOf(2))?.near[0]?.obstacle).toContain('(hier 1.2.0, dort 1.1.0)');
  });

  it('stays silent where no name agrees', () => {
    const { offers } = offersOf(
      inboxOf(person('Musterfrau', 'Erika', OLD), employer('Nowak', 'Marek')),
    );
    expect(offers.size).toBe(0);
  });
});

describe('files with too much in them', () => {
  it('names at most 50 questionnaires, the closest first, and how many more there are', () => {
    const { offers } = offersOf(
      inboxOf(
        person('Musterfrau', 'Erika'),
        ...Array.from({ length: 60 }, (_, i) => employer('Beispiel', `Anna ${String(i)}`)),
        employer('Musterfrau', 'Erika Maria'),
      ),
    );
    const offer = offers.get(idOf(1));
    expect(offer?.near).toHaveLength(1);
    expect(offer?.others).toHaveLength(49);
    expect(offer?.more).toBe(11);
  });

  it('cuts names, labels and the number of match keys', () => {
    // A form of its own, as a crafted file describes it: 40 match keys with huge labels.
    const raw = structuredClone(SOFORT.definition) as unknown as {
      version: string;
      matchKeys: { label: string; fields: Record<string, string> }[];
    };
    raw.version = '1.2.9';
    raw.matchKeys = Array.from({ length: 40 }, (_, i) => ({
      label: `${'L'.repeat(900)}${String(i)}`,
      fields: { person: 'vorname', arbeitgeber: 'agFirma' },
    }));
    const form = registeredFrom(raw);
    const firm = employer('Musterfrau', 'Erika', form);
    const [part] = firm.parts;
    if (!part) throw new Error('no part');
    const named: Half = {
      ...firm,
      parts: [{ ...part, answers: { ...part.answers, agFirma: 'F'.repeat(200) } }],
    };
    const { offers } = offersOf(inboxOf(person('Musterfrau', 'Erika', form), named));
    const candidate = offers.get(idOf(1))?.others[0];
    expect(candidate?.differing).toHaveLength(6);
    expect(candidate?.differing.at(-1)).toBe('… und 35 weitere');
    for (const line of [candidate?.who ?? '', ...(candidate?.differing ?? [])]) {
      expect(line.length).toBeLessThan(600);
    }
  });
});

describe('the Kanzlei reads what is in force', () => {
  it('a choice whose version was signed anew since names the newer one', () => {
    const base = questionnaireOf(
      {
        ...person('Musterfrau', 'Erika'),
        parts: [...employer('Musterfrau', 'Erika').parts, ...person('Musterfrau', 'Erika').parts],
      },
      1,
    );
    const chosen = latestSealed(base, 'person')?.seal;
    if (!chosen) throw new Error('no seal');
    // The person signs again over the chosen version.
    const opened = startNewVersion(
      sessionFromFile(
        { questionnaire: base, form: SOFORT, origin: 'published' },
        { ...at(30), source: 'file' },
      ),
      'person',
    );
    const entered = opened.ok ? enterRole(opened.session, 'person') : opened;
    if (!entered.ok) throw new Error(entered.message);
    const confirmed = stepsFor(entered.session).reduce(
      (s, step) => (step.kind === 'notice' ? acknowledge(s, step.infoBlockId, true) : s),
      entered.session,
    );
    const again = seal(confirmed, {
      nonce: '9'.repeat(32),
      systemNote: note(at(40).local, at(40).utc, ['keyboard']),
      signature: { method: 'typed', name: 'Erika Musterfrau' },
      now: at(40),
    });
    if (!again.ok) throw new Error(again.message);

    const file = (questionnaire: typeof base, name: string, digit: string) => ({
      name,
      fileSha256: digit.repeat(64),
      questionnaire,
      form: SOFORT,
      origin: 'published' as const,
      received: { ...at(50), timeZone: 'Europe/Berlin' },
    });
    const decision: MergeDecision = {
      kind: 'chooseVersion',
      questionnaireId: base.questionnaireId,
      role: 'person',
      contentHash: chosen.contentHash,
    };
    const read = (...files: ReturnType<typeof file>[]) => {
      const inbox = files.reduce((box, f) => addToInbox(box, f).inbox, EMPTY_INBOX);
      const [group] = mergeInbox({ ...inbox, decisions: [decision] }, NO_FORMS).groups;
      if (!group) throw new Error('no group');
      return { group, text: describeDecision(decision, SOFORT.definition, inbox, group) };
    };
    const first = file(base, 'eins.pdf', '1');
    const role = roleName('person');
    const signed = formatLocalDateTime(at(1).local);
    expect(read(first).text).toBe(`${role}: Es gilt die Fassung vom ${signed} (aus eins.pdf).`);

    const both = read(first, file(again.session.questionnaire, 'zwei.pdf', '2'));
    expect(both.group.notes.map((n) => MERGE_NOTE_MESSAGES[n.code])).toContain(
      'Eine neuere Fassung wurde abgeschlossen; sie ersetzt die ältere.',
    );
    expect(both.text).toBe(
      `${role}: Ausgewählt ist die Fassung vom ${signed} (aus eins.pdf, zwei.pdf); inzwischen gilt die darauf aufbauende Fassung vom ${formatLocalDateTime(at(40).local)}.`,
    );
  });

  // Both parts name the first workplace in version 1.0.0; the hint about the difference stood right
  // above „Vollständig und ohne Widersprüche.“.
  it('„ohne Widersprüche“ only where the parts agree: another first workplace in the Dienstwagen', () => {
    const form = formVersion('dienstwagen', '1.0.0');
    const closing = (anschrift: string) => {
      const inbox = inboxOf({
        name: 'Dienstwagen.pdf',
        form,
        parts: [
          {
            role: 'person',
            answers: {
              familienname: 'Musterfrau',
              vorname: 'Erika',
              fahrtenErlaubt: true,
              fahrtenWohnung: true,
              wohnungMeldeanschrift: true,
              ersteTaetigkeitsstaette: anschrift,
              entfernungKm: '23',
            },
            seal: { typed: 'Erika Musterfrau' },
          },
          {
            role: 'arbeitgeber',
            answers: {
              agFirma: 'Beispiel Bau GmbH',
              agFamilienname: 'Musterfrau',
              agVorname: 'Erika',
              agKennzeichen: 'KA-B 1234',
              agFahrzeug: 'Beispielmarke Modell E',
              agErstzulassung: '01.03.2026',
              agListenpreis: '48.900',
              agSonderausstattung: '2.100',
              agAntrieb: 'elektro',
              agAnschaffung: '01.03.2026',
              agErstUeberlassung: '01.04.2026',
              agUeberlassenAb: '01.04.2026',
              agAngabenAb: '01.04.2026',
              agPrivatnutzung: true,
              agErsteTaetigkeitsstaette: 'ja',
              agErsteTaetigkeitsstaetteAnschrift: 'Musterstraße 1, 12345 Musterstadt',
              agFahrtenWohnung: true,
              agPauschal15: false,
              agSonderfaelle: ['keine'],
            },
            seal: { typed: 'Jürgen Beispiel' },
          },
        ],
      });
      const [group] = mergeInbox(inbox, NO_FORMS).groups;
      if (!group) throw new Error('no group');
      expect(group.gaps).toEqual([]);
      expect(group.contradictions).toEqual([]);
      return { hints: group.hints.map((hint) => hint.id), text: completeText(group)?.text };
    };
    expect(closing('Musterstraße 1, 12345 Musterstadt').text).toBe(
      'Vollständig und ohne Widersprüche.',
    );
    const other = closing('Beispielallee 9, 12345 Musterstadt');
    expect(other.hints).toContain('fromRole:ersteTaetigkeitsstaette');
    expect(other.text).toBe('Vollständig. Bitte noch die Prüfhinweise klären.');
  });
});
