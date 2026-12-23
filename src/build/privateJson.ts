// Reading the private configuration files (config/*.local.json). They come from the private
// companion repository, but a published build runs in a public repository whose log everyone can
// read: nothing of their content may reach an error message (audit 2026-12-23).
import { readFileSync } from 'node:fs';

/** The parsed file; an error names the file only — the parser's own message quotes the text. */
export function readPrivateJson(url: URL, name: string): unknown {
  const text = readFileSync(url, 'utf8');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // never pass the parser's message on, not as `cause` either
    throw new Error(`${name}: kein gültiges JSON`);
  }
}

/** The schema issues of a private file; in the CI their number only, the paths may name fields. */
export function privateIssues(name: string, issues: readonly unknown[], ci: boolean): string {
  return ci
    ? `${name}: ${issues.length} Fehler – ein Build am eigenen Rechner nennt sie`
    : `${name}: ${JSON.stringify(issues)}`;
}
