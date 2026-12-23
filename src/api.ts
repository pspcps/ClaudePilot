import type {
  ContextBuildResponse,
  DuplicateMatch,
  HealthCategory,
  HealthDiagnostics,
  HookEventResponse,
  HookEventType,
  LocalSyncStatus,
  ParsedJsonlResult,
  PendingTask,
  ProjectMemory,
  ProjectStatus,
  ProjectSummary,
  SearchResponse,
  SessionCounts,
  SessionDecision,
  SessionDetail,
  SessionFile,
  SessionListItem,
  SessionStatus,
  SessionSurface,
  UsageSummary,
} from './types.ts';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  listSessions(params?: { status?: string; projectId?: string; surface?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.projectId) qs.set('projectId', params.projectId);
    if (params?.surface) qs.set('surface', params.surface);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ sessions: SessionListItem[]; counts: SessionCounts }>(`/api/sessions${suffix}`);
  },

  getSession(id: string) {
    return request<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`);
  },

  createSession(body: {
    title: string;
    project_id?: string | null;
    surface: SessionSurface;
    status?: SessionStatus;
    objective?: string;
    summary?: string;
    git_branch?: string;
  }) {
    return request<{ session: SessionDetail; duplicates: DuplicateMatch[] }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateSession(
    id: string,
    body: Partial<{
      title: string;
      status: SessionStatus;
      objective: string;
      summary: string;
      project_id: string | null;
    }>
  ) {
    return request<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  deleteSession(id: string) {
    return request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  resumeSession(id: string) {
    return request<{ session_id: string; claude_id: string; command: string }>(
      `/api/sessions/${encodeURIComponent(id)}/resume`,
      { method: 'POST' }
    );
  },

  addDecision(sessionId: string, body: { decision: string; rationale?: string }) {
    return request<SessionDecision>(`/api/sessions/${encodeURIComponent(sessionId)}/decisions`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  deleteDecision(sessionId: string, decisionId: number) {
    return request<{ ok: boolean }>(
      `/api/sessions/${encodeURIComponent(sessionId)}/decisions/${decisionId}`,
      { method: 'DELETE' }
    );
  },

  addTask(sessionId: string, description: string) {
    return request<PendingTask>(`/api/sessions/${encodeURIComponent(sessionId)}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ description }),
    });
  },

  toggleTask(taskId: number, isDone: boolean) {
    return request<{ ok: boolean; id: number; is_done: number }>(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_done: isDone }),
    });
  },

  deleteTask(taskId: number) {
    return request<{ ok: boolean }>(`/api/tasks/${taskId}`, {
      method: 'DELETE',
    });
  },

  listTasks(params?: { projectId?: string; done?: string }) {
    const qs = new URLSearchParams();
    if (params?.projectId) qs.set('projectId', params.projectId);
    if (params?.done) qs.set('done', params.done);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ tasks: PendingTask[] }>(`/api/tasks${suffix}`);
  },

  listProjects() {
    return request<{ projects: ProjectSummary[] }>('/api/projects');
  },

  createProject(body: {
    name: string;
    root_path?: string;
    status?: ProjectStatus;
    architecture?: string;
  }) {
    return request<{ project: ProjectSummary }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  updateProject(
    id: string,
    body: Partial<{ name: string; root_path: string; status: ProjectStatus; architecture: string }>
  ) {
    return request<{ project: ProjectSummary }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },

  getProjectMemory(id: string) {
    return request<ProjectMemory>(`/api/projects/${encodeURIComponent(id)}/memory`);
  },

  search(q: string) {
    return request<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`);
  },

  listFiles(params?: { projectId?: string; fileType?: string; changeType?: string; q?: string }) {
    const qs = new URLSearchParams();
    if (params?.projectId) qs.set('projectId', params.projectId);
    if (params?.fileType) qs.set('fileType', params.fileType);
    if (params?.changeType) qs.set('changeType', params.changeType);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ files: SessionFile[] }>(`/api/files${suffix}`);
  },

  buildContext(body: {
    projectId: string;
    task: string;
    sessionIds: string[];
    includeDecisions?: boolean;
    includeFiles?: boolean;
    includeTasks?: boolean;
  }) {
    return request<ContextBuildResponse>('/api/context/build', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  checkDuplicates(body: { task: string; projectId?: string }) {
    return request<{ duplicates: DuplicateMatch[] }>('/api/context/check-duplicates', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  sendHookEvent(body: {
    eventType: HookEventType;
    sessionId?: string;
    payload?: Record<string, unknown>;
  }) {
    return request<HookEventResponse>('/api/hooks/event', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  importJsonl(body: {
    content: string;
    project_id?: string | null;
    surface?: SessionSurface;
    file_name?: string;
  }) {
    return request<ParsedJsonlResult>('/api/import/jsonl', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getSchema() {
    return request<{ sql: string }>('/api/schema');
  },

  getSyncStatus() {
    return request<LocalSyncStatus>('/api/sync/status');
  },

  triggerSyncScan() {
    return request<{ scanned_files: number; updated_sessions: string[]; status: LocalSyncStatus }>(
      '/api/sync/scan',
      { method: 'POST' }
    );
  },

  resetDemo() {
    return request<{ ok: boolean }>('/api/admin/reset-demo', { method: 'POST' });
  },

  clearDemo() {
    return request<{ ok: boolean }>('/api/admin/clear-demo', { method: 'POST' });
  },

  backfillUsage() {
    return request<{
      ok: boolean;
      total_candidates: number;
      updated: number;
      skipped_missing_file: number;
      skipped_no_usage_data: number;
    }>('/api/admin/backfill-usage', { method: 'POST' });
  },

  getHealthDiagnostics() {
    return request<HealthDiagnostics>('/api/health/diagnostics');
  },

  cleanupHealthFinding(category: HealthCategory, targetId: string) {
    return request<{ ok: boolean; rows_affected: number; message: string }>('/api/health/cleanup', {
      method: 'POST',
      body: JSON.stringify({ category, target_id: targetId }),
    });
  },

  getUsageSummary() {
    return request<UsageSummary>('/api/usage/summary');
  },

  refreshGitStatus(sessionId: string) {
    return request<SessionDetail>(`/api/sessions/${encodeURIComponent(sessionId)}/git-status/refresh`, {
      method: 'POST',
    });
  },
};
