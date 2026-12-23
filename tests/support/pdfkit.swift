// Opens a password-protected PDF with PDFKit, the framework behind Apple's Preview (MT-132, Tobias
// 2026-12-23). Runs in the job „pdfkit“ on GitHub's macOS runner:
//   swift tests/support/pdfkit.swift <file.pdf> <facts.json>
// The facts come from the test that wrote the PDF (tests/io/pdf.test.ts); fictitious data only.
import AppKit
import Foundation
import PDFKit

struct Facts: Decodable {
  let password: String
  let wrong: String
  let pages: Int
  let text: String
}

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data("FEHLER: \(message)\n".utf8))
  exit(1)
}

let arguments = CommandLine.arguments
guard arguments.count == 3 else { fail("Aufruf: pdfkit.swift <PDF> <JSON>") }
guard let json = FileManager.default.contents(atPath: arguments[2]),
  let facts = try? JSONDecoder().decode(Facts.self, from: json)
else { fail("Die Angaben zur PDF sind nicht lesbar.") }
guard let document = PDFDocument(url: URL(fileURLWithPath: arguments[1])) else {
  fail("PDFKit erkennt die Datei nicht als PDF.")
}

guard document.isEncrypted, document.isLocked else { fail("PDFKit fragt nicht nach dem Kennwort.") }
guard !document.unlock(withPassword: facts.wrong) else { fail("Ein falsches Kennwort öffnet die PDF.") }
guard document.unlock(withPassword: facts.password), !document.isLocked else {
  fail("Das richtige Kennwort öffnet die PDF nicht.")
}
guard document.pageCount == facts.pages else {
  fail("\(document.pageCount) Seiten statt \(facts.pages).")
}
guard let page = document.page(at: 0), page.string?.contains(facts.text) == true else {
  fail("„\(facts.text)“ steht nicht auf der ersten Seite.")
}

// Not only readable, also drawn: the first page has dark pixels.
let picture = page.thumbnail(of: NSSize(width: 400, height: 566), for: .mediaBox)
guard let tiff = picture.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) else {
  fail("Die erste Seite lässt sich nicht zeichnen.")
}
var dark = 0
for y in 0..<bitmap.pixelsHigh {
  for x in 0..<bitmap.pixelsWide {
    if let gray = bitmap.colorAt(x: x, y: y)?.usingColorSpace(.deviceGray), gray.whiteComponent < 0.5 {
      dark += 1
    }
  }
}
guard dark > 100 else { fail("Die erste Seite ist leer gezeichnet (\(dark) dunkle Punkte).") }

print("PDFKit: Kennwort verlangt, falsches abgelehnt, \(document.pageCount) Seiten, \(dark) dunkle Punkte.")
