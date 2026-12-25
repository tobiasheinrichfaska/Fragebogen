// The end-to-end configuration refuses a forgotten test.only under CI (audit 2026-12-23 cycle 5,
// finding 11): otherwise the CI would run one test and report every other one as passed.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const config = readFileSync('playwright.config.ts', 'utf8');
const all = readFileSync('playwright.alle.config.ts', 'utf8');

describe('playwright configuration', () => {
  it('forbids test.only when running in the CI', () => {
    expect(config).toMatch(/^\s*forbidOnly: !!process\.env\.CI,$/m);
  });

  it('keeps it in the configuration with every test, which spreads the base', () => {
    expect(all).toMatch(/defineConfig\(\{ \.\.\.base,/);
    expect(all).not.toMatch(/forbidOnly/);
  });

  it('has no test.only or describe.only in any spec', () => {
    const specs = readdirSync('tests/e2e', { recursive: true, encoding: 'utf8' }).filter((name) =>
      name.endsWith('.ts'),
    );
    expect(specs.length).toBeGreaterThan(0);
    for (const name of specs) {
      const text = readFileSync(join('tests/e2e', name), 'utf8');
      expect(text, name).not.toMatch(/\b(?:test|describe|it)(?:\.describe)?\.only\s*\(/);
    }
  });
});
