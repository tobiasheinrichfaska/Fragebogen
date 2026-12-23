// A link as text to bookmark or send (master data, or a questionnaire passed on), with a copy
// button and inline feedback; also the password of a protected link.
import { useState } from 'react';
import { copyFeedback, type CopyState } from './fieldKinds';

export function MasterDataLink({
  url,
  label = 'Stammdaten-Link',
  copiedText = 'Link kopiert.',
  onCopied,
}: {
  url: string;
  label?: string;
  copiedText?: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState<CopyState | undefined>();
  const feedback = copyFeedback(copied, url);
  return (
    <>
      <div className="master-link">
        <input readOnly value={url} onFocus={(event) => event.target.select()} aria-label={label} />
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(url).then(
              () => {
                setCopied({ text: url, outcome: 'ok' });
                onCopied?.();
              },
              () => setCopied({ text: url, outcome: 'manual' }),
            );
          }}
        >
          Kopieren
        </button>
      </div>
      {feedback === 'ok' && <p className="muted">{copiedText}</p>}
      {feedback === 'manual' && <p className="muted">Bitte markieren und kopieren.</p>}
    </>
  );
}
