// The branch rule (audit 2026-12-22, finding 9): a pull request into main comes from test of this
// repository; the workflow runs the rule for every pull request.
import { readFileSync } from 'node:fs';
import { branchRule } from '../../deploy/branchRule.ts';

const REPO = 'owner/Fragebogen';
const pr = (base: string, head: string, headRepo = REPO) => ({ base, head, repo: REPO, headRepo });

describe('branch rule', () => {
  it('lets test into main', () => {
    expect(branchRule(pr('main', 'test')).ok).toBe(true);
  });

  it.each(['feature/x', 'refine/2026-12-22', 'main', ''])('refuses %s into main', (head) => {
    const result = branchRule(pr('main', head));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Den Pull Request auf „test“ richten.');
  });

  it('refuses a branch test of a fork into main', () => {
    expect(branchRule(pr('main', 'test', 'someone/Fragebogen')).ok).toBe(false);
  });

  it.each(['test', 'feature/x', 'constructor'])('leaves a pull request into %s alone', (base) => {
    expect(branchRule(pr(base, 'feature/y', 'someone/Fragebogen')).ok).toBe(true);
  });

  it('runs for every pull request in the workflow', () => {
    const workflow = readFileSync(
      new URL('../../.github/workflows/tests.yml', import.meta.url),
      'utf8',
    );
    const job = workflow
      .split(/^ {2}(?=[a-z0-9]+:$)/m)
      .find((part) => part.startsWith('branches:'));
    expect(job).toContain("if: github.event_name == 'pull_request'");
    expect(job).toContain('node deploy/branchRule.ts');
    for (const name of ['PR_BASE', 'PR_HEAD', 'REPO', 'PR_HEAD_REPO']) expect(job).toContain(name);
  });
});
