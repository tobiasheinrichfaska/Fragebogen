// Personalfragebogen 1.7.0 (Tobias 2026-12-27: „Prüfe: erfüllt der Fragebogen das Nachweisgesetz?“ – it
// does not and says so; „1 ok“: a hint with the deadlines when no contract is ticked). Which answers
// bring which hint: tests/faelle/personalfragebogen/arbeitsvertrag-nachweis.json.
import { fillingHints, hintFields } from '../../src/logic/hints';
import { answer, enterRole, startSession, type Session } from '../../src/logic/session';
import { formVersion } from '../support/formFiles';
import { QUESTIONNAIRE_ID } from '../support/sample';

const before = formVersion('personalfragebogen', '1.6.0').definition;
const form = formVersion('personalfragebogen', '1.7.0');
const now = form.definition;
const NEW = [
  'arbeitsvertragFehlt',
  'praktikumsvertragFehlt',
  'ausbildungsvertragFehlt',
  'aenderungNichtNachgewiesen',
];

describe('Personalfragebogen 1.7.0', () => {
  it('differs from 1.6.0 only by the hints about a missing contract', () => {
    const own = (now.checkHints ?? []).filter((hint) => NEW.includes(hint.id));
    expect(own.map((hint) => hint.id)).toEqual(NEW);
    expect(now).toEqual({
      ...before,
      version: '1.7.0',
      revised: now.revised,
      checkHints: [...(before.checkHints ?? []), ...own],
    });
  });

  it('says in every one that this questionnaire replaces no contract, with the law', () => {
    for (const hint of (now.checkHints ?? []).filter(({ id }) => NEW.includes(id))) {
      expect(hint.message).toMatch(/dieser Fragebogen ersetzt (ihn|das) nicht/);
      expect(hint.source).toMatch(/NachwG|BBiG/);
      expect(hintFields(hint)).toContain('agUnterlagen');
    }
  });

  // The employer, who has to act, reads it right after the list of papers.
  it('tells the employer after the list of papers, not before', () => {
    const entered = enterRole(startSession(form, QUESTIONNAIRE_ID), 'arbeitgeber');
    if (!entered.ok) throw new Error(entered.message);
    const give = (session: Session, field: string, input: unknown) => {
      const result = answer(session, field, input);
      if (!result.ok) throw new Error(`${field}: ${result.message}`);
      return result;
    };
    const kind = give(entered.session, 'agBeschaeftigungsart', 'minijob');
    const said = (result: { warnings: readonly string[] }) =>
      result.warnings.filter((text) => text.includes('Arbeitsvertrag'));
    expect(said(kind)).toEqual([]);
    // „Weiter“ without a tick: also then.
    expect(said(give(kind.session, 'agUnterlagen', []))).toHaveLength(1);
    const papers = give(kind.session, 'agUnterlagen', ['steuerId']);
    expect(said(papers)).toHaveLength(1);
    const ticked = give(papers.session, 'agUnterlagen', ['steuerId', 'arbeitsvertrag']);
    expect(said(ticked)).toEqual([]);
    const ids = fillingHints(ticked.session.questionnaire, now, 'arbeitgeber').map((h) => h.id);
    expect(ids.filter((id) => NEW.includes(id))).toEqual([]);
  });
});
