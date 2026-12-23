import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { db } from './db.ts';
import type { PrState } from '../src/types.ts';

// Shells out via execFileSync (argv array, never a shell string) so a branch
// name can never be interpreted as shell syntax. Never runs on a timer — only
// on demand — since it's a network + external-process call per session.

function run(cmd: string, args: string[], cwd: string): string | null {
  try {
    return execFileSync(cmd, args, { cwd, encoding: 'utf8', timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function isAncestor(branch: string, of: string, cwd: string): boolean {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', branch, of], { cwd, timeout: 8000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function refreshGitStatus(sessionId: string): void {
  const session = db
    .prepare(
      `SELECT s.id, s.git_branch, p.root_path
       FROM sessions s LEFT JOIN projects p ON p.id = s.project_id
       WHERE s.id = ?`
    )
    .get(sessionId) as { id: string; git_branch: string | null; root_path: string | null } | undefined;

  const checkedAt = new Date().toISOString();

  if (!session?.git_branch || !session.root_path || !fs.existsSync(session.root_path)) {
    // Nothing to check (no branch, no project root, or the root no longer exists) —
    // stamp checked_at so the UI shows "checked, nothing to show" rather than retrying forever.
    db.prepare('UPDATE sessions SET git_status_checked_at = ? WHERE id = ?').run(checkedAt, sessionId);
    return;
  }

  const cwd = session.root_path;
  const branch = session.git_branch;

  if (run('git', ['rev-parse', '--is-inside-work-tree'], cwd) !== 'true') {
    db.prepare('UPDATE sessions SET git_status_checked_at = ? WHERE id = ?').run(checkedAt, sessionId);
    return;
  }

  let defaultBranch = run('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], cwd)?.replace(/^origin\//, '') ?? null;
  if (!defaultBranch) {
    defaultBranch = run('git', ['rev-parse', '--verify', 'main'], cwd) ? 'main' : 'master';
  }

  let merged = 0;
  let ahead: number | null = null;
  let behind: number | null = null;

  if (branch === defaultBranch) {
    merged = 1;
    ahead = 0;
    behind = 0;
  } else {
    merged = isAncestor(branch, defaultBranch, cwd) ? 1 : 0;
    const counts = run('git', ['rev-list', '--left-right', '--count', `${defaultBranch}...${branch}`], cwd);
    if (counts) {
      const [b, a] = counts.split(/\s+/).map((n) => parseInt(n, 10));
      behind = Number.isFinite(b) ? b : null;
      ahead = Number.isFinite(a) ? a : null;
    }
  }

  let prNumber: number | null = null;
  let prState: PrState = 'none';
  let prUrl: string | null = null;
  try {
    const out = execFileSync('gh', ['pr', 'view', branch, '--json', 'number,state,url'], {
      cwd,
      encoding: 'utf8',
      timeout: 8000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const pr = JSON.parse(out) as { number: number; state: string; url: string };
    prNumber = pr.number;
    prState = pr.state.toLowerCase() as PrState;
    prUrl = pr.url;
  } catch {
    // No PR, no `gh` auth, or not a GitHub repo — all expected, not failures.
  }

  db.prepare(
    `UPDATE sessions
     SET git_ahead = ?, git_behind = ?, git_merged = ?, pr_number = ?, pr_state = ?, pr_url = ?, git_status_checked_at = ?
     WHERE id = ?`
  ).run(ahead, behind, merged, prNumber, prState, prUrl, checkedAt, sessionId);
}
