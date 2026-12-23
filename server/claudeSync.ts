import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProject, createSession, db, reindexSessionFts, upsertDelegations, upsertModelUsage, upsertToolInventory } from './db.ts';
import { classifyFileType, parseJsonlTranscript } from './jsonlParser.ts';
import type { LocalSyncStatus, SessionSurface } from '../src/types.ts';

const DEFAULT_PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');

interface SyncCursor {
  file_path: string;
  byte_offset: number;
  mtime_ms: number;
  session_id: string | null;
}

function getProjectsDir(): string {
  const custom = process.env.CLAUDE_PROJECTS_DIR?.trim();
  return path.resolve(custom || DEFAULT_PROJECTS_DIR);
}

function isStrictlyInside(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function listJsonlFilesRecursively(dir: string, baseDir: string, out: string[] = [], depth = 0): string[] {
  if (depth > 4) return out;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (!isStrictlyInside(baseDir, full)) continue;
    if (entry.isDirectory()) {
      listJsonlFilesRecursively(full, baseDir, out, depth + 1);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      out.push(full);
    }
  }
  return out;
}

function inferProjectFromJsonl(
  filePath: string,
  baseDir: string,
  rawChunk: string
): { projectName: string; rootPath: string } {
  // Try reading cwd from the first few JSONL lines
  const lines = rawChunk.split(/\r?\n/);
  for (let i = 0; i < Math.min(lines.length, 25); i++) {
    const line = lines[i]?.trim();
    if (!line) continue;
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      if (typeof obj.cwd === 'string' && obj.cwd.trim()) {
        const cwd = obj.cwd.trim();
        return {
          projectName: path.basename(cwd) || cwd,
          rootPath: cwd,
        };
      }
    } catch {
      // Skip partial/malformed line
    }
  }

  // Fallback to parent directory slug (e.g. -Users-prakash-dev-myapp -> myapp)
  const rel = path.relative(baseDir, filePath);
  const folder = rel.split(path.sep)[0] || 'local-claude';
  const cleaned = folder.replace(/^-+/, '').split('-').filter(Boolean);
  const guess = cleaned.length > 0 ? cleaned[cleaned.length - 1] : folder;
  return {
    projectName: guess,
    rootPath: folder,
  };
}

function findOrCreateProject(name: string, rootPath: string): string {
  const normalizedName = name.trim().slice(0, 80) || 'Local Project';
  const existing = db
    .prepare('SELECT id FROM projects WHERE LOWER(name) = LOWER(?) OR (root_path != \'\' AND root_path = ?)')
    .get(normalizedName, rootPath) as { id: string } | undefined;
  if (existing) return existing.id;

  const created = createProject({
    name: normalizedName,
    root_path: rootPath,
    status: 'active',
    architecture: 'Auto-discovered from local ~/.claude/projects/ JSONL transcripts.',
  });
  return created.id;
}

function readByteRange(filePath: string, startOffset: number, endOffset: number): Buffer {
  const length = endOffset - startOffset;
  if (length <= 0) return Buffer.alloc(0);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(length);
    const bytesRead = fs.readSync(fd, buffer, 0, length, startOffset);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

export class ClaudeLocalSync {
  private projectsDir: string;
  private watchers: fs.FSWatcher[] = [];
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private watching = false;
  private lastScanAt: string | null = null;
  private lastError: string | null = null;
  private trackedFiles = 0;
  private onUpdate: (info: { syncedCount: number; sessionIds: string[] }) => void;

  constructor(onUpdate: (info: { syncedCount: number; sessionIds: string[] }) => void) {
    this.projectsDir = getProjectsDir();
    this.onUpdate = onUpdate;
  }

  public getStatus(): LocalSyncStatus {
    const exists = fs.existsSync(this.projectsDir);
    const syncedRow = db
      .prepare('SELECT COUNT(*) as c FROM sync_state')
      .get() as { c: number };

    return {
      projects_dir: this.projectsDir,
      dir_exists: exists,
      watching: this.watching,
      tracked_files: Math.max(this.trackedFiles, syncedRow.c),
      synced_sessions: syncedRow.c,
      last_scan_at: this.lastScanAt,
      last_error: this.lastError,
      server_port: Number(process.env.PORT) || 3000,
    };
  }

  public start(): void {
    this.stop();
    this.projectsDir = getProjectsDir();
    this.scanNow();

    if (fs.existsSync(this.projectsDir)) {
      this.attachWatchers();
    }

    // Lightweight 5s fallback poll (also detects if ~/.claude/projects is created later)
    this.pollTimer = setInterval(() => {
      if (!this.watching && fs.existsSync(this.projectsDir)) {
        this.attachWatchers();
      }
      this.scanNow();
    }, 5000);
  }

  public stop(): void {
    for (const w of this.watchers) {
      try {
        w.close();
      } catch {
        // Ignore close errors
      }
    }
    this.watchers = [];
    this.watching = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private scheduleScan(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.scanNow();
    }, 200);
  }

  private attachWatchers(): void {
    try {
      const rootWatcher = fs.watch(
        this.projectsDir,
        { recursive: true },
        (_event, filename) => {
          if (!filename || filename.endsWith('.jsonl')) {
            this.scheduleScan();
          }
        }
      );
      rootWatcher.on('error', () => {
        this.watching = false;
      });
      this.watchers.push(rootWatcher);
      this.watching = true;
      this.lastError = null;
    } catch {
      // Linux fallback: watch immediate subdirectories non-recursively
      try {
        const rootWatcher = fs.watch(this.projectsDir, () => this.scheduleScan());
        this.watchers.push(rootWatcher);
        const entries = fs.readdirSync(this.projectsDir, { withFileTypes: true });
        for (const e of entries) {
          if (!e.isDirectory()) continue;
          const sub = path.join(this.projectsDir, e.name);
          if (!isStrictlyInside(this.projectsDir, sub)) continue;
          try {
            const subWatcher = fs.watch(sub, () => this.scheduleScan());
            this.watchers.push(subWatcher);
          } catch {
            // Skip unreadable subdir
          }
        }
        this.watching = true;
        this.lastError = null;
      } catch (err) {
        this.watching = false;
        this.lastError = err instanceof Error ? err.message : 'Unable to watch directory.';
      }
    }
  }

  public scanNow(): { scanned_files: number; updated_sessions: string[] } {
    this.projectsDir = getProjectsDir();
    this.lastScanAt = new Date().toISOString();

    if (!fs.existsSync(this.projectsDir)) {
      this.trackedFiles = 0;
      return { scanned_files: 0, updated_sessions: [] };
    }

    const files = listJsonlFilesRecursively(this.projectsDir, this.projectsDir);
    this.trackedFiles = files.length;
    const updatedSessions: string[] = [];

    const getCursor = db.prepare(
      'SELECT file_path, byte_offset, mtime_ms, session_id FROM sync_state WHERE file_path = ?'
    );
    const upsertCursor = db.prepare(
      `INSERT INTO sync_state (file_path, byte_offset, mtime_ms, session_id, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(file_path) DO UPDATE SET
         byte_offset = excluded.byte_offset,
         mtime_ms = excluded.mtime_ms,
         session_id = excluded.session_id,
         updated_at = excluded.updated_at`
    );

    for (const filePath of files) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size === 0) continue;

        const cursor = getCursor.get(filePath) as SyncCursor | undefined;
        const mtimeMs = Math.floor(stat.mtimeMs);

        // Unchanged file — skip completely (near-zero CPU). byte_offset is the only
        // reliable signal; mtime alone can change from metadata-only touches
        // (Spotlight, iCloud, Time Machine) without any new transcript content.
        if (cursor && cursor.byte_offset === stat.size) {
          continue;
        }

        // File rotated/truncated — reset offset
        const startOffset = cursor && stat.size > cursor.byte_offset ? cursor.byte_offset : 0;

        // Avoid reading trailing partial UTF-8/JSON line by only advancing to last newline.
        // Newline-search happens on the raw byte buffer, before any UTF-8 decoding, so the
        // resulting byte offset is always exact — decoding a chunk that starts mid-character
        // (e.g. from the maxInitialRead cap below) can otherwise silently shift byte counts
        // via replacement characters, permanently desyncing the cursor from the real file size.
        const maxInitialRead = 2 * 1024 * 1024; // 2MB cap per incremental pass
        const effectiveStart =
          startOffset === 0 && stat.size > maxInitialRead ? stat.size - maxInitialRead : startOffset;
        const rawBuffer = readByteRange(filePath, effectiveStart, stat.size);
        const lastNewlineIdx = rawBuffer.lastIndexOf(0x0a);
        const completeChunk =
          lastNewlineIdx === -1 ? rawBuffer.toString('utf8') : rawBuffer.subarray(0, lastNewlineIdx + 1).toString('utf8');
        const nextOffset = lastNewlineIdx === -1 ? effectiveStart : effectiveStart + lastNewlineIdx + 1;

        if (!completeChunk.trim()) continue;

        const surface: SessionSurface = process.env.TERM_PROGRAM === 'vscode' ? 'vscode' : 'cli';
        const parsed = parseJsonlTranscript(completeChunk, surface);
        const now = new Date().toISOString();

        if (!cursor?.session_id || startOffset === 0) {
          // New session or full initial read
          const { projectName, rootPath } = inferProjectFromJsonl(
            filePath,
            this.projectsDir,
            completeChunk
          );
          const projectId = findOrCreateProject(projectName, rootPath);
          const claudeId = parsed.claude_id || path.basename(filePath, '.jsonl');

          const session = createSession({
            claude_id: claudeId,
            project_id: projectId,
            surface: parsed.surface,
            title: parsed.title,
            status: Date.now() - stat.mtimeMs < 120_000 ? 'working' : 'idle_stopped',
            objective: parsed.objective,
            summary: parsed.summary,
            transcript_path: filePath,
            transcript_text: parsed.transcript_text,
            git_branch: parsed.git_branch,
            usage: parsed.usage,
            files: parsed.files,
            decisions: parsed.decisions,
            tasks: parsed.tasks,
          });

          upsertModelUsage(session.id, parsed.modelBreakdown);
          upsertDelegations(session.id, parsed.delegations);
          upsertToolInventory(session.id, parsed.toolInventory);

          upsertCursor.run(filePath, nextOffset, mtimeMs, session.id, now);
          updatedSessions.push(session.id);
        } else {
          // Incremental append — merge new transcript/files/decisions/tasks cleanly
          const sid = cursor.session_id;
          const existing = db
            .prepare('SELECT id, transcript_text, summary, project_id FROM sessions WHERE id = ?')
            .get(sid) as
            | { id: string; transcript_text: string; summary: string; project_id: string | null }
            | undefined;

          if (existing) {
            const combinedTranscript = [existing.transcript_text, parsed.transcript_text]
              .filter(Boolean)
              .join('\n')
              .slice(-16000);
            const nextSummary = parsed.summary || existing.summary;
            db.prepare(
              `UPDATE sessions
               SET transcript_text = ?, summary = ?, last_event_at = ?, updated_at = ?,
                   cost_usd = COALESCE(?, cost_usd), input_tokens = COALESCE(?, input_tokens),
                   output_tokens = COALESCE(?, output_tokens), lines_added = COALESCE(?, lines_added),
                   lines_removed = COALESCE(?, lines_removed), api_duration_ms = COALESCE(?, api_duration_ms)
               WHERE id = ?`
            ).run(
              combinedTranscript,
              nextSummary,
              now,
              now,
              parsed.usage?.cost_usd ?? null,
              parsed.usage?.input_tokens ?? null,
              parsed.usage?.output_tokens ?? null,
              parsed.usage?.lines_added ?? null,
              parsed.usage?.lines_removed ?? null,
              parsed.usage?.api_duration_ms ?? null,
              sid
            );

            const hasFile = db.prepare('SELECT id FROM session_files WHERE session_id = ? AND file_path = ?');
            const addFile = db.prepare(
              `INSERT INTO session_files (session_id, file_path, file_name, file_type, change_type, recorded_at)
               VALUES (?, ?, ?, ?, ?, ?)`
            );
            for (const f of parsed.files) {
              if (!hasFile.get(sid, f.file_path)) {
                addFile.run(
                  sid,
                  f.file_path,
                  f.file_name,
                  f.file_type || classifyFileType(f.file_path),
                  f.change_type,
                  now
                );
              }
            }

            const hasDecision = db.prepare(
              'SELECT id FROM session_decisions WHERE session_id = ? AND decision = ?'
            );
            const addDecision = db.prepare(
              `INSERT INTO session_decisions (session_id, decision, rationale, created_at)
               VALUES (?, ?, ?, ?)`
            );
            for (const d of parsed.decisions) {
              if (!hasDecision.get(sid, d.decision)) {
                addDecision.run(sid, d.decision, d.rationale, now);
              }
            }

            const hasTask = db.prepare(
              'SELECT id FROM pending_tasks WHERE session_id = ? AND description = ?'
            );
            const addTask = db.prepare(
              `INSERT INTO pending_tasks (session_id, project_id, description, is_done, created_at)
               VALUES (?, ?, ?, 0, ?)`
            );
            for (const t of parsed.tasks) {
              if (!hasTask.get(sid, t.description)) {
                addTask.run(sid, existing.project_id, t.description, now);
              }
            }

            upsertModelUsage(sid, parsed.modelBreakdown);
            upsertDelegations(sid, parsed.delegations);
            upsertToolInventory(sid, parsed.toolInventory);

            reindexSessionFts(sid);
            upsertCursor.run(filePath, nextOffset, mtimeMs, sid, now);
            updatedSessions.push(sid);
          } else {
            // Session row was deleted; reset cursor on next scan
            db.prepare('DELETE FROM sync_state WHERE file_path = ?').run(filePath);
          }
        }
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : `Failed syncing ${path.basename(filePath)}`;
      }
    }

    if (updatedSessions.length > 0) {
      this.onUpdate({ syncedCount: updatedSessions.length, sessionIds: updatedSessions });
    }

    return { scanned_files: files.length, updated_sessions: updatedSessions };
  }
}
