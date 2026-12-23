export type ProjectStatus = 'active' | 'in_progress' | 'research' | 'completed';

export type SessionSurface = 'cli' | 'desktop' | 'vscode';

export type SessionStatus =
  | 'started'
  | 'working'
  | 'waiting_for_input'
  | 'idle_stopped'
  | 'completed'
  | 'error';

export type SessionOutcome = 'active' | 'error' | 'done_clean' | 'done_with_followups' | 'abandoned';

export type PrState = 'open' | 'closed' | 'merged' | 'none';

export type FileType = 'source' | 'docs' | 'database' | 'config';

export type FileChangeType = 'created' | 'modified' | 'analyzed';

export type HookEventType =
  | 'SessionStart'
  | 'UserPromptSubmit'
  | 'PostToolUse'
  | 'Notification'
  | 'Stop'
  | 'SessionEnd';

export interface ProjectSummary {
  id: string;
  name: string;
  root_path: string;
  status: ProjectStatus;
  architecture: string;
  created_at: string;
  updated_at: string;
  session_count: number;
  active_count: number;
  waiting_count: number;
  completed_count: number;
  file_count: number;
  decision_count: number;
  open_task_count: number;
  total_cost_usd: number;
  total_lines_added: number;
  total_lines_removed: number;
  key_decisions: Array<{
    id: number;
    session_id: string;
    decision: string;
    rationale: string;
  }>;
}

export interface SessionListItem {
  id: string;
  claude_id: string;
  project_id: string | null;
  project_name: string | null;
  surface: SessionSurface;
  title: string;
  status: SessionStatus;
  objective: string;
  summary: string;
  transcript_path: string | null;
  git_branch: string | null;
  git_commit: string | null;
  git_diff_stat: string | null;
  error_message: string | null;
  last_event_at: string;
  created_at: string;
  updated_at: string;
  decision_count: number;
  file_count: number;
  open_task_count: number;
  outcome: SessionOutcome;
  cost_usd: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  lines_added: number | null;
  lines_removed: number | null;
  api_duration_ms: number | null;
  git_ahead: number | null;
  git_behind: number | null;
  git_merged: number | null;
  pr_number: number | null;
  pr_state: PrState | null;
  pr_url: string | null;
  git_status_checked_at: string | null;
}

export interface SessionCounts {
  total: number;
  started: number;
  working: number;
  waiting_for_input: number;
  idle_stopped: number;
  completed: number;
  error: number;
  open_tasks: number;
}

export interface SessionEvent {
  id: number;
  session_id: string;
  event_type: string;
  payload_json: string;
  created_at: string;
}

export interface SessionDecision {
  id: number;
  session_id: string;
  decision: string;
  rationale: string;
  created_at: string;
}

export interface SessionFile {
  id: number;
  session_id: string;
  session_title?: string;
  project_id?: string | null;
  project_name?: string | null;
  file_path: string;
  file_name: string;
  file_type: FileType;
  change_type: FileChangeType;
  recorded_at: string;
}

export interface PendingTask {
  id: number;
  session_id: string;
  session_title?: string;
  session_status?: SessionStatus;
  project_id: string | null;
  project_name?: string | null;
  description: string;
  is_done: number;
  created_at: string;
}

export interface SessionDetail extends SessionListItem {
  git_diff_preview: string | null;
  transcript_text: string;
  decisions: SessionDecision[];
  files: SessionFile[];
  tasks: PendingTask[];
  events: SessionEvent[];
  resume_command: string;
  delegations: SessionDelegation[];
  tool_inventory: ToolInventoryItem[];
}

export interface ProjectMemory {
  project: ProjectSummary;
  sessions: SessionListItem[];
  decisions: Array<SessionDecision & { session_title: string }>;
  files: SessionFile[];
  tasks: PendingTask[];
}

export interface SearchResult {
  session_id: string;
  title: string;
  project_id: string | null;
  project_name: string | null;
  surface: SessionSurface;
  status: SessionStatus;
  objective: string;
  summary: string;
  last_event_at: string;
  matched_field: 'title' | 'objective' | 'summary' | 'decisions' | 'files' | 'transcript';
  snippet_text: string;
  highlight_terms: string[];
  rank: number;
}

export interface SearchResponse {
  query: string;
  latency_ms: number;
  results: SearchResult[];
}

export interface DuplicateMatch {
  session_id: string;
  title: string;
  status: SessionStatus;
  surface: SessionSurface;
  project_name: string | null;
  similarity: number;
  matched_terms: string[];
  summary: string;
}

export interface ContextBuildResponse {
  project_id: string;
  project_name: string;
  markdown: string;
  estimated_tokens: number;
  raw_transcript_tokens: number;
  savings_pct: number;
  included_sessions: string[];
  decision_count: number;
  file_count: number;
  pending_task_count: number;
  duplicates: DuplicateMatch[];
}

export interface HookEventResponse {
  ok: boolean;
  ack_ms: number;
  session_id: string;
  previous_status: SessionStatus | null;
  status: SessionStatus;
  event_type: string;
  notify: boolean;
  message: string;
}

export interface ParsedJsonlResult {
  session_id: string;
  claude_id: string;
  title: string;
  objective: string;
  summary: string;
  surface: SessionSurface;
  project_id: string | null;
  files_count: number;
  decisions_count: number;
  tasks_count: number;
  lines_parsed: number;
}

export type NavView =
  | 'overview'
  | 'projects'
  | 'files'
  | 'context'
  | 'followups'
  | 'usage'
  | 'health'
  | 'hooks';

export interface LocalSyncStatus {
  projects_dir: string;
  dir_exists: boolean;
  watching: boolean;
  tracked_files: number;
  synced_sessions: number;
  last_scan_at: string | null;
  last_error: string | null;
  server_port: number;
}

export interface UsageSummary {
  total_cost_usd: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_lines_added: number;
  total_lines_removed: number;
  by_project: Array<{
    project_id: string | null;
    project_name: string | null;
    cost_usd: number;
    lines_added: number;
    lines_removed: number;
    session_count: number;
  }>;
  by_day: Array<{ day: string; cost_usd: number }>;
  by_model: Array<{ model_name: string; input_tokens: number; output_tokens: number; cost_usd: number }>;
  by_hour: Array<{ hour: string; session_count: number }>;
}

export interface SessionDelegation {
  id: number;
  session_id: string;
  tool_use_id: string;
  subagent_type: string;
  description: string;
  dispatched_at: string;
  duration_ms: number | null;
  subagent_tokens: number | null;
  tool_uses_count: number | null;
}

export type ToolInventoryKind = 'agent' | 'skill' | 'mcp_tool';

export interface ToolInventoryItem {
  id: number;
  session_id: string;
  kind: ToolInventoryKind;
  name: string;
  available: number;
  used_count: number;
  first_used_at: string | null;
  last_used_at: string | null;
}

export type HealthCategory =
  | 'duplicate_session_files'
  | 'duplicate_pending_tasks'
  | 'duplicate_session_decisions'
  | 'orphaned_session'
  | 'empty_project'
  | 'desynced_cursor';

export interface HealthFinding {
  category: HealthCategory;
  target_id: string;
  label: string;
  detail: string;
  extra_row_count: number;
}

export interface HealthDiagnostics {
  checked_at: string;
  findings: HealthFinding[];
  total_extra_rows: number;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  sessionId?: string;
}
