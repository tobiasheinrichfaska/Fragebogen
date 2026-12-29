# Fragebogen

Fragebögen als **eine einzige HTML-Datei**, die vollständig lokal im Browser läuft. Es gibt keinen
Server und keine Übertragung; nur die Online-Fassung merkt sich einen angefangenen Fragebogen
im Browser und löscht ihn nach 7 Tagen beim nächsten Öffnen.

> **Status:** im Einsatz und in Weiterentwicklung (App-Version 0.1.0). Veröffentlicht und genutzt
> werden: Personalfragebogen (Angaben für die Lohnabrechnung), Personalfragebogen (Angaben für die
> Sofortmeldung), SEPA-Basislastschriftmandat, Zustimmung zur elektronischen Übermittlung der
> Steuererklärungen, Dienstwagen: Überlassung, Monatsmeldung (Lohn- und Gehaltsdaten), Austritt (Ende einer Beschäftigung) und Eigenbeleg.

## Worum es geht

Ein Fragebogen durchläuft mehrere Stationen, beim Personalfragebogen zum Beispiel diese:

1. **Arbeitnehmer/in**: füllt den eigenen Teil aus, unterschreibt (mit Finger, Maus oder Stift, oder
   durch Eintippen des Namens) und lädt eine **PDF** herunter.
2. **Arbeitgeber**: liest diese PDF in dieselbe HTML-Datei ein. Die Daten werden übernommen und
   die Unterschrift geprüft. Er ergänzt seinen Teil und lädt eine neue PDF herunter.
3. **Steuerberater/Kanzlei**: liest eine oder viele PDFs ein und führt die Teile zusammen, auch
   wenn sie getrennt ankommen. Widersprüche und Lücken werden angezeigt.

Die PDF ist zugleich lesbares Dokument und Datenträger. Auf den letzten Seiten stehen die Angaben
als maschinenlesbarer Text („Anlage: Daten in maschinenlesbarer Form“), den die App später wieder
ausliest. Es gibt **keinen versteckten Dateianhang**, damit die PDF auch als Entgeltunterlage
vorgelegt werden kann.

Die Fragebögen selbst sind **Daten** (Formulardefinitionen). Neben dem Personalfragebogen sind
weitere Zwecke vorgesehen, etwa Minijob/kurzfristige Beschäftigung, Mandantenaufnahme oder
Mieterselbstauskunft.

## Rechtsstatus – bitte lesen

- Die Unterschrift in der App ist eine **einfache elektronische Signatur** (eIDAS Art. 3 Nr. 10).
  Sie ist **keine** qualifizierte elektronische Signatur.
- Datum und Uhrzeit der Unterschrift stammen **vom Gerät** des Unterzeichners und sind nicht
  überprüfbar.
- Die Prüfsummen (SHA-256) und die Hash-Kette zwischen den Stationen machen versehentliche oder
  naive Änderungen sichtbar. Sie schützen **nicht** gegen jemanden, der alles neu erzeugt.
- Wo das Gesetz die **Schriftform** verlangt (z. B. bei der Befristung eines Arbeitsvertrags),
  ersetzt die App sie nicht. Auch der Antrag auf Befreiung von der Rentenversicherungspflicht im
  Minijob bleibt auf Papier, obwohl das Gesetz ihn auch elektronisch zulässt. Belehrungen, die auf Papier
  erfolgen müssen, werden auf Papier ausgehändigt. Im Fragebogen wird dann nur bestätigt, dass dies
  geschehen ist.
- Die App verspricht keine „Rechtsgültigkeit“ und ist keine Rechtsberatung. Hintergründe stehen in
  [`docs/rechtliches.md`](docs/rechtliches.md).

## Datenschutz

- Die App sendet nichts. Eine strenge Content-Security-Policy in der HTML-Datei verbietet
  Netzverbindungen.
- Einen Zwischenstand speichern Sie ausdrücklich als Datei. Nur die Online-Fassung (https) merkt
  sich ungesicherte Angaben im Browser dieses Geräts, damit eine versehentliche Unterbrechung nichts
  kostet – bis die PDF oder ein Zwischenstand gespeichert, ein Link kopiert oder der Fragebogen
  geschlossen oder verworfen ist. Nach 7 Tagen löscht die Online-Fassung sie beim nächsten Öffnen; wird
  sie nicht wieder geöffnet, können sie im Browser bleiben. Kein Cookie: Nichts davon geht an den Server.
  Eine heruntergeladene Kopie (`file://`) speichert nichts.
- Wird die Datei von einer Webseite geladen, liefert der Server nur die Datei aus. Alle Eingaben
  bleiben auf dem Gerät.

## Entwicklung

Voraussetzung: Node.js ≥ 22.18.

```bash
npm install
npm test            # Unit-Tests (Vitest)
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm run build       # erzeugt dist/index.html (eine einzige Datei)
npm run dev         # Entwicklungsserver auf http://localhost:5178
```

Architektur, Datenmodell und Arbeitsplan stehen in [`CLAUDE.md`](CLAUDE.md),
[`docs/data-model.html`](docs/data-model.html) und [`docs/plan.md`](docs/plan.md). Manuelle
Testanleitungen liegen in [`manual_tests/`](manual_tests/).

## License

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)

This project is licensed under the **GNU Affero General Public License v3.0** (AGPLv3).
You are free to use, modify, and distribute this software under the terms of the AGPLv3.
If you use this software to provide a network service, you must make the full source code
of your modifications available to users of that service.

**Commercial License:** If you wish to use this software in a closed-source or proprietary
product, a commercial license is available. Contact: tobias.a.w.heinrich@gmail.com

See [LICENSE](LICENSE) for the full AGPLv3 text.
See [LICENSE_COMMERCIAL.md](LICENSE_COMMERCIAL.md) for commercial licensing terms.
