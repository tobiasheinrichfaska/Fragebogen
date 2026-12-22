// Buttons that work as a radio group (WAI-ARIA): Tab reaches one option, the arrow keys move
// between them. In the interview a choice is the whole answer and moves on at once, so there the
// arrows only move the focus and Space or Enter chooses; elsewhere (`selectOnArrow`) they choose.
import { useRef, useState, type ReactNode } from 'react';
import { radioKeyTarget, tabbableRadio } from './fieldKinds';

export interface RadioOption {
  key: string;
  label: ReactNode;
}

interface Props {
  options: readonly RadioOption[];
  /** Key of the chosen option, if any. */
  chosen: string | undefined;
  onChoose: (key: string) => void;
  selectOnArrow?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

export function RadioButtons({
  options,
  chosen,
  onChoose,
  selectOnArrow = false,
  className = 'choices',
  ...aria
}: Props) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [focused, setFocused] = useState<number>();
  const chosenIndex = options.findIndex((option) => option.key === chosen);
  const tabbable = tabbableRadio(focused, chosenIndex);
  return (
    <div className={className} role="radiogroup" {...aria}>
      {options.map((option, index) => (
        <button
          key={option.key}
          ref={(element) => {
            buttons.current[index] = element;
          }}
          type="button"
          role="radio"
          aria-checked={index === chosenIndex}
          tabIndex={index === tabbable ? 0 : -1}
          className={index === chosenIndex ? 'choice chosen' : 'choice'}
          onClick={() => onChoose(option.key)}
          onFocus={() => setFocused(index)}
          onBlur={() => setFocused(undefined)}
          onKeyDown={(event) => {
            const target = radioKeyTarget(event.key, index, options.length);
            if (target === undefined) return;
            event.preventDefault();
            buttons.current[target]?.focus();
            const key = options[target]?.key;
            if (selectOnArrow && key !== undefined) onChoose(key);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
