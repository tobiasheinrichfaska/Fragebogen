// Branch rule (CLAUDE.md, „Branches“): only the branch „test“ of this repository may be merged into
// „main“. The job „Zweigregel“ of .github/workflows/zweigregel.yml runs it for every pull request,
// also a retargeted one, from the pull request's base commit — a pull request cannot change it.
//   node deploy/branchRule.ts   (PR_BASE, PR_HEAD, REPO, PR_HEAD_REPO from the workflow)
import { pathToFileURL } from 'node:url';

export const ALLOWED_SOURCES: Readonly<Record<string, readonly string[]>> = { main: ['test'] };

export interface PullRequest {
  readonly base: string;
  readonly head: string;
  readonly repo: string;
  readonly headRepo: string;
}

export function branchRule(pr: PullRequest): { ok: boolean; message: string } {
  const allowed = Object.hasOwn(ALLOWED_SOURCES, pr.base) ? ALLOWED_SOURCES[pr.base] : undefined;
  if (!allowed) return { ok: true, message: `Ziel „${pr.base}“: keine Einschränkung.` };
  if (pr.headRepo !== pr.repo || !allowed.includes(pr.head)) {
    return {
      ok: false,
      message:
        `Nach „${pr.base}“ darf nur „${allowed.join('“, „')}“ aus diesem Repo, nicht „${pr.head}“. ` +
        'Den Pull Request auf „test“ richten.',
    };
  }
  return { ok: true, message: `„${pr.head}“ darf nach „${pr.base}“.` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = branchRule({
    base: process.env.PR_BASE ?? '',
    head: process.env.PR_HEAD ?? '',
    repo: process.env.REPO ?? '',
    headRepo: process.env.PR_HEAD_REPO ?? '',
  });
  console.log(result.message);
  process.exit(result.ok ? 0 : 1);
}
