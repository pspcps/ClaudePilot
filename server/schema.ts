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

-- 9. Per-model token/cost breakdown (from cost-state checkpoints)
CREATE TABLE IF NOT EXISTS session_model_usage (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  model_name    TEXT NOT NULL,
  input_tokens  INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  cost_usd      REAL DEFAULT 0,
  UNIQUE(session_id, model_name)
);

-- 10. Agent/subagent delegation dispatches, joined to their completion usage echo
CREATE TABLE IF NOT EXISTS session_delegations (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id       TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  tool_use_id      TEXT NOT NULL,
  subagent_type    TEXT NOT NULL,
  description      TEXT DEFAULT '',
  dispatched_at    DATETIME NOT NULL,
  duration_ms      INTEGER,
  subagent_tokens  INTEGER,
  tool_uses_count  INTEGER,
  UNIQUE(session_id, tool_use_id)
);

-- 11. Skill/Agent/MCP tool inventory: available vs. actually used, per session
CREATE TABLE IF NOT EXISTS session_tool_inventory (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('agent','skill','mcp_tool')),
  name          TEXT NOT NULL,
  available     INTEGER DEFAULT 0,
  used_count    INTEGER DEFAULT 0,
  first_used_at DATETIME,
  last_used_at  DATETIME,
  UNIQUE(session_id, kind, name)
);

CREATE INDEX IF NOT EXISTS idx_session_model_usage_sid ON session_model_usage(session_id);
CREATE INDEX IF NOT EXISTS idx_session_delegations_sid ON session_delegations(session_id, dispatched_at);
CREATE INDEX IF NOT EXISTS idx_session_tool_inventory_sid ON session_tool_inventory(session_id, kind);
`;
