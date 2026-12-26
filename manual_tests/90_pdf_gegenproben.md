# 90 – Gegenproben mit fremden Programmen (PDF)

Diese Tests prüfen, ob eine PDF aus der App den Weg durch fremde Programme übersteht. Sie
**blockieren keine Entwicklungsschritte**. Erledigen Sie sie bei Gelegenheit an einem PC mit Acrobat
Pro und DATEV.

**Testdatei:** Eine PDF, die die App erzeugt hat (erfundene Testdaten), z. B. aus MT-30.

**Prüfsumme einer Datei ermitteln** (wird in mehreren Tests gebraucht): Windows-Taste drücken,
„PowerShell“ eingeben, öffnen, dann eintippen:

```powershell
Get-FileHash "C:\Pfad\zur\datei.pdf"
```

Die lange Zeichenfolge unter „Hash“ ist die SHA-256-Prüfsumme. Notieren Sie die ersten und die
letzten acht Zeichen.

---

## MT-90: PDF/A-Prüfung mit Acrobat Pro (optional)

**Einstieg:** [Vollständigen Fragebogen öffnen](start:sofortmeldung-vollstaendig) – Arbeitgeber abgeschlossen, die Person hat unterschrieben; dann unter „Stand“ **„PDF erstellen“** und **„Ohne Kennwort“**. Die heruntergeladene PDF ist die PDF dieses Tests.

**Voraussetzungen:** Adobe Acrobat Pro (nicht der kostenlose Reader).

**Schritte:**

1. PDF in Acrobat Pro öffnen.
2. **Werkzeuge** → **Druckproduktion** (je nach Version: **Standards**) → **Preflight**.
3. Im Profil-Menü **PDF/A-2u** wählen, Eintrag **„Konformität mit PDF/A-2u prüfen“** →
   **Analysieren**.
   - **Danach:** „Keine Probleme gefunden“.

**Erwartet:**

_Nicht offensichtlich:_ Seit 14.11.2026 prüft veraPDF bei jeder Änderung automatisch Beispiel-PDFs
der App auf PDF/A-2u. Diese Gegenprobe ist die zweite Meinung von Acrobat an einer PDF, die Sie
selbst erstellt haben.
Meldet Acrobat trotzdem Probleme, bitte die Meldungen als Bildschirmfoto festhalten. Die
Bildschirmfotos dürfen nur erfundene Daten zeigen.

## MT-91: DATEV-Ablage hin und zurück

**Einstieg:** [Vollständigen Fragebogen öffnen](start:sofortmeldung-vollstaendig) – Arbeitgeber abgeschlossen, die Person hat unterschrieben; dann unter „Stand“ **„PDF erstellen“** und **„Ohne Kennwort“**. Die heruntergeladene PDF ist die PDF dieses Tests.

**Voraussetzungen:** Zugang zu einer DATEV-Testablage, also kein echter Mandant und keine echte
Personalakte.

**Schritte:**

1. Windows-Taste drücken, „PowerShell“ eingeben und die PowerShell öffnen.
2. `Get-FileHash "C:\Pfad\zur\datei.pdf"` eingeben, dabei den Pfad durch den Pfad der PDF ersetzen,
   und Enter drücken.
   - **Danach:** Unter „Hash“ steht eine lange Zeichenfolge, die SHA-256-Prüfsumme. Notieren Sie die
     ersten und die letzten acht Zeichen.
3. PDF in die DATEV-Dokumentenablage bzw. Personalakte hochladen.
   - **Danach:** Bitte notieren, wo DATEV das Ablagedatum anzeigt und ob es sich nachträglich
     ändern lässt. Das Ablagedatum soll später als vertrauenswürdige Eingangszeit dienen.
4. Dieselbe PDF wieder herunterladen bzw. auschecken und unter neuem Namen speichern.
5. In der PowerShell `Get-FileHash "C:\Pfad\zur\datei.pdf"` eingeben, dabei den Pfad durch den
   Pfad der heruntergeladenen Datei ersetzen, und Enter drücken.
   - **Danach:** Unter „Hash“ steht die Prüfsumme der heruntergeladenen Datei. Beide Prüfsummen
     sind **identisch**. _Nicht offensichtlich:_ Unterscheiden sich die Prüfsummen, hat DATEV die
     Datei verändert.
6. Die heruntergeladene Datei in der App einlesen (auf der Startseite **„Datei öffnen …“**).
   - **Danach:** Die App liest die Datei ohne Warnung ein. Haben sich die Prüfsummen unterschieden,
     bitte notieren, ob die App die Datei trotzdem einliest und was die Prüfanzeige meldet.

## MT-92: Acrobat „Speichern unter“

**Einstieg:** [Vollständigen Fragebogen öffnen](start:sofortmeldung-vollstaendig) – Arbeitgeber abgeschlossen, die Person hat unterschrieben; dann unter „Stand“ **„PDF erstellen“** und **„Ohne Kennwort“**. Die heruntergeladene PDF ist die PDF dieses Tests.

**Voraussetzungen:** Adobe Acrobat (Pro oder Reader).

**Schritte:**

1. PDF in Acrobat öffnen.
2. **Datei** → **Speichern unter** → als neue Datei speichern.
3. Die neue Datei in der App einlesen (auf der Startseite **„Datei öffnen …“**).
   - **Danach:** Die App liest die Daten ein. Die Prüfanzeige meldet, dass die Datei nach dem
     Erzeugen von einem anderen Programm gespeichert wurde. _Nicht offensichtlich:_ Das ist ein
     **Hinweis, kein Fehler**. Die geprüften Daten auf den Datenseiten bleiben unverändert.

## MT-93: Drucken als PDF („Microsoft Print to PDF“)

**Einstieg:** [Vollständigen Fragebogen öffnen](start:sofortmeldung-vollstaendig) – Arbeitgeber abgeschlossen, die Person hat unterschrieben; dann unter „Stand“ **„PDF erstellen“** und **„Ohne Kennwort“**. Die heruntergeladene PDF ist die PDF dieses Tests.

**Voraussetzungen:** Windows.

**Schritte:**

1. PDF in Edge oder Acrobat öffnen.
2. **Drucken** → Drucker **„Microsoft Print to PDF“** → als neue Datei speichern.
3. Die neue Datei in der App einlesen (auf der Startseite **„Datei öffnen …“**).
   - **Danach:** Eines von beiden: Die App liest die Daten vollständig ein, **oder** sie lehnt die
     Datei mit einer verständlichen Meldung ab, etwa „keine lesbaren Datenseiten“.
   - **Danach:** _Nicht offensichtlich:_ Drucken als PDF ist **kein vorgesehener Weg**; weitergegeben
     wird immer die Originaldatei. Ein Fehler wäre es nur, wenn die App **falsche oder
     unvollständige Daten** ohne Meldung übernimmt.
