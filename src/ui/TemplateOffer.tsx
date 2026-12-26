// „Vorlage erstellen“ (Tobias 2026-12-26): from the answers given so far to a link that opens a new
// questionnaire with them. What goes into it is decided in logic/masterData.ts (`templateOf`).
export function TemplateOffer({ onTemplate }: { onTemplate: () => void }) {
  return (
    <>
      <p className="muted">
        Brauchen Sie öfter fast den gleichen Fragebogen, zum Beispiel für jede neue Aushilfe? Die
        Vorlage ist ein Link: Jedes Öffnen beginnt einen neuen Fragebogen, in dem Ihre Antworten
        schon stehen und nicht mehr gefragt werden. Name, Datum und andere Angaben zur Person
        bleiben draußen und werden jedes Mal gefragt.
      </p>
      <button type="button" onClick={onTemplate}>
        Vorlage erstellen …
      </button>
    </>
  );
}
