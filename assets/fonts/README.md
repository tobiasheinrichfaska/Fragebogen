# Schriften

Die App bettet diese Schriften in jede erzeugte PDF ein. PDF/A verbietet die 14 Standardschriften,
weil sie nicht eingebettet sind.

| Datei                             | Herkunft               | Version |
| --------------------------------- | ---------------------- | ------- |
| `NotoSans-Regular.subset.ttf`     | Noto Sans Regular      | 2.015   |
| `NotoSans-SemiBold.subset.ttf`    | Noto Sans SemiBold     | 2.015   |
| `NotoSansMono-Regular.subset.ttf` | Noto Sans Mono Regular | 2.014   |

**Lizenz:** SIL Open Font License 1.1, siehe [`OFL.txt`](OFL.txt). Copyright 2022 The Noto Project
Authors.

**Warum Noto:** Noto hat keinen „Reserved Font Name“. Source Sans 3 und Source Code Pro (Adobe)
reservieren den Namen „Source“. Eine verkleinerte Fassung dürfte dann nicht mehr so heißen.

## Quelle

Unverändert heruntergeladen am 29.10.2026 (`unhinted`):

| Datei                    | URL                                                                                                                           | SHA-256                                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| NotoSans-Regular.ttf     | https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/unhinted/ttf/NotoSans-Regular.ttf         | `f3961a9cde016d41a4879aecda1474d3a36d6bf54fa0e4643de029cc2248b0e8` |
| NotoSans-SemiBold.ttf    | https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/unhinted/ttf/NotoSans-SemiBold.ttf        | `a7af8d4a11e8e49fea9a19786a6469210b512cd4061413e8036bdd2425722795` |
| NotoSansMono-Regular.ttf | https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSansMono/unhinted/ttf/NotoSansMono-Regular.ttf | `87f8ce0522a6c99b743ee5fc75b4073cfdd575639119672828b7b9944b65b4f4` |
| OFL.txt                  | https://raw.githubusercontent.com/notofonts/latin-greek-cyrillic/main/OFL.txt                                                 | –                                                                  |

Am 26.12.2026 erneut geladen: Regular und SemiBold sind unverändert (gleiche SHA-256). Unter der
Adresse von Noto Sans Mono liegt inzwischen eine neuere Fassung (2.015,
`b08581eed23b186c88738cebd46f40773650fbf8abc985d439a1642b6886af20`); die App verwendet weiter die
Fassung aus der Tabelle.

## Verkleinerung (Subset)

Werkzeug: fontTools 4.68.0 (`pyftsubset`). Befehl für Noto Sans Regular und SemiBold (seit
26.12.2026 mit allen lateinischen Buchstaben):

```bash
pyftsubset <Quelle>.ttf \
  --unicodes="U+0020-007E,U+00A0-00FF,U+0100-024F,U+0250-02AF,U+02BB,U+02BC,U+02BE,U+02BF,U+02C6,U+02DC,U+1E00-1EFF,U+2010-2027,U+2030,U+2039-203A,U+20AC,U+2122,U+2212,U+FFFD" \
  --layout-features='' --no-hinting --name-IDs='*' --drop-tables+=DSIG \
  --output-file=<Name>.subset.ttf
```

Noto Sans Mono druckt nur Prüfsummen und Datenzeilen. Es blieb deshalb bei dem kleineren Umfang vom
29.10.2026: derselbe Befehl mit
`--unicodes="U+0020-007E,U+00A0-00FF,U+0100-017F,U+0218-021B,U+02C6,U+02DC,U+2010-2027,U+2030,U+2039-203A,U+20AC,U+2122,U+2190-2193,U+2212,U+FFFD"`.

- **Zeichenumfang von Noto Sans:** Basis-Latein, Latin-1, Latin Extended-A und -B, IPA (dort stehen
  Kleinbuchstaben wie ə und ɓ), Latin Extended Additional (Vietnamesisch, ẞ), vier Apostroph-Zeichen
  aus Umschriften (ʻ ʼ ʾ ʿ), Gedankenstriche, Anführungszeichen, €. Pfeile hat Noto Sans nicht; die
  App schreibt „->“ und „<-“.
- Dieselben Bereiche stehen als `RANGES` in `src/io/pdfWriter.ts`; `tests/io/pdfCharacters.test.ts`
  vergleicht beide. Andere Zeichen druckt die App als U+FFFD (Ersatzzeichen) und sagt es.
- **`--layout-features=''`** entfernt Ligaturen und Kerning. So stimmt jede Glyphe genau mit einem
  Zeichen überein, und der Text lässt sich zuverlässig wieder auslesen (PDF/A-2u, Datenseiten).
- Größe je Datei etwa 69 kB (Original etwa 430 kB), Noto Sans Mono 23 kB.

SHA-256 der Ergebnisse:

| Datei                           | SHA-256                                                            |
| ------------------------------- | ------------------------------------------------------------------ |
| NotoSans-Regular.subset.ttf     | `1f2c5e6a93354f149a1b5251329fe509bdc04010fce8305754352d3d9c73c868` |
| NotoSans-SemiBold.subset.ttf    | `65540b1c04a93f5a2aff906903cf8172cc226992fd6740221191e3c456209400` |
| NotoSansMono-Regular.subset.ttf | `8482f7edca5c421d99a80accd95815112dddefa3cfd93646c868c151d6cdb20f` |
