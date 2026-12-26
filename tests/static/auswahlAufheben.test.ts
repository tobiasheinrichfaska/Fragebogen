// The entries of the link screen (MasterDataLinkForm.tsx): when „Aus dem Link nehmen“ (before 2026-12-26
// „Auswahl aufheben“) is offered, what each entry says about its place in the link, and the questions
// added for one form (Tobias 2026-12-26: „Wie kann ich Einträge, die einen Standard haben, im
// Stammdatenlink auslassen?“).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  catalogEntries,
  masterDataCatalog,
  presettableEntries,
  type MasterDataEntry,
} from '../../src/logic/masterDataCatalog';
import { holdsEntry } from '../../src/ui/fieldKinds';
import { EntryInput, SingleAnswers } from '../../src/ui/MasterDataLinkForm';
import { formVersion } from '../support/formFiles';

const form = formVersion('personalfragebogen', '1.4.0');
const noop = () => undefined;
const text = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, '|')
    .replace(/\|+/g, '|')
    .replace(/&quot;/g, '"');
const entryOf = (entries: readonly MasterDataEntry[], id: string): MasterDataEntry => {
  const entry = entries.find(({ field }) => field.id === id);
  if (!entry) throw new Error(`no entry for ${id}`);
  return entry;
};

describe('holdsEntry („Aus dem Link nehmen“)', () => {
  it('counts a chosen answer and a typed one', () => {
    expect(holdsEntry('ja')).toBe(true);
    expect(holdsEntry(false)).toBe(true);
    expect(holdsEntry('Beispiel GmbH')).toBe(true);
  });
  it('counts nothing, an emptied box and an emptied multiple choice as not held', () => {
    expect(holdsEntry(null)).toBe(false);
    expect(holdsEntry('')).toBe(false);
    expect(holdsEntry('  ')).toBe(false);
    expect(holdsEntry([])).toBe(false);
  });
  it('counts a multiple choice with entries as held', () => {
    expect(holdsEntry(['a'])).toBe(true);
  });
});

describe('what an entry says about its place in the link', () => {
  const entries = catalogEntries(masterDataCatalog([form]));
  const shown = (id: string, raw: unknown, error?: string) =>
    text(
      renderToStaticMarkup(
        createElement(EntryInput, { entry: entryOf(entries, id), raw, error, onChange: noop }),
      ),
    );

  it('names the preselection of the form that holds without it', () => {
    expect(shown('agSozialkasse', null)).toContain(
      'Nicht im Link – wird im Fragebogen gefragt, vorbelegt mit „Nein“.',
    );
    expect(shown('agSozialkasse', null)).not.toContain('Aus dem Link nehmen');
  });

  it('says that a question without one is asked', () => {
    expect(shown('agFirma', '')).toContain('Nicht im Link – wird im Fragebogen gefragt.');
    expect(shown('agBesteuerung', null)).toContain(
      'Nicht im Link – wird im Fragebogen gefragt, falls die Frage dort vorkommt.',
    );
  });

  it('says that it is in the link and how to take it out, a typed one too', () => {
    for (const markup of [shown('agSozialkasse', false), shown('agFirma', 'Beispiel GmbH')]) {
      expect(markup).toContain('Kommt in den Link. |Aus dem Link nehmen|');
      expect(markup).not.toContain('Nicht im Link');
    }
  });

  it('leaves the word to the message of a refused one', () => {
    const markup = shown('agBetriebsnummer', '12', 'Bitte 8 Ziffern.');
    expect(markup).toContain('Bitte 8 Ziffern.');
    expect(markup).not.toContain('Kommt in den Link');
    expect(markup).not.toContain('Nicht im Link');
  });
});

describe('„Weitere Angaben vorbelegen“', () => {
  const entries = presettableEntries(form.definition);
  const shown = (inputs: Record<string, unknown>, among = entries) =>
    renderToStaticMarkup(
      createElement(SingleAnswers, {
        form: form.definition,
        entries: among,
        inputs,
        errors: new Map(),
        onChange: noop,
      }),
    );

  it('names the part it speaks of and warns of the data of single persons', () => {
    const markup = text(shown({}));
    expect(markup).toContain('andere Fragen aus dem Teil „Arbeitgeber“');
    expect(markup).toContain('Bitte keine Daten einzelner Personen');
    expect(markup).toContain('|Frage hinzufügen|');
    expect(markup).not.toContain('Frage entfernen');
  });

  it('shows an added question like the other entries, with its own way out', () => {
    const markup = shown({ 'feld.agBefristet': true, 'feld.agBefristetBis': '' });
    expect(text(markup)).toContain('|Ist das Arbeitsverhältnis befristet?|');
    expect(text(markup)).toContain('Kommt in den Link. |Frage entfernen|');
    expect(text(markup)).toContain('falls die Frage dort vorkommt. |Frage entfernen|');
    expect(text(markup)).not.toContain('Aus dem Link nehmen');
    expect(text(markup)).toContain('|Weitere Frage hinzufügen|');
    // Read out with the button: which question goes.
    expect(markup).toContain('aria-describedby="master-feld.agBefristet-label"');
    expect(markup).toContain('id="master-feld.agBefristet-label"');
  });

  it('offers no list once every question is added', () => {
    const one = entries.slice(0, 1);
    expect(shown({}, one)).toContain('master-more-search');
    expect(shown({ [one[0]?.key ?? '']: null }, one)).not.toContain('master-more-search');
  });
});
