// What a role that only prefills writes for the others after they signed (audit of December 2026,
// finding F3.2): the Kanzlei's restrictions in the Zustimmung are part of what the client consents
// to, but the client who signed first, or over an older version, never saw them. The Kanzlei gets a
// check hint — nothing is blocked, no seal changes. Fictitious data.
import { hintLine, checkHints } from '../../src/logic/hints';
import { verifyQuestionnaire } from '../../src/logic/verify';
import { completenessGaps } from '../../src/logic/requirements';
import type { RegisteredForm } from '../../src/logic/formRegistry';
import {
  acknowledge,
  answer,
  enterRole,
  seal,
  startNewVersion,
  startSession,
  stepsFor,
  type Session,
  type SessionResult,
} from '../../src/logic/session';
import { formVersion } from '../support/formFiles';
import { note, QUESTIONNAIRE_ID } from '../support/sample';

type Values = Record<string, unknown>;
const HINT = 'prefilledLater:einschraenkungenKanzlei';
const RESTRICTION = 'Die Anlage KAP reichen wir noch nicht ein.';

const must = (result: SessionResult): Session => {
  if (!result.ok) throw new Error(`${result.message} ${result.detail.join(', ')}`);
  return result.session;
};
const at = (minute: number) => ({
  local: `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000+01:00`,
  utc: `2026-12-01T09:${String(minute).padStart(2, '0')}:00.000Z`,
});

/** One station after the other: enters the role (or its next version), answers and seals. */
function station(s: Session, role: string, minute: number, values: Values, name?: string): Session {
  const known = s.questionnaire.parts[role]?.length ?? 0;
  let next = must(known > 0 ? startNewVersion(s, role) : enterRole(s, role));
  for (const [id, raw] of Object.entries(values)) next = must(answer(next, id, raw));
  for (const step of stepsFor(next)) {
    if (step.kind === 'notice') next = acknowledge(next, step.infoBlockId, true);
  }
  const time = at(minute);
  return must(
    seal(next, {
      nonce: `${minute}`.padStart(2, '0').repeat(16),
      systemNote: note(time.local, time.utc),
      ...(name === undefined ? {} : { signature: { method: 'typed' as const, name } }),
      now: time,
    }),
  );
}

const RETURNS = {
  mandantName: 'Erika Musterfrau',
  vorlageDatum: '28.10.2026',
  erklaerungen: ['est'],
  veranlagung: 'zusammen',
  ehegatteNameKanzlei: 'Max Mustermann',
};
const signedBy = (name: string) => ({ unterzeichnerName: name });
const later = (s: Session, form: RegisteredForm) =>
  checkHints(s.questionnaire, form.definition).filter((hint) =>
    hint.id.startsWith('prefilledLater:'),
  );

const VERSIONS = ['1.0.0', '1.1.0', '1.2.0'];
describe.each(VERSIONS)('Zustimmung %s: restrictions the signer never saw', (version) => {
  const form = formVersion('steuerfreigabe', version);
  const start = startSession(form, QUESTIONNAIRE_ID);
  const client = (s: Session, minute: number, values: Values = {}) =>
    station(s, 'mandant', minute, { ...signedBy('Erika Musterfrau'), ...values }, 'Erika');
  const spouse = (s: Session, minute: number) =>
    station(s, 'ehegatte', minute, { ehegatteName: 'Max Mustermann' }, 'Max Mustermann');

  it('says nothing when both saw them', () => {
    const kanzlei = station(start, 'kanzlei', 1, {
      ...RETURNS,
      einschraenkungenKanzlei: RESTRICTION,
    });
    expect(later(spouse(client(kanzlei, 2), 3), form)).toEqual([]);
  });

  it('names a restriction added after client and spouse signed, and one that was taken out', () => {
    const signed = spouse(client(station(start, 'kanzlei', 1, RETURNS), 2), 3);
    const added = station(signed, 'kanzlei', 4, { einschraenkungenKanzlei: RESTRICTION });
    const [hint, ...more] = later(added, form);
    expect(more).toEqual([]);
    expect(hint?.id).toBe(HINT);
    const line = hint ? hintLine(hint) : '';
    expect(line).toContain('Einschränkungen der Kanzlei');
    expect(line).toContain(RESTRICTION);
    expect(line).toContain('„Mandant / Steuerpflichtiger“ stand dort nichts.');
    expect(line).toContain('„Ehegatte / Lebenspartner“ stand dort nichts.');
    expect(line).toContain('neu unterschreiben');
    // Only a hint: the questionnaire stays complete, the seals stay as they are.
    expect(completenessGaps(added.questionnaire, form)).toEqual(
      completenessGaps(signed.questionnaire, form),
    );
    expect(verifyQuestionnaire(added.questionnaire).findings).toEqual([]);

    // The client signs again and has seen it; the spouse has not.
    const again = client(added, 5);
    expect(later(again, form).map(hintLine).join()).not.toContain('Mandant / Steuerpflichtiger');
    expect(later(again, form).map(hintLine).join()).toContain('Ehegatte / Lebenspartner');
    const both = spouse(again, 6);
    expect(later(both, form)).toEqual([]);

    const emptied = station(both, 'kanzlei', 7, { einschraenkungenKanzlei: null });
    const removed = later(emptied, form).map(hintLine).join();
    expect(removed).toContain('jetzt leer');
    expect(removed).toContain(RESTRICTION);
  });

  it('says nothing about a new version that leaves the restriction as it was', () => {
    const kanzlei = station(start, 'kanzlei', 1, {
      ...RETURNS,
      einschraenkungenKanzlei: RESTRICTION,
    });
    const signed = spouse(client(kanzlei, 2), 3);
    expect(later(station(signed, 'kanzlei', 4, {}), form)).toEqual([]);
  });

  it('names it when the client signed before the Kanzlei had a part', () => {
    const alone = client(start, 1, {
      zustimmungMandant: 'Erika Musterfrau',
      zustimmungSchreibenVom: '28.10.2026',
      zustimmungErklaerungen: ['ust'],
      ...(version === '1.0.0' ? {} : { zustimmungUstAnzahl: 'eine' }),
    });
    const same = {
      mandantName: 'Erika Musterfrau',
      vorlageDatum: '28.10.2026',
      erklaerungen: ['ust'],
      ...(version === '1.0.0' ? {} : { ustAnzahl: 'eine' }),
    };
    expect(later(station(alone, 'kanzlei', 2, same), form)).toEqual([]);
    const restricted = station(alone, 'kanzlei', 2, {
      ...same,
      einschraenkungenKanzlei: RESTRICTION,
    });
    expect(completenessGaps(restricted.questionnaire, form)).toEqual([]);
    const hints = later(restricted, form);
    expect(hints.map((hint) => hint.id)).toEqual([HINT]);
    expect(hints.map(hintLine).join()).toContain(RESTRICTION);
  });

  it('waits for the seal: a draft of the Kanzlei says nothing yet', () => {
    const signed = client(station(start, 'kanzlei', 1, RETURNS), 2);
    const draft = must(startNewVersion(signed, 'kanzlei'));
    const typed = must(answer(draft, 'einschraenkungenKanzlei', RESTRICTION));
    expect(later(typed, form)).toEqual([]);
  });
});

// Audit 2026-12-25: a crafted file names a long text once per signer and field; both are limited.
it('cuts and counts the texts of a crafted form', () => {
  const form = formVersion('steuerfreigabe', '1.2.0');
  const start = station(startSession(form, QUESTIONNAIRE_ID), 'kanzlei', 1, RETURNS);
  const signed = station(start, 'mandant', 2, signedBy('Erika Musterfrau'), 'Erika');
  const { questionnaire } = station(signed, 'kanzlei', 3, {});
  const [section] = form.definition.sections;
  const template = form.definition.sections
    .flatMap((candidate) => candidate.fields)
    .find((field) => field.id === 'einschraenkungenKanzlei');
  const newest = questionnaire.parts.kanzlei?.at(-1);
  if (!section || !template || !newest) throw new Error('no part');
  const fields = Array.from({ length: 300 }, (_, i) => ({ ...template, id: `f${i}` }));
  newest.data = Object.fromEntries(fields.map(({ id }) => [id, 'x'.repeat(5000)]));
  const large = { ...form.definition, sections: [{ ...section, fields }], checkHints: [] };
  const hints = checkHints(questionnaire, large);
  expect(hints).toHaveLength(21);
  expect(hints.at(-1)?.message).toBe(
    'Weitere Prüfhinweise dieser Art, hier nicht einzeln genannt: 280.',
  );
  expect(hints.map(hintLine).join('').length).toBeLessThan(50_000);
});

// Agreed (Tobias 2026-11-05): the SEPA-Mandat is complete with or without the Mandatsreferenz, which the
// Kanzlei may add later; the creditor's address is no message to the account holder either.
describe('SEPA-Mandat: data the Kanzlei adds later is no such text', () => {
  it.each(['1.1.0', '1.2.0', '1.3.0'])(
    '%s has no free text of the Kanzlei for the holder',
    (version) => {
      const { sections, roles } = formVersion('sepa-mandat', version).definition;
      expect(roles.find((role) => role.id === 'kanzlei')?.prefills).toBe(true);
      const texts = sections
        .flatMap((section) => section.fields)
        .filter((field) => field.role === 'kanzlei' && field.multiline === true);
      expect(texts).toEqual([]);
    },
  );
});
