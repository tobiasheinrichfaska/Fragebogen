// Pick list with search: what is typed filters the list (every word must appear), arrow keys and
// Enter choose, a click chooses. Same behaviour in every browser (a <datalist> filters differently
// per engine and barely works on iOS). Filtering is pure (filterOptions in the logic layer).
import { useEffect, useId, useRef, useState } from 'react';
import { filterOptions } from '../logic/options';
import { contentMoved } from './strayClicks';

export interface SearchOption {
  value: string;
  label: string;
  /** Extra search words, not shown (e.g. "TK"). */
  keywords?: string;
}

const NONE = { shown: [], more: 0 } satisfies ReturnType<typeof filterOptions>;

interface Props {
  id?: string;
  options: readonly SearchOption[];
  /** Text in the box (the caller keeps it, e.g. until "Weiter"). */
  text: string;
  onText: (text: string) => void;
  onPick: (option: SearchOption) => void;
  /** Enter while the list is closed or no entry is marked. */
  onSubmit?: () => void;
  /** How an entry reads in the list, e.g. "ib – Israelitische …". */
  show?: (option: SearchOption) => string;
  placeholder?: string;
  labelledBy?: string;
  /** The field's error message, while there is one (fieldKinds.ts, errorLink). */
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

export function SearchSelect({
  id,
  options,
  text,
  onText,
  onPick,
  onSubmit,
  show = (option) => option.label,
  placeholder = 'Tippen, um die Liste zu filtern',
  labelledBy,
  ...invalid
}: Props) {
  const own = useId();
  const listId = `${id ?? own}-list`;
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  // The entry the arrow keys marked since the last typing; before, the first match is marked — none in
  // an empty box, so Enter passes a question nobody answered (audit 2026-12-25).
  const [moved, setMoved] = useState<number | undefined>();
  const active = moved ?? (text.trim() === '' ? -1 : 0);
  // A closed list shows nothing; a table has one per cell (audit 2026-12-25).
  const { shown, more } = open ? filterOptions(options, text) : NONE;
  // The marked entry stays in sight: Enter takes it (audit 2026-12-24).
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [listId, active]);
  const pick = (option: SearchOption | undefined) => {
    if (!option) return;
    // The press closes the list: the second click of a double click would hit what lies below it,
    // such as „Zeile 1 entfernen“ (audit 2026-12-25).
    contentMoved();
    onPick(option);
    // The list now shows the picked entry: the old place in the longer one marked none, and Enter did
    // nothing (audit 2026-12-24).
    setMoved(undefined);
    setOpen(false);
  };
  return (
    <div className="search-select">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        aria-labelledby={labelledBy}
        {...invalid}
        value={text}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        // Not over the message of a refused entry, which leads the focus here (TableStep.tsx).
        onFocus={() => {
          setMoved(undefined);
          setOpen(invalid['aria-invalid'] !== true);
        }}
        // A press by the person opens it then, too: the message asks to choose from it (audit 2026-12-25).
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          onText(event.target.value);
          setMoved(undefined);
          setOpen(true);
          // The new first match is marked: a list scrolled by hand hid it (audit 2026-12-25).
          if (list.current) list.current.scrollTop = 0;
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            // On a closed list it only opens it, at the first entry.
            setMoved(open ? Math.min(active + 1, shown.length - 1) : 0);
            setOpen(true);
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (open) setMoved(Math.max(active - 1, 0));
          } else if (event.key === 'Escape') {
            setOpen(false);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            const marked = open ? shown[active] : undefined;
            if (marked) return pick(marked);
            // Not over the message of a refused entry.
            setOpen(false);
            onSubmit?.();
          }
        }}
      />
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          className="search-list"
          // Else the scrolling list is a tab stop that goes with the box's focus (audit 2026-12-24).
          tabIndex={-1}
          // Keeps the focus in the box, so blur closes the list neither before an entry is chosen
          // nor while its scroll bar is dragged.
          onMouseDown={(event) => event.preventDefault()}
        >
          {shown.map((option, i) => (
            <li
              key={option.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              // Only the main button: a right click opened the context menu and chose (audit 2026-12-25).
              onMouseDown={(event) => {
                if (event.button === 0) pick(option);
              }}
            >
              {show(option)}
            </li>
          ))}
          {shown.length === 0 && <li className="muted">Kein Eintrag passt.</li>}
          {more > 0 && <li className="muted">… {more} weitere – bitte genauer tippen</li>}
        </ul>
      )}
    </div>
  );
}
