import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CLAUDEPILOT_SCHEMA_SQL } from './schema.ts';
import { SEED_PROJECTS, SEED_SESSIONS } from './seed.ts';
import { classifyFileType } from './jsonlParser.ts';
import type {
  ContextBuildResponse,
  DuplicateMatch,
  FileChangeType,
  FileType,
  PendingTask,
  ProjectMemory,
  ProjectStatus,
  ProjectSummary,
  SearchResponse,
  SearchResult,
  SessionCounts,
  SessionDecision,
  SessionDetail,
  SessionEvent,
  SessionFile,
  SessionListItem,
  SessionStatus,
  SessionSurface,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'claudepilot.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);

// Apply strict schema matching PRD v1.0 (WAL mode + foreign keys + FTS5)
db.exec(CLAUDEPILOT_SCHEMA_SQL);

try {
  fs.chmodSync(DB_PATH, 0o600);
} catch {
  // Best-effort permission hardening (PRD page 9 mitigation)
}

function isoMinusMinutes(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function isoMinusHours(hours: number): string {
  return new Date(Date.now() - hours * 3_600_000).toISOString();
}

export function reindexSessionFts(sessionId: string): void {
  const session = db
    .prepare('SELECT id, title, objective, summary, transcript_text FROM sessions WHERE id = ?')
    .get(sessionId) as
    | {
        id: string;
        title: string;
        objective: string;
        summary: string;
        transcript_text: string;
      }
    | undefined;

  db.prepare('DELETE FROM sessions_fts WHERE session_id = ?').run(sessionId);
  if (!session) return;

  const decisions = db
    .prepare('SELECT decision, rationale FROM session_decisions WHERE session_id = ?')
    .all(sessionId) as Array<{ decision: string; rationale: string }>;
  const files = db
    .prepare('SELECT file_path, file_name FROM session_files WHERE session_id = ?')
    .all(sessionId) as Array<{ file_path: string; file_name: string }>;

  const decisionsText = decisions.map((d) => `${d.decision} ${d.rationale}`).join(' | ');
  const filesText = files.map((f) => `${f.file_path} ${f.file_name}`).join(' | ');

  db.prepare(
    `INSERT INTO sessions_fts (session_id, title, objective, summary, decisions_text, files_text, transcript_text)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    session.id,
    session.title || '',
    session.objective || '',
    session.summary || '',
    decisionsText,
    filesText,
    session.transcript_text || ''
  );
}

export function seedDatabaseIfEmpty(): void {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number };
  if (countRow.c > 0) return;

  const insertProject = db.prepare(
    `INSERT OR IGNORE INTO projects (id, name, root_path, status, architecture, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  for (const p of SEED_PROJECTS) {
    const ts = isoMinusHours(p.createdOffsetHours);
    insertProject.run(p.id, p.name, p.root_path, p.status, p.architecture, ts, ts);
  }

  const insertSession = db.prepare(
    `INSERT OR IGNORE INTO sessions (
      id, claude_id, project_id, surface, title, status, objective, summary,
      transcript_path, transcript_text, git_branch, git_commit, git_diff_stat,
      git_diff_preview, error_message, last_event_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertDecision = db.prepare(
    `INSERT INTO session_decisions (session_id, decision, rationale, created_at)
     VALUES (?, ?, ?, ?)`
  );
  const insertFile = db.prepare(
    `INSERT INTO session_files (session_id, file_path, file_name, file_type, change_type, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertTask = db.prepare(
    `INSERT INTO pending_tasks (session_id, project_id, description, is_done, created_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  const insertEvent = db.prepare(
    `INSERT INTO session_events (session_id, event_type, payload_json, created_at)
     VALUES (?, ?, ?, ?)`
  );

  for (const s of SEED_SESSIONS) {
    const createdAt = isoMinusHours(s.createdOffsetHours);
    const lastEventAt = isoMinusMinutes(s.lastEventOffsetMins);
    insertSession.run(
      s.id,
      s.claude_id,
      s.project_id,
      s.surface,
      s.title,
      s.status,
      s.objective,
      s.summary,
      s.transcript_path,
      s.transcript_text,
      s.git_branch,
      s.git_commit,
      s.git_diff_stat,
      s.git_diff_preview,
      s.error_message,
      lastEventAt,
      createdAt,
      lastEventAt
    );

    for (const d of s.decisions) {
      insertDecision.run(s.id, d.decision, d.rationale, lastEventAt);
    }
    for (const f of s.files) {
      insertFile.run(s.id, f.file_path, f.file_name, f.file_type, f.change_type, lastEventAt);
    }
    for (const t of s.tasks) {
      insertTask.run(s.id, s.project_id, t.description, t.is_done, lastEventAt);
    }
    for (const e of s.events) {
      insertEvent.run(s.id, e.event_type, JSON.stringify(e.payload), isoMinusMinutes(e.offsetMins));
    }

    reindexSessionFts(s.id);
  }
}

export function resetDemoData(): void {
  db.exec(`
    DELETE FROM session_events;
    DELETE FROM session_decisions;
    DELETE FROM session_files;
    DELETE FROM pending_tasks;
    DELETE FROM sessions_fts;
    DELETE FROM sessions;
    DELETE FROM projects;
    DELETE FROM sync_state;
  `);
  seedDatabaseIfEmpty();
}

export function clearAllData(): void {
  db.exec(`
    DELETE FROM session_events;
    DELETE FROM session_decisions;
    DELETE FROM session_files;
    DELETE FROM pending_tasks;
    DELETE FROM sessions_fts;
    DELETE FROM sessions;
    DELETE FROM projects;
    DELETE FROM sync_state;
  `);
}

seedDatabaseIfEmpty();

export function getSessionCounts(): SessionCounts {
  const rows = db
    .prepare('SELECT status, COUNT(*) as c FROM sessions GROUP BY status')
    .all() as Array<{ status: SessionStatus; c: number }>;

  const counts: SessionCounts = {
    total: 0,
    started: 0,
    working: 0,
    waiting_for_input: 0,
    idle_stopped: 0,
    completed: 0,
    error: 0,
    open_tasks: 0,
  };

  for (const r of rows) {
    counts.total += r.c;
    if (r.status in counts) {
      counts[r.status] = r.c;
    }
  }

  const openTaskRow = db
    .prepare('SELECT COUNT(*) as c FROM pending_tasks WHERE is_done = 0')
    .get() as { c: number };
  counts.open_tasks = openTaskRow.c;

  return counts;
}

export function listSessions(filters: {
  status?: string;
  projectId?: string;
  surface?: string;
  q?: string;
}): { sessions: SessionListItem[]; counts: SessionCounts } {
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.status && filters.status !== 'all') {
    if (filters.status === 'active') {
      where.push("s.status IN ('started', 'working', 'waiting_for_input')");
    } else {
      where.push('s.status = ?');
      params.push(filters.status);
    }
  }
  if (filters.projectId && filters.projectId !== 'all') {
    where.push('s.project_id = ?');
    params.push(filters.projectId);
  }
  if (filters.surface && filters.surface !== 'all') {
    where.push('s.surface = ?');
    params.push(filters.surface);
  }
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim()}%`;
    where.push(
      '(s.id LIKE ? OR s.title LIKE ? OR s.objective LIKE ? OR s.summary LIKE ? OR COALESCE(s.git_branch, \'\') LIKE ?)'
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `
    SELECT
      s.id, s.claude_id, s.project_id, p.name as project_name,
      s.surface, s.title, s.status, s.objective, s.summary,
      s.transcript_path, s.git_branch, s.git_commit, s.git_diff_stat,
      s.error_message, s.last_event_at, s.created_at, s.updated_at,
      (SELECT COUNT(*) FROM session_decisions d WHERE d.session_id = s.id) as decision_count,
      (SELECT COUNT(*) FROM session_files f WHERE f.session_id = s.id) as file_count,
      (SELECT COUNT(*) FROM pending_tasks t WHERE t.session_id = s.id AND t.is_done = 0) as open_task_count
    FROM sessions s
    LEFT JOIN projects p ON p.id = s.project_id
    ${whereClause}
    ORDER BY
      CASE s.status
        WHEN 'error' THEN 0
        WHEN 'waiting_for_input' THEN 1
        WHEN 'working' THEN 2
        WHEN 'started' THEN 3
        WHEN 'idle_stopped' THEN 4
        ELSE 5
      END,
      s.last_event_at DESC
  `;

  const sessions = db.prepare(sql).all(...params) as unknown as SessionListItem[];
  return { sessions, counts: getSessionCounts() };
}

export function getSessionDetail(sessionId: string): SessionDetail | null {
  const row = db
    .prepare(
      `SELECT
        s.id, s.claude_id, s.project_id, p.name as project_name,
        s.surface, s.title, s.status, s.objective, s.summary,
        s.transcript_path, s.transcript_text, s.git_branch, s.git_commit,
        s.git_diff_stat, s.git_diff_preview, s.error_message,
        s.last_event_at, s.created_at, s.updated_at,
        (SELECT COUNT(*) FROM session_decisions d WHERE d.session_id = s.id) as decision_count,
        (SELECT COUNT(*) FROM session_files f WHERE f.session_id = s.id) as file_count,
        (SELECT COUNT(*) FROM pending_tasks t WHERE t.session_id = s.id AND t.is_done = 0) as open_task_count
      FROM sessions s
      LEFT JOIN projects p ON p.id = s.project_id
      WHERE s.id = ?`
    )
    .get(sessionId) as unknown as (SessionListItem & {
      git_diff_preview: string | null;
      transcript_text: string;
    }) | undefined;

  if (!row) return null;

  const decisions = db
    .prepare('SELECT id, session_id, decision, rationale, created_at FROM session_decisions WHERE session_id = ? ORDER BY id DESC')
    .all(sessionId) as unknown as SessionDecision[];

  const files = db
    .prepare('SELECT id, session_id, file_path, file_name, file_type, change_type, recorded_at FROM session_files WHERE session_id = ? ORDER BY recorded_at DESC')
    .all(sessionId) as unknown as SessionFile[];

  const tasks = db
    .prepare('SELECT id, session_id, project_id, description, is_done, created_at FROM pending_tasks WHERE session_id = ? ORDER BY is_done ASC, id DESC')
    .all(sessionId) as unknown as PendingTask[];

  const events = db
    .prepare('SELECT id, session_id, event_type, payload_json, created_at FROM session_events WHERE session_id = ? ORDER BY id DESC LIMIT 40')
    .all(sessionId) as unknown as SessionEvent[];

  return {
    ...row,
    decisions,
    files,
    tasks,
    events,
    resume_command: `claude --resume ${row.claude_id}`,
  };
}

export function generateSessionId(projectId: string | null): string {
  const rawPrefix = projectId
    ? projectId.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase()
    : 'SES';
  const prefix = rawPrefix.length >= 2 ? rawPrefix : 'SES';

  const existing = db
    .prepare('SELECT id FROM sessions WHERE id LIKE ?')
    .all(`${prefix}-%`) as Array<{ id: string }>;
  let maxNum = 0;
  for (const r of existing) {
    const match = r.id.match(/-(\d+)$/);
    if (match) {
      maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

export function createSession(input: {
  claude_id?: string;
  project_id?: string | null;
  surface: SessionSurface;
  title: string;
  status?: SessionStatus;
  objective?: string;
  summary?: string;
  transcript_path?: string | null;
  transcript_text?: string;
  git_branch?: string | null;
  files?: Array<{ file_path: string; file_name?: string; file_type?: FileType; change_type?: FileChangeType }>;
  decisions?: Array<{ decision: string; rationale?: string }>;
  tasks?: Array<{ description: string }>;
}): SessionDetail {
  const projectId = input.project_id || null;
  if (projectId) {
    const projExists = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
    if (!projExists) {
      throw new Error(`Project "${projectId}" not found.`);
    }
  }

  const claudeId = (input.claude_id && input.claude_id.trim()) || crypto.randomUUID();
  const existingByClaudeId = db
    .prepare('SELECT id FROM sessions WHERE claude_id = ?')
    .get(claudeId) as { id: string } | undefined;

  const id = existingByClaudeId ? existingByClaudeId.id : generateSessionId(projectId);
  const now = new Date().toISOString();

  if (!existingByClaudeId) {
    db.prepare(
      `INSERT INTO sessions (
        id, claude_id, project_id, surface, title, status, objective, summary,
        transcript_path, transcript_text, git_branch, last_event_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      claudeId,
      projectId,
      input.surface,
      input.title.trim(),
      input.status ?? 'started',
      (input.objective ?? '').trim(),
      (input.summary ?? '').trim(),
      input.transcript_path ?? null,
      input.transcript_text ?? '',
      input.git_branch ?? null,
      now,
      now,
      now
    );

    db.prepare(
      `INSERT INTO session_events (session_id, event_type, payload_json, created_at)
       VALUES (?, 'SessionStart', ?, ?)`
    ).run(id, JSON.stringify({ surface: input.surface, source: 'manual_or_import' }), now);
  } else {
    db.prepare(
      `UPDATE sessions
       SET title = ?, objective = ?, summary = ?, transcript_text = ?, last_event_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.title.trim(),
      (input.objective ?? '').trim(),
      (input.summary ?? '').trim(),
      input.transcript_text ?? '',
      now,
      now,
      id
    );
  }

  if (input.files && input.files.length > 0) {
    const insertFile = db.prepare(
      `INSERT INTO session_files (session_id, file_path, file_name, file_type, change_type, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const f of input.files) {
      const fileName = f.file_name || path.basename(f.file_path) || f.file_path;
      insertFile.run(
        id,
        f.file_path,
        fileName,
        f.file_type || classifyFileType(f.file_path),
        f.change_type || 'analyzed',
        now
      );
    }
  }

  if (input.decisions && input.decisions.length > 0) {
    const insertDec = db.prepare(
      `INSERT INTO session_decisions (session_id, decision, rationale, created_at)
       VALUES (?, ?, ?, ?)`
    );
    for (const d of input.decisions) {
      insertDec.run(id, d.decision, d.rationale ?? '', now);
    }
  }

  if (input.tasks && input.tasks.length > 0) {
    const insertTask = db.prepare(
      `INSERT INTO pending_tasks (session_id, project_id, description, is_done, created_at)
       VALUES (?, ?, ?, 0, ?)`
    );
    for (const t of input.tasks) {
      insertTask.run(id, projectId, t.description, now);
    }
  }

  reindexSessionFts(id);
  const detail = getSessionDetail(id);
  if (!detail) throw new Error('Failed to load created session.');
  return detail;
}

export function listProjects(): ProjectSummary[] {
  const rows = db
    .prepare(
      `SELECT
        p.id, p.name, p.root_path, p.status, p.architecture, p.created_at, p.updated_at,
        (SELECT COUNT(*) FROM sessions s WHERE s.project_id = p.id) as session_count,
        (SELECT COUNT(*) FROM sessions s WHERE s.project_id = p.id AND s.status IN ('started','working')) as active_count,
        (SELECT COUNT(*) FROM sessions s WHERE s.project_id = p.id AND s.status = 'waiting_for_input') as waiting_count,
        (SELECT COUNT(*) FROM sessions s WHERE s.project_id = p.id AND s.status = 'completed') as completed_count,
        (SELECT COUNT(*) FROM session_files f JOIN sessions s ON s.id = f.session_id WHERE s.project_id = p.id) as file_count,
        (SELECT COUNT(*) FROM session_decisions d JOIN sessions s ON s.id = d.session_id WHERE s.project_id = p.id) as decision_count,
        (SELECT COUNT(*) FROM pending_tasks t WHERE t.project_id = p.id AND t.is_done = 0) as open_task_count
      FROM projects p
      ORDER BY p.updated_at DESC, p.name ASC`
    )
    .all() as unknown as Array<Omit<ProjectSummary, 'key_decisions'>>;

  const decStmt = db.prepare(
    `SELECT d.id, d.session_id, d.decision, d.rationale
     FROM session_decisions d
     JOIN sessions s ON s.id = d.session_id
     WHERE s.project_id = ?
     ORDER BY d.id DESC
     LIMIT 3`
  );

  return rows.map((r) => ({
    ...r,
    key_decisions: decStmt.all(r.id) as unknown as ProjectSummary['key_decisions'],
  }));
}

export function getProjectMemory(projectId: string): ProjectMemory | null {
  const projects = listProjects();
  const project = projects.find((p) => p.id === projectId);
  if (!project) return null;

  const { sessions } = listSessions({ projectId });

  const decisions = db
    .prepare(
      `SELECT d.id, d.session_id, d.decision, d.rationale, d.created_at, s.title as session_title
       FROM session_decisions d
       JOIN sessions s ON s.id = d.session_id
       WHERE s.project_id = ?
       ORDER BY d.id DESC`
    )
    .all(projectId) as unknown as Array<SessionDecision & { session_title: string }>;

  const files = listFiles({ projectId });
  const tasks = listTasks({ projectId });

  return { project, sessions, decisions, files, tasks };
}

export function createProject(input: {
  name: string;
  root_path?: string;
  status?: ProjectStatus;
  architecture?: string;
}): ProjectSummary {
  const slugBase = input.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  let id = slugBase || `proj-${crypto.randomBytes(3).toString('hex')}`;
  if (db.prepare('SELECT id FROM projects WHERE id = ?').get(id)) {
    id = `${id}-${crypto.randomBytes(2).toString('hex')}`;
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO projects (id, name, root_path, status, architecture, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.name.trim(),
    (input.root_path ?? '').trim(),
    input.status ?? 'active',
    (input.architecture ?? '').trim(),
    now,
    now
  );

  const proj = listProjects().find((p) => p.id === id);
  if (!proj) throw new Error('Failed to load created project.');
  return proj;
}

export function listFiles(filters: {
  projectId?: string;
  fileType?: string;
  changeType?: string;
  q?: string;
}): SessionFile[] {
  const where: string[] = [];
  const params: string[] = [];

  if (filters.projectId && filters.projectId !== 'all') {
    where.push('s.project_id = ?');
    params.push(filters.projectId);
  }
  if (filters.fileType && filters.fileType !== 'all') {
    where.push('f.file_type = ?');
    params.push(filters.fileType);
  }
  if (filters.changeType && filters.changeType !== 'all') {
    where.push('f.change_type = ?');
    params.push(filters.changeType);
  }
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim()}%`;
    where.push('(f.file_path LIKE ? OR f.file_name LIKE ? OR s.title LIKE ?)');
    params.push(pattern, pattern, pattern);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT
        f.id, f.session_id, s.title as session_title,
        s.project_id, p.name as project_name,
        f.file_path, f.file_name, f.file_type, f.change_type, f.recorded_at
      FROM session_files f
      JOIN sessions s ON s.id = f.session_id
      LEFT JOIN projects p ON p.id = s.project_id
      ${whereClause}
      ORDER BY f.recorded_at DESC`
    )
    .all(...params) as unknown as SessionFile[];
}

export function listTasks(filters: { projectId?: string; done?: string }): PendingTask[] {
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters.projectId && filters.projectId !== 'all') {
    where.push('t.project_id = ?');
    params.push(filters.projectId);
  }
  if (filters.done === '0' || filters.done === 'open') {
    where.push('t.is_done = 0');
  } else if (filters.done === '1' || filters.done === 'done') {
    where.push('t.is_done = 1');
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT
        t.id, t.session_id, s.title as session_title, s.status as session_status,
        t.project_id, p.name as project_name,
        t.description, t.is_done, t.created_at
      FROM pending_tasks t
      LEFT JOIN sessions s ON s.id = t.session_id
      LEFT JOIN projects p ON p.id = t.project_id
      ${whereClause}
      ORDER BY t.is_done ASC, t.created_at DESC`
    )
    .all(...params) as unknown as PendingTask[];
}

function sanitizeFtsTokens(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 8);
}

function makePlainSnippet(text: string, tokens: string[], maxLen = 180): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  let bestIdx = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
      bestIdx = idx;
    }
  }
  if (bestIdx === -1 || clean.length <= maxLen) {
    return clean.length <= maxLen ? clean : clean.slice(0, maxLen - 1) + '…';
  }
  const start = Math.max(0, bestIdx - 48);
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

export function searchFts(rawQuery: string): SearchResponse {
  const t0 = performance.now();
  const q = rawQuery.trim();
  const tokens = sanitizeFtsTokens(q);

  if (tokens.length === 0) {
    const recent = listSessions({}).sessions.slice(0, 8);
    const results: SearchResult[] = recent.map((s) => ({
      session_id: s.id,
      title: s.title,
      project_id: s.project_id,
      project_name: s.project_name,
      surface: s.surface,
      status: s.status,
      objective: s.objective,
      summary: s.summary,
      last_event_at: s.last_event_at,
      matched_field: 'summary',
      snippet_text: s.summary || s.objective,
      highlight_terms: [],
      rank: 0,
    }));
    return {
      query: q,
      latency_ms: Math.max(0.1, Number((performance.now() - t0).toFixed(2))),
      results,
    };
  }

  const ftsQuery = tokens.map((tok) => `"${tok}"*`).join(' OR ');

  const rows = db
    .prepare(
      `SELECT
        f.session_id,
        f.title,
        f.objective,
        f.summary,
        f.decisions_text,
        f.files_text,
        f.transcript_text,
        bm25(sessions_fts, 4.0, 2.5, 2.0, 2.0, 1.5, 1.0) as rank,
        s.project_id,
        p.name as project_name,
        s.surface,
        s.status,
        s.last_event_at
      FROM sessions_fts f
      JOIN sessions s ON s.id = f.session_id
      LEFT JOIN projects p ON p.id = s.project_id
      WHERE sessions_fts MATCH ?
      ORDER BY rank
      LIMIT 25`
    )
    .all(ftsQuery) as unknown as Array<{
      session_id: string;
      title: string;
      objective: string;
      summary: string;
      decisions_text: string;
      files_text: string;
      transcript_text: string;
      rank: number;
      project_id: string | null;
      project_name: string | null;
      surface: SessionSurface;
      status: SessionStatus;
      last_event_at: string;
    }>;

  const results: SearchResult[] = rows.map((row) => {
    const candidates: Array<{ field: SearchResult['matched_field']; text: string }> = [
      { field: 'title', text: row.title },
      { field: 'decisions', text: row.decisions_text },
      { field: 'files', text: row.files_text },
      { field: 'summary', text: row.summary },
      { field: 'objective', text: row.objective },
      { field: 'transcript', text: row.transcript_text },
    ];

    let matched = candidates.find((c) =>
      tokens.some((tok) => (c.text || '').toLowerCase().includes(tok))
    );
    if (!matched) matched = candidates[3];

    return {
      session_id: row.session_id,
      title: row.title,
      project_id: row.project_id,
      project_name: row.project_name,
      surface: row.surface,
      status: row.status,
      objective: row.objective,
      summary: row.summary,
      last_event_at: row.last_event_at,
      matched_field: matched.field,
      snippet_text: makePlainSnippet(matched.text || row.summary || row.objective, tokens),
      highlight_terms: tokens,
      rank: Number(row.rank.toFixed(3)),
    };
  });

  return {
    query: q,
    latency_ms: Math.max(0.1, Number((performance.now() - t0).toFixed(2))),
    results,
  };
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'about',
  'add', 'new', 'use', 'using', 'make', 'build', 'need', 'needs', 'should',
  'have', 'has', 'was', 'were', 'will', 'would', 'could', 'when', 'where',
  'what', 'under', 'over', 'after', 'before', 'via', 'all', 'not', 'but',
]);

function extractKeywords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  return new Set(words);
}

export function detectDuplicateTasks(promptText: string, excludeProjectId?: string): DuplicateMatch[] {
  const promptWords = extractKeywords(promptText);
  if (promptWords.size < 2) return [];

  const sessions = db
    .prepare(
      `SELECT s.id, s.title, s.objective, s.summary, s.status, s.surface, s.project_id, p.name as project_name
       FROM sessions s
       LEFT JOIN projects p ON p.id = s.project_id`
    )
    .all() as unknown as Array<{
      id: string;
      title: string;
      objective: string;
      summary: string;
      status: SessionStatus;
      surface: SessionSurface;
      project_id: string | null;
      project_name: string | null;
    }>;

  const matches: DuplicateMatch[] = [];

  for (const s of sessions) {
    const corpusWords = extractKeywords(`${s.title} ${s.objective} ${s.summary}`);
    const overlap: string[] = [];
    for (const word of promptWords) {
      if (corpusWords.has(word)) overlap.push(word);
    }
    if (overlap.length < 2) continue;

    // Weighted containment + Jaccard score
    const containment = overlap.length / promptWords.size;
    const unionSize = new Set([...promptWords, ...corpusWords]).size;
    const jaccard = overlap.length / Math.max(1, unionSize);
    const sameProjectBoost = excludeProjectId && s.project_id === excludeProjectId ? 0.08 : 0;
    const score = Math.min(0.99, containment * 0.65 + jaccard * 0.35 + sameProjectBoost);

    if (score >= 0.34) {
      matches.push({
        session_id: s.id,
        title: s.title,
        status: s.status,
        surface: s.surface,
        project_name: s.project_name,
        similarity: Math.round(score * 100),
        matched_terms: overlap.slice(0, 6),
        summary: s.summary || s.objective,
      });
    }
  }

  return matches.sort((a, b) => b.similarity - a.similarity).slice(0, 3);
}

export function buildContextPackage(input: {
  projectId: string;
  task: string;
  sessionIds: string[];
  includeDecisions?: boolean;
  includeFiles?: boolean;
  includeTasks?: boolean;
}): ContextBuildResponse {
  const project = db
    .prepare('SELECT id, name FROM projects WHERE id = ?')
    .get(input.projectId) as { id: string; name: string } | undefined;

  if (!project) {
    throw new Error('Project not found.');
  }

  const includeDecisions = input.includeDecisions !== false;
  const includeFiles = input.includeFiles !== false;
  const includeTasks = input.includeTasks !== false;

  const uniqueIds = Array.from(new Set(input.sessionIds)).filter(Boolean);
  const sessions: Array<{
    id: string;
    title: string;
    summary: string;
    objective: string;
    transcript_text: string;
  }> = [];

  if (uniqueIds.length > 0) {
    const placeholders = uniqueIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT id, title, summary, objective, transcript_text
         FROM sessions
         WHERE id IN (${placeholders}) AND project_id = ?
         ORDER BY last_event_at DESC`
      )
      .all(...uniqueIds, input.projectId) as unknown as typeof sessions;
    sessions.push(...rows);
  }

  const decisions: string[] = [];
  const filePaths = new Set<string>();
  const pendingTasks: string[] = [];
  let rawTranscriptChars = 0;

  for (const s of sessions) {
    rawTranscriptChars += (s.transcript_text || '').length + 1800; // Realistic overhead vs raw JSONL
    if (includeDecisions) {
      const decs = db
        .prepare('SELECT decision FROM session_decisions WHERE session_id = ? ORDER BY id ASC')
        .all(s.id) as Array<{ decision: string }>;
      for (const d of decs) {
        if (!decisions.includes(d.decision)) decisions.push(d.decision);
      }
    }
    if (includeFiles) {
      const files = db
        .prepare('SELECT file_path FROM session_files WHERE session_id = ? ORDER BY id ASC')
        .all(s.id) as Array<{ file_path: string }>;
      for (const f of files) {
        filePaths.add(f.file_path);
      }
    }
    if (includeTasks) {
      const tasks = db
        .prepare('SELECT description FROM pending_tasks WHERE session_id = ? AND is_done = 0 ORDER BY id ASC')
        .all(s.id) as Array<{ description: string }>;
      for (const t of tasks) {
        if (!pendingTasks.includes(t.description)) pendingTasks.push(t.description);
      }
    }
  }

  const mdSections: string[] = [`# Context Package: ${project.name}`, ''];
  mdSections.push('## New Task');
  mdSections.push(input.task.trim() || 'Describe your next engineering objective.');
  mdSections.push('');

  mdSections.push('## Relevant Past Sessions');
  if (sessions.length > 0) {
    for (const s of sessions) {
      mdSections.push(`- **${s.id} (${s.title})**: ${s.summary || s.objective}`);
    }
  } else {
    mdSections.push('- _No past sessions selected._');
  }

  if (includeDecisions && decisions.length > 0) {
    mdSections.push('', '## Key Technical Decisions');
    for (const d of decisions) {
      mdSections.push(`- ${d}`);
    }
  }

  if (includeFiles && filePaths.size > 0) {
    mdSections.push('', '## Existing Files to Reference');
    for (const fp of filePaths) {
      mdSections.push(`- \`${fp}\``);
    }
  }

  if (includeTasks && pendingTasks.length > 0) {
    mdSections.push('', '## Pending Tasks');
    for (const t of pendingTasks) {
      mdSections.push(`- [ ] ${t}`);
    }
  }

  const markdown = mdSections.join('\n');
  const estimatedTokens = Math.max(1, Math.round(markdown.length / 4));
  const rawTokens = Math.max(estimatedTokens + 120, Math.round(rawTranscriptChars / 4));
  const savingsPct = Math.max(0, Math.min(99, Math.round((1 - estimatedTokens / rawTokens) * 100)));

  return {
    project_id: project.id,
    project_name: project.name,
    markdown,
    estimated_tokens: estimatedTokens,
    raw_transcript_tokens: rawTokens,
    savings_pct: savingsPct,
    included_sessions: sessions.map((s) => s.id),
    decision_count: decisions.length,
    file_count: filePaths.size,
    pending_task_count: pendingTasks.length,
    duplicates: detectDuplicateTasks(input.task, input.projectId),
  };
}
