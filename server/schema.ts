export const CLAUDEPILOT_SCHEMA_SQL = `PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- 1. Projects
CREATE TABLE IF NOT EXISTS projects (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  root_path    TEXT DEFAULT '',
  status       TEXT DEFAULT 'active',
  architecture TEXT DEFAULT '',
  created_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 2. Sessions
CREATE TABLE IF NOT EXISTS sessions (
  id               TEXT PRIMARY KEY,
  claude_id        TEXT UNIQUE NOT NULL,
  project_id       TEXT REFERENCES projects(id) ON DELETE SET NULL,
  surface          TEXT NOT NULL,
  title            TEXT NOT NULL,
  status           TEXT NOT NULL,
  objective        TEXT DEFAULT '',
  summary          TEXT DEFAULT '',
  transcript_path  TEXT,
  transcript_text  TEXT DEFAULT '',
  git_branch       TEXT,
  git_commit       TEXT,
  git_diff_stat    TEXT,
  git_diff_preview TEXT,
  error_message    TEXT,
  last_event_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  created_at       DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 3. Session Lifecycle Events (from hooks)
CREATE TABLE IF NOT EXISTS session_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id   TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  event_type   TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at   DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 4. Technical Decisions
CREATE TABLE IF NOT EXISTS session_decisions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  decision   TEXT NOT NULL,
  rationale  TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 5. Generated & Modified Files Registry
CREATE TABLE IF NOT EXISTS session_files (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  file_path   TEXT NOT NULL,
  file_name   TEXT NOT NULL,
  file_type   TEXT NOT NULL,
  change_type TEXT NOT NULL,
  recorded_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 6. Pending Follow-up Tasks
CREATE TABLE IF NOT EXISTS pending_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  is_done     INTEGER DEFAULT 0,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 7. Full-Text Search (SQLite FTS5)
CREATE VIRTUAL TABLE IF NOT EXISTS sessions_fts USING fts5(
  session_id UNINDEXED,
  title,
  objective,
  summary,
  decisions_text,
  files_text,
  transcript_text
);

CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_last_event ON sessions(last_event_at DESC);
CREATE INDEX IF NOT EXISTS idx_session_events_sid ON session_events(session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_session_decisions_sid ON session_decisions(session_id);
CREATE INDEX IF NOT EXISTS idx_session_files_sid ON session_files(session_id);
CREATE INDEX IF NOT EXISTS idx_pending_tasks_proj ON pending_tasks(project_id, is_done);

-- 8. Incremental Local JSONL Sync State (read-only byte-offset cursor)
CREATE TABLE IF NOT EXISTS sync_state (
  file_path   TEXT PRIMARY KEY,
  byte_offset INTEGER NOT NULL DEFAULT 0,
  mtime_ms    INTEGER NOT NULL DEFAULT 0,
  session_id  TEXT,
  updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);
`;
