// The screen's answer to „Mit Kennwort schützen?“ (ProtectionDialog.tsx, Tobias 2026-11-13): asked
// once per screen and questionnaire when a PDF or a link is requested, shown with „ändern“ afterwards.
import { useRef, useState, type ReactNode } from 'react';
import { useCardFocus } from './focus';
import { MasterDataLink } from './MasterDataLink';
import { PASS_ON, ProtectionDialog } from './ProtectionDialog';

const PDF_LACKS_PASSWORD =
  'Die schon erstellte PDF hat dieses Kennwort nicht. Bitte erstellen Sie sie neu, wenn Sie die PDF weitergeben.';
const PDF_STILL_LOCKED =
  'Die schon erstellte PDF öffnet sich weiter nur mit ihrem bisherigen Kennwort. Bitte erstellen Sie sie neu, wenn Sie sie ohne Kennwort weitergeben.';

/** The choice of a screen: undefined until asked, then with or without a password. */
export type ProtectionChoice = { password?: string } | undefined;

/** The PDF made of the present state, and the password it opens with (none: open to everyone). */
export interface MadePdf {
  password: string | undefined;
}

/**
 * The screen's protection: `withProtection(then)` asks once, then runs `then` with the password
 * (or none); `dialog` is rendered by the screen, `status` shows the choice with „ändern“. A choice
 * holds only for what is made after it: `outdated` once the PDF `made` before opens another way
 * (audit 2026-12-25), and `onChosen` tells the app.
 */
export function useProtection(
  made: MadePdf | undefined,
  onChosen: (password: string | undefined) => void,
): {
  choice: ProtectionChoice;
  outdated: boolean;
  withProtection: (then: (password: string | undefined) => void) => void;
  dialog: ReactNode;
  status: ReactNode;
} {
  const [choice, setChoice] = useState<ProtectionChoice>();
  const [asking, setAsking] = useState<{ then?: (password: string | undefined) => void }>();
  const withProtection = (then: (password: string | undefined) => void) => {
    if (choice) then(choice.password);
    else setAsking({ then });
  };
  const element = useRef<HTMLDialogElement>(null);
  const keepFocus = useCardFocus();
  // The focus goes back to the button that asked; „Link erstellen“ and „ändern“ give way to the
  // answer, then it goes to the heading of the card.
  const close = () => {
    if (element.current) keepFocus(element.current);
    setAsking(undefined);
  };
  const dialog = asking ? (
    <ProtectionDialog
      ref={element}
      current={choice}
      onCancel={close}
      onChoose={(chosen) => {
        setChoice(chosen);
        onChosen(chosen.password);
        close();
        asking.then?.(chosen.password);
      }}
    />
  ) : null;
  const change = (
    <button type="button" className="link" onClick={() => setAsking({})}>
      ändern
    </button>
  );
  const outdated = made !== undefined && choice !== undefined && choice.password !== made.password;
  const status =
    choice === undefined ? null : choice.password === undefined ? (
      <>
        <p className="muted protection-status">Ohne Kennwort. {change}</p>
        {outdated && <p className="warning-text">{PDF_STILL_LOCKED}</p>}
      </>
    ) : (
      <div className="password-option protection-status">
        <p className="muted">Mit Kennwort geschützt (PDF und Link). {change}</p>
        {outdated && <p className="warning-text">{PDF_LACKS_PASSWORD}</p>}
        <div className="password-field">
          <MasterDataLink url={choice.password} label="Kennwort" copiedText="Kennwort kopiert." />
        </div>
        <p className="muted">{PASS_ON}</p>
      </div>
    );
  return { choice, outdated, withProtection, dialog, status };
}
