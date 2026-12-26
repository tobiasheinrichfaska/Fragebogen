// A link as text to bookmark or send (master data, or a questionnaire passed on), with a copy
// button and inline feedback; also the password of a protected link. With `shareTitle` the device's
// share sheet too, where the browser has one (Tobias 2026-12-26: „freigeben“).
import { useState } from 'react';
import { canShareLink, shareLink } from '../io/files';
import { copyFeedback, type CopyState } from './fieldKinds';

export function MasterDataLink({
  url,
  label = 'Stammdaten-Link',
  copiedText = 'Link kopiert.',
  shareTitle,
  onCopied,
}: {
  url: string;
  label?: string;
  copiedText?: string;
  shareTitle?: string;
  /** Copied or handed to the share sheet. */
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState<CopyState | undefined>();
  const feedback = copyFeedback(copied, url);
  const share = async (title: string) => {
    const outcome = await shareLink(url, title);
    if (outcome === 'cancelled') return;
    setCopied({ text: url, outcome: outcome === 'shared' ? 'shared' : 'notShared' });
    if (outcome === 'shared') onCopied?.();
  };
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
        {shareTitle !== undefined && canShareLink(url) && (
          <button type="button" onClick={() => void share(shareTitle)}>
            Link teilen
          </button>
        )}
      </div>
      {feedback !== undefined && (
        <p className="muted" role="status">
          {
            {
              ok: copiedText,
              manual: 'Bitte markieren und kopieren.',
              shared: 'Link weitergegeben.',
              notShared: 'Teilen hat nicht geklappt. Bitte den Link kopieren.',
            }[feedback]
          }
        </p>
      )}
    </>
  );
}
