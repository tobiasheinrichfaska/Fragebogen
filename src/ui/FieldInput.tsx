// One input per field type. Text-like fields keep the typed text locally and hand it over on
// "Weiter" (normalising every keystroke would fight the person); choices answer immediately.
import type { ChangeEvent } from 'react';
import type { PartData } from '../logic/form';
import type {
  ChoiceOption,
  FieldDefinition,
  FieldType,
  FieldValue,
  FormDefinition,
} from '../logic/model';
import { excessLength, stepHalfSteps } from '../logic/normalize';
import { caretAfterTyping, TYPED_MASKS, typedText } from '../logic/typing';
import { ISSUE_MESSAGES } from '../logic/issues';
import {
  listOptionFor,
  listValidityOf,
  optionsOf,
  searchWordsOf,
  REFERENCE_LISTS,
  suggestionsOf,
  validityNote,
} from '../logic/options';
import { CalendarInput } from './CalendarInput';
import { DateEntry } from './DateEntry';
import { showAboveButtons } from './focus';
import { errorLink, INPUT_MODE, isTextLike, suggestionOptions } from './fieldKinds';
import { RadioButtons } from './RadioButtons';
import { SearchSelect, type SearchOption } from './SearchSelect';

// Dates and months show their mask instead (logic/typing.ts); it stays the placeholder for screen readers.
const PLACEHOLDER: Partial<Record<FieldType, string>> = {
  ...TYPED_MASKS,
  money: '0,00',
  iban: 'DE00 0000 0000 0000 0000 00',
};

function numberPlaceholder(field: FieldDefinition): string {
  const decimals = field.decimals ?? 0;
  return decimals === 0 ? '0' : `0,${'0'.repeat(decimals)}`;
}

/**
 * Puts the text with its groups or dots into the input at once, with the cursor where it was; set by React
 * afterwards, the text would throw the cursor to its end (audit 2026-12-23).
 */
function keepCaret(
  type: FieldType,
  event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  shown: string,
) {
  const input = event.target;
  const typed = input.value;
  const { inputType } = event.nativeEvent as InputEvent;
  const forward = inputType === 'deleteContentForward';
  const caret = caretAfterTyping(type, typed, input.selectionStart ?? typed.length, shown, forward);
  input.value = shown;
  input.setSelectionRange(caret, caret);
}

interface Props {
  field: FieldDefinition;
  id: string;
  value: FieldValue | undefined;
  text: string;
  onText: (text: string) => void;
  onChoose: (raw: unknown) => void;
  onSubmit: () => void;
  /** The form and the role's answers so far: a calendar's month, suggestions from answers. */
  context?: { definition: FormDefinition; data: PartData };
  /** The suggestions from earlier answers (`suggestionOptions`), where many inputs share one list. */
  offered?: readonly SearchOption[];
  /** The answers offered now (optionConditions.ts); all options of the field without it. */
  options?: readonly ChoiceOption[];
  /** Id of the error message shown for the field, while there is one. */
  errorId?: string;
  /**
   * The arrow keys choose, where a choice does not move on (table cells, the Stammdaten-Link form);
   * in the interview they only move.
   */
  selectOnArrow?: boolean;
}

export function FieldInput({
  field,
  id,
  value,
  text,
  onText,
  onChoose,
  onSubmit,
  context,
  offered,
  options,
  errorId,
  selectOnArrow = false,
}: Props) {
  const invalid = errorLink(errorId);
  if (field.type === 'calendar') {
    const month = field.monthFrom === undefined ? undefined : context?.data[field.monthFrom];
    return (
      <CalendarInput
        field={field}
        id={id}
        value={value}
        month={typeof month === 'string' ? month : undefined}
        onChoose={onChoose}
        {...invalid}
      />
    );
  }
  if (
    field.type === 'text' &&
    field.suggestionsFrom !== undefined &&
    !REFERENCE_LISTS[field.suggestionsFrom]
  ) {
    // Offered from earlier answers (e.g. the employees, the Lohnarten); any other text is fine.
    return (
      <SearchSelect
        id={id}
        options={offered ?? (context ? suggestionOptions(field, context) : [])}
        text={text}
        onText={onText}
        onPick={(option) => onText(option.label)}
        onSubmit={onSubmit}
        placeholder="Tippen oder aus der Liste wählen"
        labelledBy={`${id}-label`}
        {...invalid}
      />
    );
  }
  if (field.type === 'boolean') {
    return (
      <RadioButtons
        className="choices choices-inline"
        aria-labelledby={`${id}-label`}
        {...invalid}
        selectOnArrow={selectOnArrow}
        options={[
          { key: 'true', label: 'Ja' },
          { key: 'false', label: 'Nein' },
        ]}
        chosen={typeof value === 'boolean' ? String(value) : undefined}
        onChoose={(key) => onChoose(key === 'true')}
      />
    );
  }
  if (field.type === 'text' && field.suggestionsFrom !== undefined) {
    const listId = field.suggestionsFrom;
    const options = suggestionsOf(field);
    const typed = text.trim();
    // Free text is allowed; the hint shows at once, before "Weiter".
    const free = typed !== '' && listOptionFor(options, typed) === undefined;
    return (
      <>
        <SearchSelect
          id={id}
          options={options.map((option) => ({
            value: option.id,
            label: option.label,
            keywords: searchWordsOf(listId, option.id),
          }))}
          text={text}
          onText={onText}
          onPick={(option) => onText(option.label)}
          onSubmit={onSubmit}
          show={(option) => {
            const note = validityNote(listValidityOf(listId, option.value));
            return note ? `${option.label} (${note})` : option.label;
          }}
          placeholder="Tippen und aus der Liste wählen"
          labelledBy={`${id}-label`}
          {...invalid}
        />
        {free && <p className="warning-text">{ISSUE_MESSAGES['list.freeEntry']}</p>}
      </>
    );
  }
  if (field.type === 'choice' && field.optionsFrom !== undefined) {
    // The chosen label goes into the box; "Weiter" maps it to the entry (listOptionFor).
    return (
      <SearchSelect
        id={id}
        options={optionsOf(field).map((option) => ({ value: option.id, label: option.label }))}
        text={text}
        onText={onText}
        onPick={(option) => onText(option.label)}
        onSubmit={onSubmit}
        placeholder="Tippen und aus der Liste wählen"
        labelledBy={`${id}-label`}
        {...invalid}
      />
    );
  }
  if (field.type === 'choice') {
    return (
      <RadioButtons
        aria-labelledby={`${id}-label`}
        {...invalid}
        selectOnArrow={selectOnArrow}
        options={(options ?? field.options ?? []).map((option) => ({
          key: option.id,
          label: option.label,
        }))}
        chosen={typeof value === 'string' ? value : undefined}
        onChoose={onChoose}
      />
    );
  }
  if (field.type === 'multiChoice') {
    const chosen = new Set(Array.isArray(value) ? value.map(String) : []);
    return (
      <div className="choices" role="group" aria-labelledby={`${id}-label`} {...invalid}>
        {(options ?? field.options ?? []).map((option) => (
          <label key={option.id} className={chosen.has(option.id) ? 'choice chosen' : 'choice'}>
            <input
              type="checkbox"
              checked={chosen.has(option.id)}
              onChange={(event) => {
                const next = new Set(chosen);
                if (event.target.checked) next.add(option.id);
                else next.delete(option.id);
                onChoose([...next]);
              }}
            />
            {option.label}
          </label>
        ))}
      </div>
    );
  }
  if (!isTextLike(field)) {
    return <p className="muted">Dieser Feldtyp wird noch nicht unterstützt.</p>;
  }
  const common = {
    id,
    value: text,
    autoComplete: 'off',
    spellCheck: false,
    autoCorrect: 'off',
    'aria-labelledby': `${id}-label`,
    ...invalid,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const typed = event.target.value;
      const shown = typedText(field.type, typed);
      if (shown !== typed) keepCaret(field.type, event, shown);
      onText(shown);
    },
  };
  // No HTML maxlength: the browser cuts a longer text off without a word, and half a name was signed (audit
  // 2026-12-25). The whole text stays, this line says so at once, and „Weiter“ refuses it.
  const excess = errorId === undefined ? excessLength(field, text) : 0;
  const tooLong = excess > 0 && (
    <p className="warning-text" role="status">
      Zu lang: höchstens {field.maxLength} Zeichen, bitte um {excess} kürzen.
    </p>
  );
  if (field.multiline) {
    return (
      <>
        <textarea
          {...common}
          rows={4}
          // Reached by Tab: Chromium leaves it behind the button row, the scroll margin of a box with
          // several lines does nothing there (audit 2026-12-27).
          onKeyUp={(event) => {
            if (event.key === 'Tab') showAboveButtons(event.currentTarget);
          }}
        />
        {tooLong}
      </>
    );
  }
  if (field.textFormat === 'halbeSchritte') {
    return (
      <div className="stepper">
        <button
          type="button"
          aria-label="0,5 weniger"
          onClick={() => onText(stepHalfSteps(text, -1))}
        >
          −
        </button>
        <input
          {...common}
          type="text"
          inputMode="decimal"
          // No grey „0“: it read like an answer while „Weiter“ stayed locked (Chrome evaluation
          // 2026-11-13, B2).
          onKeyDown={(event) => {
            if (event.key === 'Enter') onSubmit();
          }}
        />
        <button type="button" aria-label="0,5 mehr" onClick={() => onText(stepHalfSteps(text, 1))}>
          +
        </button>
      </div>
    );
  }
  const input = (
    <input
      {...common}
      type="text"
      inputMode={
        field.textFormat === 'telefon'
          ? 'tel'
          : field.textFormat === 'email'
            ? 'email'
            : field.type === 'number' && field.signed
              ? 'text'
              : (INPUT_MODE[field.type] ?? 'text')
      }
      placeholder={field.type === 'number' ? numberPlaceholder(field) : PLACEHOLDER[field.type]}
      autoCapitalize={
        field.type === 'iban' || field.type === 'svNumber'
          ? 'characters'
          : field.textFormat === 'email'
            ? 'none'
            : 'sentences'
      }
      onKeyDown={(event) => {
        if (event.key === 'Enter') onSubmit();
      }}
    />
  );
  if (TYPED_MASKS[field.type] === undefined) {
    return (
      <>
        {input}
        {tooLong}
      </>
    );
  }
  return (
    <DateEntry field={field} text={text} onText={onText}>
      {input}
    </DateEntry>
  );
}
