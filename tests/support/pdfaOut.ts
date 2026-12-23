// The PDF/A check of the CI (veraPDF, Tobias 2026-11-14 „A ja“): with PDFA_OUT set, the PDF tests
// keep the PDFs they wrote there, so the workflow validates exactly what the app writes. Without it
// nothing is written. Fictitious data only — the CI logs are public.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Writes `bytes` as `name` into the folder PDFA_OUT names; does nothing without it. */
export function keepForPdfa(name: string, bytes: Uint8Array): void {
  keep(process.env.PDFA_OUT, name, bytes);
}

/**
 * The same for the protected PDF (PROTECTED_OUT), which claims no PDF/A: Apple's PDFKit opens it in
 * the job „pdfkit“ (pdfkit.swift) with the facts written next to it.
 */
export function keepProtected(name: string, bytes: Uint8Array, facts: object): void {
  keep(process.env.PROTECTED_OUT, `${name}.pdf`, bytes);
  keep(process.env.PROTECTED_OUT, `${name}.json`, JSON.stringify(facts));
}

function keep(folder: string | undefined, name: string, content: Uint8Array | string): void {
  if (folder === undefined || folder === '') return;
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), content);
}
