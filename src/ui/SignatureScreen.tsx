// Completing a part (step 7): everything the signature covers, the confirmation text below it (so
// "mit den Angaben oben" is true, Tobias 2026-11-06), then draw or type the signature — or, for
// roles whose signature is optional, complete without one. The seal itself is pure logic
// (session.seal); time, nonce and the system note come from the device.
import { useState } from 'react';
import { deviceNow, newNonce, systemNoteFor, type InputTracker } from '../io/environment';
import { SIGNATURE_POLICY_LABELS } from '../logic/catalogue';
import { roleOf, TYPED_NAME_MAX } from '../logic/form';
import { seal, signingOverview, type OverviewSection, type Session } from '../logic/session';
import { encodeStrokes, strokesFull, type Point } from '../logic/strokes';
import { Banner, Card, type BannerMessage } from './common';
import { RadioButtons } from './RadioButtons';
import { SignaturePad } from './SignaturePad';

type Method = 'drawn' | 'typed' | 'none';

interface Props {
  session: Session;
  tracker: InputTracker;
  onSealed: (session: Session, role: string, warnings: readonly string[]) => void;
  onBack: () => void;
}

/** Encoding refuses impossible strokes; that becomes an empty signature the seal refuses with a reason. */
function safeEncode(strokes: Point[][]): string {
  try {
    return encodeStrokes(strokes);
  } catch {
    return '';
  }
}

export function SignatureScreen({ session, tracker, onSealed, onBack }: Props) {
  const role =
    session.role === undefined ? undefined : roleOf(session.form.definition, session.role);
  const [confirmed, setConfirmed] = useState(false);
  const [method, setMethod] = useState<Method>(role?.signature === 'none' ? 'none' : 'drawn');
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<BannerMessage | undefined>();
  if (!role) return null;
  /** The message is about the signature that was refused: it goes once that one changes. */
  const changing =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setMessage(undefined);
    };
  const changeMethod = changing(setMethod);
  const changeStrokes = changing(setStrokes);
  const changeTyped = changing(setTyped);
  const definition = session.form.definition;

  const methods: { id: Method; label: string }[] = [
    ...(role.signature === 'none' ? [] : [{ id: 'drawn' as const, label: 'Unterschreiben' }]),
    // A typed name is a simple electronic signature too — offered only where the form needs no
    // particular form (signaturePolicy "electronic").
    ...(role.signature === 'none' || definition.signaturePolicy !== 'electronic'
      ? []
      : [{ id: 'typed' as const, label: 'Namen tippen' }]),
    ...(role.signature === 'required'
      ? []
      : [{ id: 'none' as const, label: 'Ohne Unterschrift abschließen' }]),
  ];

  const complete = () => {
    const now = deviceNow();
    const signature =
      method === 'drawn'
        ? { method: 'drawn' as const, strokes: safeEncode(strokes) }
        : method === 'typed'
          ? { method: 'typed' as const, name: typed }
          : undefined;
    const result = seal(session, {
      nonce: newNonce(),
      systemNote: systemNoteFor(now, tracker.types()),
      now: { local: now.local, utc: now.utc },
      ...(signature ? { signature } : {}),
    });
    if (!result.ok) {
      setMessage({ tone: 'error', text: result.message, detail: result.detail });
      return;
    }
    onSealed(result.session, role.id, result.warnings);
  };

  const ready =
    confirmed &&
    (method === 'none' ||
      (method === 'drawn' && strokes.length > 0) ||
      (method === 'typed' && typed.trim() !== ''));

  const overview = signingOverview(session);

  return (
    <Card title={`Abschließen: ${role.label}`}>
      {overview && (
        <div className="signing-overview" role="group" aria-label="Was Sie abschließen">
          <p className="muted">Das schließen Sie ab:</p>
          <Sections sections={overview.own} />
          {overview.others.map((other) => (
            <div key={other.role} className="other-role">
              <h3>Angaben: {other.label} (abgeschlossen, nur lesen)</h3>
              <p className="muted">
                Mit Ihrem Abschluss bestätigen Sie, diese Fassung erhalten zu haben.
              </p>
              <Sections sections={other.sections} />
            </div>
          ))}
        </div>
      )}
      <label className="confirm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        {role.confirmationText}
      </label>

      {methods.length > 1 && (
        <RadioButtons
          className="choices choices-inline"
          aria-label="Art des Abschlusses"
          options={methods.map((m) => ({ key: m.id, label: m.label }))}
          chosen={method}
          onChoose={(key) => {
            const chosen = methods.find((m) => m.id === key);
            if (chosen) changeMethod(chosen.id);
          }}
          selectOnArrow
        />
      )}

      {method === 'drawn' && (
        <div className="signature">
          <SignaturePad strokes={strokes} onChange={changeStrokes} />
          <button type="button" className="link" onClick={() => changeStrokes([])}>
            Unterschrift löschen
          </button>
          {strokesFull(strokes) && (
            <p className="field-error" role="alert">
              Das Unterschriftsfeld nimmt keinen weiteren Strich auf. Ist die Unterschrift nicht
              vollständig, bitte „Unterschrift löschen“ wählen und neu unterschreiben.
            </p>
          )}
        </div>
      )}
      {method === 'typed' && (
        <label className="typed-name">
          Ihr vollständiger Name
          <input
            value={typed}
            maxLength={TYPED_NAME_MAX}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => changeTyped(e.target.value)}
          />
        </label>
      )}

      <p className="muted">
        {method === 'none' ? '' : 'Das ist eine einfache elektronische Signatur. '}Mit dem Abschluss
        werden Ihre Angaben festgeschrieben: Ein Prüfwert zeigt später, ob etwas geändert wurde.
        Datum, Uhrzeit und Gerät laut diesem Gerät werden vermerkt. Den Abschluss können Sie
        zurücknehmen, solange ihn noch keine andere Stelle bestätigt hat; danach lassen sich die
        Angaben nur noch als neue Fassung ändern.
      </p>
      {method !== 'none' && (
        <details className="signature-basis">
          <summary>Warum genügt das?</summary>
          <p>{definition.signatureBasis ?? SIGNATURE_POLICY_LABELS[definition.signaturePolicy]}</p>
        </details>
      )}
      {/* At the button that was pressed: the top of the card is out of sight here (audit 2026-12-24). */}
      {message && <Banner message={message} onClose={() => setMessage(undefined)} />}
      <div className="nav">
        <button type="button" className="back" onClick={onBack}>
          Zurück zur Zusammenfassung
        </button>
        <button type="button" className="primary" disabled={!ready} onClick={complete}>
          {method === 'none' ? 'Abschließen' : 'Unterschreiben und abschließen'}
        </button>
      </div>
    </Card>
  );
}

function Sections({ sections }: { sections: readonly OverviewSection[] }) {
  return (
    <>
      {sections.map((section, i) => (
        <div key={`${section.title}-${String(i)}`} className="summary-section">
          <h3>{section.title}</h3>
          <dl>
            {section.rows.map((row) => (
              <div key={row.fieldId} className="summary-row">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </>
  );
}
