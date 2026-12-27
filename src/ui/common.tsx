// Small shared UI pieces: message banner, explainer link, multi-line notice text.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_CONFIG } from '../config';
import { downloadFile, shareFile, type OutFile } from '../io/files';
import { explainerUrl } from '../logic/appConfig';
import type { InterviewStep } from '../logic/interview';
import type { FormDefinition, Questionnaire } from '../logic/model';
import { passedOverBefore, type Session } from '../logic/session';
import { describeValidity } from '../logic/validity';
import { keyedLines } from './fieldKinds';
import { focusHeading } from './focus';
import { contentMoved } from './strayClicks';

/** Said next to the button that opened a file, while the file is read. */
export const READING_TEXT = 'Wird gelesen … Bei einem Scan oder Foto kann das eine Weile dauern.';

export interface BannerMessage {
  tone: 'error' | 'warning' | 'info' | 'success';
  text: string;
  detail?: readonly string[];
  /** A file just written: "Teilen" / "Speichern" where its delivery offers them. */
  file?: OutFile;
  /** The answer to a click further down the page: brought into sight (audit 2026-12-24). */
  reveal?: true;
  /** The questionnaire the message describes: it goes once that one changed (audit 2026-12-24). */
  about?: Questionnaire;
  /** Called once "Teilen" or "Speichern" has handed the file over (not when the person gave up). */
  onDelivered?: () => void;
}

export function Banner({ message, onClose }: { message: BannerMessage; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Of the message it was shared from: the next one is drawn in the same place (audit 2026-12-24).
  const [notShared, setNotShared] = useState<BannerMessage>();
  const file = message.file;
  const offers = file !== undefined && (file.delivery.share || file.delivery.save);
  const reveal = offers || message.reveal === true;
  useEffect(() => {
    // On a phone the banner sits above the button that wrote the file; bring it into view.
    if (reveal) ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [reveal, message]);
  const share = async () => {
    if (!file) return;
    const outcome = await shareFile(file);
    setNotShared(outcome === 'downloaded' ? message : undefined);
    if (outcome !== 'cancelled') message.onDelivered?.();
  };
  // The button goes with the message: the focus goes to the heading of its card, a message above the
  // cards leaves it to the first one (audit 2026-12-24). The second click of a double click does not
  // close the message that moves up.
  const close = () => {
    contentMoved();
    const banner = ref.current;
    focusHeading(banner?.closest<HTMLElement>('.card') ?? banner?.parentElement ?? null);
    onClose?.();
  };
  const save = () => {
    if (!file) return;
    downloadFile(file.name, file.content, file.mime);
    message.onDelivered?.();
  };
  return (
    <div
      ref={ref}
      className={`banner banner-${message.tone}`}
      role={message.tone === 'error' ? 'alert' : 'status'}
    >
      <div>
        <p>{message.text}</p>
        {message.detail && message.detail.length > 0 && (
          <ul>
            {keyedLines(message.detail).map(({ key, line }) => (
              <li key={key}>{line}</li>
            ))}
          </ul>
        )}
        {file && offers && (
          <div className="nav banner-actions">
            {file.delivery.share && (
              <button type="button" className="primary" onClick={() => void share()}>
                Teilen
              </button>
            )}
            {file.delivery.save && (
              <button type="button" onClick={save}>
                Speichern
              </button>
            )}
          </div>
        )}
        {notShared === message && (
          <p className="muted">
            Teilen hat nicht geklappt; die Datei wurde stattdessen heruntergeladen.
          </p>
        )}
      </div>
      {onClose && (
        <button type="button" className="link" onClick={close} aria-label="Meldung schließen">
          Schließen
        </button>
      )}
    </div>
  );
}

/**
 * Link to the help page "Wo finde ich …?" — only when the build configures one. A relative base
 * works only on the hosted app; a downloaded file would link into nothing, so it shows no link.
 */
export function Explainer({ path }: { path: string | undefined }) {
  const url = explainerUrl(APP_CONFIG, path);
  if (!url) return null;
  if (!url.startsWith('https://') && location.protocol !== 'https:') return null;
  return (
    <p className="explainer">
      <a href={url} target="_blank" rel="noopener noreferrer">
        Wo finde ich das?
      </a>{' '}
      <span className="muted">(Hilfe, öffnet eine neue Seite)</span>
    </p>
  );
}

/** The answer of the link right before this question, which nobody was asked for. */
export function PassedOver({ session, step }: { session: Session; step: InterviewStep }) {
  const text = passedOverBefore(session, step);
  return text === undefined ? null : <p className="link-note">Aus Ihrem Link – {text}</p>;
}

/** Notice text: blank lines separate paragraphs, lines starting with "- " form a list. */
export function NoticeText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="notice-text">
      {blocks.map((block, i) => {
        const lines = block.split('\n');
        if (lines.every((line) => line.startsWith('- '))) {
          return (
            <ul key={i}>
              {keyedLines(lines).map(({ key, line }) => (
                <li key={key}>{line.slice(2)}</li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{lines.join(' ')}</p>;
      })}
    </div>
  );
}

export function Card({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      {/* Focusable: a new screen or step of the interview begins at its heading (focus.ts). */}
      {title !== undefined && <h2 tabIndex={-1}>{title}</h2>}
      {children}
    </section>
  );
}

/** What this form version covers: its validity and, open by default, what it does not cover. */
export function FormScope({ definition }: { definition: FormDefinition }) {
  const validity = describeValidity(definition);
  const limits = definition.limits ?? [];
  if (validity === undefined && limits.length === 0) return null;
  return (
    <div className="form-scope">
      {validity !== undefined && (
        <p>
          <strong>Diese Fassung {validity}.</strong>
        </p>
      )}
      {limits.length > 0 && (
        <details open>
          <summary>Was dieser Fragebogen nicht abdeckt</summary>
          <ul>
            {limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
