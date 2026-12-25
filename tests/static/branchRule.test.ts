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

  describe('workflow', () => {
    const read = (name: string) =>
      readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8');
    const workflow = read('zweigregel.yml');
    const job = workflow.split(/^ {2}(?=[a-z0-9]+:$)/m).find((p) => p.startsWith('branches:'));

    it('runs for every pull request, again when it is retargeted', () => {
      expect(workflow).toMatch(
        /^on:\n {2}pull_request:\n {4}types: \[opened, synchronize, reopened, edited\]\n/m,
      );
      expect(workflow).toMatch(/^permissions:\n {2}contents: read\n/m);
      expect(job).toContain('name: Zweigregel');
      expect(job).toContain('node deploy/branchRule.ts');
      for (const name of ['PR_BASE', 'PR_HEAD', 'REPO', 'PR_HEAD_REPO']) {
        expect(job).toContain(`${name}: \${{ github.`);
      }
    });

    // Audit 2026-12-23 (finding 1): the job ran the pull request's own script, so a pull request
    // into main could loosen the rule it was judged by.
    it('takes the rule from the base commit, not from the pull request', () => {
      expect(job).toContain('ref: ${{ github.event.pull_request.base.sha }}');
      expect(job).toContain('persist-credentials: false');
      expect(job).toContain('sparse-checkout: deploy');
      const uses = job?.match(/uses: \S+/g) ?? [];
      expect(uses).toHaveLength(2);
      for (const use of uses) expect(use).toMatch(/@[0-9a-f]{40}$/);
    });

    it('is no longer a job of the test workflow', () => {
      expect(read('tests.yml')).not.toMatch(/^ {2}branches:$/m);
      expect(read('tests.yml')).not.toContain('branchRule');
    });
  });
});
