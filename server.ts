import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  buildContextPackage,
  cleanupHealthFinding,
  clearAllData,
  createProject,
  createSession,
  db,
  detectDuplicateTasks,
  getHealthDiagnostics,
  getProjectMemory,
  getSessionCounts,
  getSessionDetail,
  getUsageSummary,
  listFiles,
  listProjects,
  listSessions,
  listTasks,
  reindexSessionFts,
  resetDemoData,
  searchFts,
  upsertDelegations,
  upsertModelUsage,
  upsertToolInventory,
} from './server/db.ts';
import { ClaudeLocalSync } from './server/claudeSync.ts';
import { refreshGitStatus } from './server/gitStatus.ts';
import { parseJsonlTranscript } from './server/jsonlParser.ts';
import { CLAUDEPILOT_SCHEMA_SQL } from './server/schema.ts';
import type {
  FileChangeType,
  FileType,
  HealthCategory,
  HookEventResponse,
  HookEventType,
  ProjectStatus,
  SessionStatus,
  SessionSurface,
} from './src/types.ts';

const VALID_STATUSES = new Set<SessionStatus>([
  'started',
  'working',
  'waiting_for_input',
  'idle_stopped',
  'completed',
  'error',
]);

const VALID_SURFACES = new Set<SessionSurface>(['cli', 'desktop', 'vscode']);
const VALID_PROJECT_STATUSES = new Set<ProjectStatus>(['active', 'in_progress', 'research', 'completed']);
const VALID_FILE_TYPES = new Set<FileType>(['source', 'docs', 'database', 'config']);
const VALID_CHANGE_TYPES = new Set<FileChangeType>(['created', 'modified', 'analyzed']);
const VALID_HOOK_EVENTS = new Set<HookEventType>([
  'SessionStart',
  'UserPromptSubmit',
  'PostToolUse',
  'Notification',
  'Stop',
  'SessionEnd',
]);

function str(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

// Live SSE clients for real-time hook notifications & table updates
const sseClients = new Set<Response>();

function broadcastEvent(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Start realtime read-only watcher on ~/.claude/projects/ (or CLAUDE_PROJECTS_DIR)
  const localSync = new ClaudeLocalSync(({ syncedCount, sessionIds }) => {
    broadcastEvent('session_updated', {
      source: 'local_jsonl',
      syncedCount,
      sessionIds,
      counts: getSessionCounts(),
    });
  });
  localSync.start();

  // --- SSE Live Stream ---
  app.get('/api/events/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // --- Sessions ---
  app.get('/api/sessions', (req, res) => {
    try {
      const result = listSessions({
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        surface: typeof req.query.surface === 'string' ? req.query.surface : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list sessions.' });
    }
  });

  app.get('/api/sessions/:id', (req, res) => {
    const detail = getSessionDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json(detail);
  });

  app.post('/api/sessions', (req, res) => {
    try {
      const title = str(req.body?.title, 160);
      if (!title) {
        res.status(400).json({ error: 'Session title is required.' });
        return;
      }
      const surfaceRaw = str(req.body?.surface, 20) as SessionSurface;
      const surface: SessionSurface = VALID_SURFACES.has(surfaceRaw) ? surfaceRaw : 'cli';
      const statusRaw = str(req.body?.status, 30) as SessionStatus;
      const status: SessionStatus = VALID_STATUSES.has(statusRaw) ? statusRaw : 'started';
      const projectId = str(req.body?.project_id, 80) || null;
      const objective = str(req.body?.objective, 1000);
      const summary = str(req.body?.summary, 1000);
      const gitBranch = str(req.body?.git_branch, 120) || null;
      const claudeId = str(req.body?.claude_id, 120) || undefined;

      const duplicates = detectDuplicateTasks(`${title} ${objective}`, projectId ?? undefined);
      const session = createSession({
        claude_id: claudeId,
        project_id: projectId,
        surface,
        title,
        status,
        objective,
        summary,
        git_branch: gitBranch,
      });

      broadcastEvent('session_updated', { sessionId: session.id, counts: getSessionCounts() });
      res.status(201).json({ session, duplicates });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create session.' });
    }
  });

  app.patch('/api/sessions/:id', (req, res) => {
    const existing = getSessionDetail(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const updates: string[] = [];
    const params: Array<string | null> = [];

    if (typeof req.body?.status === 'string') {
      const status = req.body.status as SessionStatus;
      if (!VALID_STATUSES.has(status)) {
        res.status(400).json({ error: 'Invalid session status.' });
        return;
      }
      updates.push('status = ?');
      params.push(status);
      if (status !== 'error') {
        updates.push('error_message = NULL');
      }
    }
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      updates.push('title = ?');
      params.push(str(req.body.title, 160));
    }
    if (typeof req.body?.objective === 'string') {
      updates.push('objective = ?');
      params.push(str(req.body.objective, 1000));
    }
    if (typeof req.body?.summary === 'string') {
      updates.push('summary = ?');
      params.push(str(req.body.summary, 1000));
    }
    if (typeof req.body?.project_id === 'string' || req.body?.project_id === null) {
      const nextProj = req.body.project_id ? str(req.body.project_id, 80) : null;
      if (nextProj && !db.prepare('SELECT id FROM projects WHERE id = ?').get(nextProj)) {
        res.status(400).json({ error: 'Selected project does not exist.' });
        return;
      }
      updates.push('project_id = ?');
      params.push(nextProj);
    }

    if (updates.length === 0) {
      res.json(existing);
      return;
    }

    const now = new Date().toISOString();
    updates.push('updated_at = ?', 'last_event_at = ?');
    params.push(now, now, existing.id);

    db.prepare(`UPDATE sessions SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    if (typeof req.body?.status === 'string' && req.body.status !== existing.status) {
      db.prepare(
        `INSERT INTO session_events (session_id, event_type, payload_json, created_at)
         VALUES (?, ?, ?, ?)`
      ).run(
        existing.id,
        req.body.status === 'completed' ? 'SessionEnd' : 'StatusChange',
        JSON.stringify({ from: existing.status, to: req.body.status, source: 'dashboard' }),
        now
      );
    }

    reindexSessionFts(existing.id);
    const updated = getSessionDetail(existing.id);
    broadcastEvent('session_updated', { sessionId: existing.id, counts: getSessionCounts() });
    res.json(updated);
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const existing = db.prepare('SELECT id FROM sessions WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    db.prepare('DELETE FROM sessions_fts WHERE session_id = ?').run(req.params.id);
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.params.id);
    broadcastEvent('session_updated', { sessionId: req.params.id, deleted: true, counts: getSessionCounts() });
    res.json({ ok: true, id: req.params.id });
  });

  app.post('/api/sessions/:id/resume', (req, res) => {
    const existing = getSessionDetail(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO session_events (session_id, event_type, payload_json, created_at)
       VALUES (?, 'ResumeCopied', ?, ?)`
    ).run(existing.id, JSON.stringify({ command: existing.resume_command }), now);

    res.json({
      session_id: existing.id,
      claude_id: existing.claude_id,
      command: existing.resume_command,
    });
  });

  app.post('/api/sessions/:id/git-status/refresh', (req, res) => {
    const existing = getSessionDetail(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    refreshGitStatus(existing.id);
    res.json(getSessionDetail(existing.id));
  });

  // --- Decisions ---
  app.post('/api/sessions/:id/decisions', (req, res) => {
    const existing = getSessionDetail(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const decision = str(req.body?.decision, 400);
    if (!decision) {
      res.status(400).json({ error: 'Decision text is required.' });
      return;
    }
    const rationale = str(req.body?.rationale, 600);
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO session_decisions (session_id, decision, rationale, created_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(existing.id, decision, rationale, now);

    reindexSessionFts(existing.id);
    broadcastEvent('session_updated', { sessionId: existing.id, counts: getSessionCounts() });
    res.status(201).json({
      id: Number(info.lastInsertRowid),
      session_id: existing.id,
      decision,
      rationale,
      created_at: now,
    });
  });

  app.delete('/api/sessions/:id/decisions/:decisionId', (req, res) => {
    const decisionId = Number(req.params.decisionId);
    if (!Number.isInteger(decisionId)) {
      res.status(400).json({ error: 'Invalid decision ID.' });
      return;
    }
    db.prepare('DELETE FROM session_decisions WHERE id = ? AND session_id = ?').run(
      decisionId,
      req.params.id
    );
    reindexSessionFts(req.params.id);
    broadcastEvent('session_updated', { sessionId: req.params.id, counts: getSessionCounts() });
    res.json({ ok: true });
  });

  // --- Session Files ---
  app.post('/api/sessions/:id/files', (req, res) => {
    const existing = getSessionDetail(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const filePath = str(req.body?.file_path, 300);
    if (!filePath) {
      res.status(400).json({ error: 'File path is required.' });
      return;
    }
    const fileName = str(req.body?.file_name, 120) || path.basename(filePath) || filePath;
    const ft = str(req.body?.file_type, 20) as FileType;
    const fileType: FileType = VALID_FILE_TYPES.has(ft) ? ft : 'source';
    const ct = str(req.body?.change_type, 20) as FileChangeType;
    const changeType: FileChangeType = VALID_CHANGE_TYPES.has(ct) ? ct : 'modified';
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO session_files (session_id, file_path, file_name, file_type, change_type, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(existing.id, filePath, fileName, fileType, changeType, now);

    reindexSessionFts(existing.id);
    broadcastEvent('session_updated', { sessionId: existing.id, counts: getSessionCounts() });
    res.status(201).json({
      id: Number(info.lastInsertRowid),
      session_id: existing.id,
      file_path: filePath,
      file_name: fileName,
      file_type: fileType,
      change_type: changeType,
      recorded_at: now,
    });
  });

  // --- Tasks ---
  app.get('/api/tasks', (req, res) => {
    const tasks = listTasks({
      projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
      done: typeof req.query.done === 'string' ? req.query.done : undefined,
    });
    res.json({ tasks });
  });

  app.post('/api/sessions/:id/tasks', (req, res) => {
    const existing = getSessionDetail(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const description = str(req.body?.description, 400);
    if (!description) {
      res.status(400).json({ error: 'Task description is required.' });
      return;
    }
    const now = new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO pending_tasks (session_id, project_id, description, is_done, created_at)
         VALUES (?, ?, ?, 0, ?)`
      )
      .run(existing.id, existing.project_id, description, now);

    broadcastEvent('session_updated', { sessionId: existing.id, counts: getSessionCounts() });
    res.status(201).json({
      id: Number(info.lastInsertRowid),
      session_id: existing.id,
      project_id: existing.project_id,
      description,
      is_done: 0,
      created_at: now,
    });
  });

  app.patch('/api/tasks/:taskId', (req, res) => {
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(taskId)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT id, session_id, is_done, description FROM pending_tasks WHERE id = ?')
      .get(taskId) as { id: number; session_id: string; is_done: number; description: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    const nextDone =
      typeof req.body?.is_done === 'boolean'
        ? req.body.is_done
          ? 1
          : 0
        : typeof req.body?.is_done === 'number'
          ? req.body.is_done
            ? 1
            : 0
          : existing.is_done
            ? 0
            : 1;
    const nextDesc =
      typeof req.body?.description === 'string' && req.body.description.trim()
        ? str(req.body.description, 400)
        : existing.description;

    db.prepare('UPDATE pending_tasks SET is_done = ?, description = ? WHERE id = ?').run(
      nextDone,
      nextDesc,
      taskId
    );
    broadcastEvent('session_updated', { sessionId: existing.session_id, counts: getSessionCounts() });
    res.json({ ok: true, id: taskId, is_done: nextDone, description: nextDesc });
  });

  app.delete('/api/tasks/:taskId', (req, res) => {
    const taskId = Number(req.params.taskId);
    if (!Number.isInteger(taskId)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const existing = db
      .prepare('SELECT session_id FROM pending_tasks WHERE id = ?')
      .get(taskId) as { session_id: string } | undefined;
    db.prepare('DELETE FROM pending_tasks WHERE id = ?').run(taskId);
    broadcastEvent('session_updated', {
      sessionId: existing?.session_id ?? null,
      counts: getSessionCounts(),
    });
    res.json({ ok: true });
  });

  // --- Projects & Memory ---
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: listProjects() });
  });

  app.post('/api/projects', (req, res) => {
    const name = str(req.body?.name, 120);
    if (!name) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    const statusRaw = str(req.body?.status, 30) as ProjectStatus;
    const status: ProjectStatus = VALID_PROJECT_STATUSES.has(statusRaw) ? statusRaw : 'active';
    const rootPath = str(req.body?.root_path, 260);
    const architecture = str(req.body?.architecture, 2000);

    try {
      const project = createProject({ name, root_path: rootPath, status, architecture });
      broadcastEvent('project_updated', { projectId: project.id });
      res.status(201).json({ project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create project.' });
    }
  });

  app.patch('/api/projects/:id', (req, res) => {
    const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const updates: string[] = [];
    const params: string[] = [];

    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      updates.push('name = ?');
      params.push(str(req.body.name, 120));
    }
    if (typeof req.body?.root_path === 'string') {
      updates.push('root_path = ?');
      params.push(str(req.body.root_path, 260));
    }
    if (typeof req.body?.architecture === 'string') {
      updates.push('architecture = ?');
      params.push(str(req.body.architecture, 2000));
    }
    if (typeof req.body?.status === 'string') {
      const st = req.body.status as ProjectStatus;
      if (!VALID_PROJECT_STATUSES.has(st)) {
        res.status(400).json({ error: 'Invalid project status.' });
        return;
      }
      updates.push('status = ?');
      params.push(st);
    }

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(new Date().toISOString(), req.params.id);
      db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }
    const updated = listProjects().find((p) => p.id === req.params.id);
    broadcastEvent('project_updated', { projectId: req.params.id });
    res.json({ project: updated });
  });

  app.get('/api/projects/:id/memory', (req, res) => {
    const memory = getProjectMemory(req.params.id);
    if (!memory) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json(memory);
  });

  // --- Global FTS5 Search ---
  app.get('/api/search', (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      res.json(searchFts(q));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed.' });
    }
  });

  // --- Generated Files Registry ---
  app.get('/api/files', (req, res) => {
    const files = listFiles({
      projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
      fileType: typeof req.query.fileType === 'string' ? req.query.fileType : undefined,
      changeType: typeof req.query.changeType === 'string' ? req.query.changeType : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
    });
    res.json({ files });
  });

  // --- Context Recovery Engine & FR-12 Duplicate Detection ---
  app.post('/api/context/build', (req, res) => {
    try {
      const projectId = str(req.body?.projectId, 80);
      const task = str(req.body?.task, 1500);
      const sessionIds = Array.isArray(req.body?.sessionIds)
        ? req.body.sessionIds.filter((x: unknown): x is string => typeof x === 'string')
        : [];
      const built = buildContextPackage({
        projectId,
        task,
        sessionIds,
        includeDecisions: req.body?.includeDecisions !== false,
        includeFiles: req.body?.includeFiles !== false,
        includeTasks: req.body?.includeTasks !== false,
      });
      res.json(built);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to build context package.' });
    }
  });

  app.post('/api/context/check-duplicates', (req, res) => {
    const task = str(req.body?.task, 1500);
    const projectId = str(req.body?.projectId, 80) || undefined;
    res.json({ duplicates: detectDuplicateTasks(task, projectId) });
  });

  // --- Claude Code Hook Ingestion Endpoint (PRD Page 6 & 7) ---
  app.post('/api/hooks/event', (req, res) => {
    const t0 = performance.now();
    const rawEventType = str(req.body?.eventType, 40) as HookEventType;
    if (!VALID_HOOK_EVENTS.has(rawEventType)) {
      res.status(400).json({ error: `Unsupported hook event type "${rawEventType}".` });
      return;
    }

    const payload =
      req.body?.payload && typeof req.body.payload === 'object' && !Array.isArray(req.body.payload)
        ? (req.body.payload as Record<string, unknown>)
        : {};

    const requestedSessionId = str(req.body?.sessionId ?? payload.session_id, 64);
    let existing = requestedSessionId
      ? (db
          .prepare('SELECT id, status, title FROM sessions WHERE id = ? OR claude_id = ?')
          .get(requestedSessionId, requestedSessionId) as
          | { id: string; status: SessionStatus; title: string }
          | undefined)
      : undefined;

    const now = new Date().toISOString();
    let sessionId: string;
    let previousStatus: SessionStatus | null = null;

    if (!existing) {
      const surfaceRaw = str(payload.surface, 20) as SessionSurface;
      const surface: SessionSurface = VALID_SURFACES.has(surfaceRaw) ? surfaceRaw : 'cli';
      const title = str(payload.title ?? payload.prompt, 120) || `Live ${surface.toUpperCase()} Session`;
      const created = createSession({
        claude_id: requestedSessionId.length >= 16 ? requestedSessionId : crypto.randomUUID(),
        project_id: str(payload.project_id, 80) || null,
        surface,
        title,
        status: 'started',
        objective: str(payload.prompt ?? payload.objective, 500) || 'Created automatically from hook event.',
      });
      sessionId = created.id;
    } else {
      sessionId = existing.id;
      previousStatus = existing.status;
    }

    // PRD State Machine mapping (Crucial: Stop -> idle_stopped, NOT completed!)
    let nextStatus: SessionStatus = existing?.status ?? 'started';
    let notify = false;
    let errorMessage: string | null = null;
    let message = `Recorded ${rawEventType} for ${sessionId}.`;

    switch (rawEventType) {
      case 'SessionStart':
        nextStatus = 'started';
        break;
      case 'UserPromptSubmit':
        nextStatus = 'working';
        break;
      case 'PostToolUse':
        if (payload.exit_code && Number(payload.exit_code) !== 0) {
          nextStatus = 'error';
          notify = true;
          errorMessage = str(payload.error, 400) || `Tool "${str(payload.tool, 40) || 'Bash'}" exited with non-zero code.`;
          message = `${sessionId} entered error state.`;
        } else {
          nextStatus = 'working';
        }
        break;
      case 'Notification':
        nextStatus = 'waiting_for_input';
        notify = true;
        message = `${sessionId} is waiting for your input.`;
        break;
      case 'Stop':
        nextStatus = 'idle_stopped';
        message = `${sessionId} finished its turn (marked idle_stopped, not completed).`;
        break;
      case 'SessionEnd':
        nextStatus = 'completed';
        message = `${sessionId} wrapped up and marked completed.`;
        break;
    }

    if (errorMessage) {
      db.prepare(
        'UPDATE sessions SET status = ?, error_message = ?, last_event_at = ?, updated_at = ? WHERE id = ?'
      ).run(nextStatus, errorMessage, now, now, sessionId);
    } else if (nextStatus !== 'error') {
      db.prepare(
        'UPDATE sessions SET status = ?, error_message = NULL, last_event_at = ?, updated_at = ? WHERE id = ?'
      ).run(nextStatus, now, now, sessionId);
    } else {
      db.prepare(
        'UPDATE sessions SET status = ?, last_event_at = ?, updated_at = ? WHERE id = ?'
      ).run(nextStatus, now, now, sessionId);
    }

    db.prepare(
      `INSERT INTO session_events (session_id, event_type, payload_json, created_at)
       VALUES (?, ?, ?, ?)`
    ).run(sessionId, rawEventType, JSON.stringify(payload), now);

    // Optional file tracking on PostToolUse
    if (rawEventType === 'PostToolUse' && typeof payload.file === 'string' && payload.file.trim()) {
      const fp = str(payload.file, 260);
      const existsFile = db
        .prepare('SELECT id FROM session_files WHERE session_id = ? AND file_path = ?')
        .get(sessionId, fp);
      if (!existsFile) {
        db.prepare(
          `INSERT INTO session_files (session_id, file_path, file_name, file_type, change_type, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(sessionId, fp, path.basename(fp) || fp, 'source', 'modified', now);
        reindexSessionFts(sessionId);
      }
    }

    const ackMs = Number((performance.now() - t0).toFixed(2));
    const response: HookEventResponse = {
      ok: true,
      ack_ms: ackMs,
      session_id: sessionId,
      previous_status: previousStatus,
      status: nextStatus,
      event_type: rawEventType,
      notify,
      message,
    };

    broadcastEvent('hook_event', {
      ...response,
      counts: getSessionCounts(),
    });

    res.json(response);
  });

  // --- FR-01 JSONL Transcript Importer (read-only parsing) ---
  app.post('/api/import/jsonl', (req, res) => {
    try {
      const raw = typeof req.body?.content === 'string' ? req.body.content : '';
      if (!raw.trim()) {
        res.status(400).json({ error: 'Provide JSONL transcript content to import.' });
        return;
      }
      const surfaceRaw = str(req.body?.surface, 20) as SessionSurface;
      const fallbackSurface: SessionSurface = VALID_SURFACES.has(surfaceRaw) ? surfaceRaw : 'cli';
      const projectId = str(req.body?.project_id, 80) || null;

      const parsed = parseJsonlTranscript(raw, fallbackSurface);
      const session = createSession({
        claude_id: parsed.claude_id,
        project_id: projectId,
        surface: parsed.surface,
        title: parsed.title,
        status: 'idle_stopped',
        objective: parsed.objective,
        summary: parsed.summary,
        transcript_path: str(req.body?.file_name, 200) || `~/.claude/projects/imported/${parsed.claude_id}.jsonl`,
        transcript_text: parsed.transcript_text,
        git_branch: parsed.git_branch,
        files: parsed.files,
        decisions: parsed.decisions,
        tasks: parsed.tasks,
      });

      broadcastEvent('session_updated', { sessionId: session.id, counts: getSessionCounts() });
      res.status(201).json({
        session_id: session.id,
        claude_id: session.claude_id,
        title: session.title,
        objective: session.objective,
        summary: session.summary,
        surface: session.surface,
        project_id: session.project_id,
        files_count: parsed.files.length,
        decisions_count: parsed.decisions.length,
        tasks_count: parsed.tasks.length,
        lines_parsed: parsed.lines_parsed,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse JSONL transcript.' });
    }
  });

  // --- Schema Reference, Local Sync & Demo Controls ---
  app.get('/api/schema', (_req, res) => {
    res.json({ sql: CLAUDEPILOT_SCHEMA_SQL });
  });

  app.get('/api/sync/status', (_req, res) => {
    res.json(localSync.getStatus());
  });

  app.post('/api/sync/scan', (_req, res) => {
    const result = localSync.scanNow();
    res.json({
      ...result,
      status: localSync.getStatus(),
    });
  });

  app.post('/api/admin/reset-demo', (_req, res) => {
    resetDemoData();
    localSync.scanNow();
    broadcastEvent('session_updated', { reset: true, counts: getSessionCounts() });
    res.json({ ok: true, counts: getSessionCounts() });
  });

  app.post('/api/admin/backfill-usage', (req, res) => {
    // force=1 reprocesses every session with a transcript on disk (picks up
    // delegations/model-usage/tool-inventory for sessions a prior run already
    // cost-backfilled); default stays cheap and only targets cost_usd IS NULL.
    const force = req.query.force === '1' || req.body?.force === true;
    const rows = db
      .prepare(
        force
          ? "SELECT id, transcript_path FROM sessions WHERE transcript_path IS NOT NULL AND transcript_path != ''"
          : "SELECT id, transcript_path FROM sessions WHERE transcript_path IS NOT NULL AND transcript_path != '' AND cost_usd IS NULL"
      )
      .all() as Array<{ id: string; transcript_path: string }>;

    let updated = 0;
    let skippedMissing = 0;
    let skippedNoUsage = 0;
    for (const row of rows) {
      let raw: string;
      try {
        raw = fs.readFileSync(row.transcript_path, 'utf8');
      } catch {
        skippedMissing += 1;
        continue;
      }
      const parsed = parseJsonlTranscript(raw);
      upsertModelUsage(row.id, parsed.modelBreakdown);
      upsertDelegations(row.id, parsed.delegations);
      upsertToolInventory(row.id, parsed.toolInventory);
      if (!parsed.usage) {
        skippedNoUsage += 1;
        continue;
      }
      db.prepare(
        `UPDATE sessions
         SET cost_usd = ?, input_tokens = ?, output_tokens = ?, lines_added = ?, lines_removed = ?, api_duration_ms = ?
         WHERE id = ?`
      ).run(
        parsed.usage.cost_usd,
        parsed.usage.input_tokens,
        parsed.usage.output_tokens,
        parsed.usage.lines_added,
        parsed.usage.lines_removed,
        parsed.usage.api_duration_ms,
        row.id
      );
      updated += 1;
    }

    broadcastEvent('session_updated', { counts: getSessionCounts() });
    res.json({ ok: true, total_candidates: rows.length, updated, skipped_missing_file: skippedMissing, skipped_no_usage_data: skippedNoUsage });
  });

  app.post('/api/admin/clear-demo', (_req, res) => {
    clearAllData();
    localSync.scanNow();
    broadcastEvent('session_updated', { cleared: true, counts: getSessionCounts() });
    res.json({ ok: true, counts: getSessionCounts() });
  });

  // --- Data Health Diagnostics ---
  app.get('/api/health/diagnostics', (_req, res) => {
    res.json(getHealthDiagnostics());
  });

  app.post('/api/health/cleanup', (req, res) => {
    const category = str(req.body?.category, 60) as HealthCategory;
    const targetId = str(req.body?.target_id, 500);
    if (!category || !targetId) {
      res.status(400).json({ error: 'category and target_id are required.' });
      return;
    }
    const result = cleanupHealthFinding(category, targetId);
    if (result.ok) {
      broadcastEvent('session_updated', { counts: getSessionCounts() });
    }
    res.json(result);
  });

  // --- Usage Analytics ---
  app.get('/api/usage/summary', (_req, res) => {
    res.json(getUsageSummary());
  });

  // --- Vite Middleware (dev) or Static Dist (prod) ---
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  app.listen(port, host, () => {
    console.log(`ClaudePilot server listening on http://${host}:${port}`);
    const st = localSync.getStatus();
    if (st.dir_exists) {
      console.log(`Watching local Claude transcripts: ${st.projects_dir} (${st.tracked_files} .jsonl files)`);
    } else {
      console.log(`Waiting for local Claude transcripts at: ${st.projects_dir}`);
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start ClaudePilot server:', err);
  process.exit(1);
});
