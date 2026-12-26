# Scans der QR-Seite

Eine A4-Seite mit den QR-Codes des erfundenen Beispiels
[`tests/golden/beispiel-1.0.0/zwei-rollen.json`](../../golden/beispiel-1.0.0/zwei-rollen.json), als wäre
der Ausdruck mit 300 dpi eingescannt (2480 × 3508 Punkte, 6 je Modul). Dieselbe Seite in drei
Bildformaten, die Bürogeräte schreiben und die pdf.js nur mit eigenem Zusatzcode liest (Audit
2026-12-26):

| Datei             | Bildformat in der PDF                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------- |
| `qr-ccitt-g4.pdf` | schwarz-weiß, CCITT Gruppe 4 (`/CCITTFaxDecode`, `/K -1`)                                 |
| `qr-jbig2.pdf`    | schwarz-weiß, JBIG2 (`/JBIG2Decode`): Seitenangaben und ein generischer Bereich, MMR-Code |
| `qr-jpeg2000.pdf` | Graustufen, JPEG 2000 (`/JPXDecode`), verlustbehaftet                                     |

Verwendet in `tests/io/scanFormats.test.ts` und `tests/e2e/scan.spec.ts`.

## Entstehung

- Die Codes kommen aus `buildPackage`, `packageText`, `encodeDataLines`, `qrPayloads` und `qrMatrix` der App.
- Die Bilder schrieb ein Python-Skript mit Pillow 13: der eine Streifen einer TIFF-Datei mit
  `compression='group4'`, und JPEG 2000 mit `irreversible=True`, `quality_layers=[60]`.
- JBIG2 ist von Hand zusammengesetzt: Segment 0 „page information“ (Typ 48), Segment 1 „immediate
  generic region“ (Typ 38) mit gesetztem MMR-Bit; der Code darin ist derselbe wie bei CCITT Gruppe 4.
- Die PDF darum ist die kleinste mögliche: eine Seite, ein Bild.
