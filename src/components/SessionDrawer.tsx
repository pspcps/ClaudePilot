import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api.ts';
import type { SessionDetail, SessionStatus } from '../types.ts';
import {
  buildVsCodeHref,
  CHANGE_TYPE_LABELS,
  copyText,
  FILE_TYPE_LABELS,
  formatTimestamp,
  STATUS_META,
} from '../utils.ts';
import { SessionStatusTag, SurfaceIndicator } from './StatusLabel.tsx';

interface SessionDrawerProps {
  sessionId: string | null;
  refreshKey: number;
  onClose: () => void;
  onDataChanged: () => void;
  onBuildContextForProject: (projectId: string) => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const ALL_STATUSES: SessionStatus[] = [
  'started',
  'working',
  'waiting_for_input',
  'idle_stopped',
  'completed',
  'error',
];

export function SessionDrawer({
  sessionId,
  refreshKey,
  onClose,
  onDataChanged,
  onBuildContextForProject,
  onNotify,
}: SessionDrawerProps) {
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [showDiff, setShowDiff] = useState(false);

  const [newDecision, setNewDecision] = useState('');
  const [newRationale, setNewRationale] = useState('');
  const [newTask, setNewTask] = useState('');

  useEffect(() => {
    if (!sessionId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading(true);
    api
      .getSession(sessionId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) onNotify('Failed to load session', err instanceof Error ? err.message : undefined, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId, refreshKey, onNotify]);

  useEffect(() => {
    if (!sessionId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sessionId, onClose]);

  if (!sessionId) return null;

  const handleCopyResume = async () => {
    if (!detail) return;
    try {
      const res = await api.resumeSession(detail.id);
      const ok = await copyText(res.command);
      if (ok) {
        setCopiedCmd(true);
        setTimeout(() => setCopiedCmd(false), 1800);
        onNotify('Resume command copied', res.command, 'success');
      }
      onDataChanged();
    } catch (err) {
      onNotify('Copy failed', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleStatusChange = async (nextStatus: SessionStatus) => {
    if (!detail || detail.status === nextStatus) return;
    try {
      const updated = await api.updateSession(detail.id, { status: nextStatus });
      setDetail(updated);
      onNotify('Status updated', `${detail.id} → ${STATUS_META[nextStatus].label}`, 'info');
      onDataChanged();
    } catch (err) {
      onNotify('Status update failed', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleAddDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newDecision.trim()) return;
    try {
      const added = await api.addDecision(detail.id, {
        decision: newDecision.trim(),
        rationale: newRationale.trim(),
      });
      setDetail((prev) =>
        prev ? { ...prev, decisions: [added, ...prev.decisions] } : prev
      );
      setNewDecision('');
      setNewRationale('');
      onDataChanged();
    } catch (err) {
      onNotify('Failed to add decision', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleDeleteDecision = async (decisionId: number) => {
    if (!detail) return;
    await api.deleteDecision(detail.id, decisionId);
    setDetail((prev) =>
      prev ? { ...prev, decisions: prev.decisions.filter((d) => d.id !== decisionId) } : prev
    );
    onDataChanged();
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newTask.trim()) return;
    try {
      const added = await api.addTask(detail.id, newTask.trim());
      setDetail((prev) => (prev ? { ...prev, tasks: [added, ...prev.tasks] } : prev));
      setNewTask('');
      onDataChanged();
    } catch (err) {
      onNotify('Failed to add task', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleToggleTask = async (taskId: number, currentDone: number) => {
    if (!detail) return;
    const nextDone = currentDone === 0;
    await api.toggleTask(taskId, nextDone);
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === taskId ? { ...t, is_done: nextDone ? 1 : 0 } : t
            ),
          }
        : prev
    );
    onDataChanged();
  };

  const handleDeleteSession = async () => {
    if (!detail) return;
    await api.deleteSession(detail.id);
    onNotify('Session removed', detail.id, 'info');
    onDataChanged();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Session details"
        className="animate-drawer-in relative w-full max-w-2xl h-full bg-[#0e131c] border-l border-white/[0.1] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-white/[0.08] shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="font-mono font-medium text-slate-200">{detail?.id || sessionId}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{detail?.project_name || 'Unassigned'}</span>
              {detail && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <SurfaceIndicator surface={detail.surface} />
                </>
              )}
            </div>
            <h2 className="mt-1.5 text-lg font-semibold text-slate-100 leading-snug">
              {detail?.title || 'Loading session…'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {loading && !detail ? (
            <div className="space-y-4">
              <div className="h-5 w-1/2 rounded bg-white/[0.05] animate-pulse" />
              <div className="h-16 w-full rounded bg-white/[0.05] animate-pulse" />
              <div className="h-24 w-full rounded bg-white/[0.05] animate-pulse" />
            </div>
          ) : detail ? (
            <>
              {/* Resume command bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#111620] border border-white/[0.08]">
                <code className="text-xs text-slate-200 break-all">{detail.resume_command}</code>
                <button
                  type="button"
                  onClick={handleCopyResume}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedCmd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCmd ? 'Copied' : 'Copy resume'}</span>
                </button>
              </div>

              {/* Error banner if present */}
              {detail.error_message && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-400/10 border border-rose-400/25 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <div className="font-mono leading-relaxed">{detail.error_message}</div>
                </div>
              )}

              {/* Status & Quick Lifecycle */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-slate-400">Status</span>
                  <SessionStatusTag status={detail.status} />
                </div>
                <select
                  value={detail.status}
                  onChange={(e) => handleStatusChange(e.target.value as SessionStatus)}
                  aria-label="Change session status"
                  className="px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.1] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
                >
                  {ALL_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      Set to {STATUS_META[st].label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Objective & Summary */}
              <section className="space-y-3">
                <div>
                  <h3 className="text-xs font-medium text-slate-400">Objective</h3>
                  <p className="mt-1 text-sm text-slate-200 leading-relaxed">
                    {detail.objective || '—'}
                  </p>
                </div>
                <div>
                  <h3 className="text-xs font-medium text-slate-400">Latest summary</h3>
                  <p className="mt-1 text-sm text-slate-300 leading-relaxed">
                    {detail.summary || '—'}
                  </p>
                </div>
              </section>

              {/* Git & Diff Correlation (FR-09) */}
              {(detail.git_branch || detail.git_commit || detail.git_diff_stat) && (
                <section className="p-4 rounded-xl bg-[#111620] border border-white/[0.08] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                      {detail.git_branch && (
                        <span className="inline-flex items-center gap-1.5 text-slate-200">
                          <GitBranch className="w-3.5 h-3.5 text-slate-400" />
                          {detail.git_branch}
                        </span>
                      )}
                      {detail.git_commit && (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <GitCommitHorizontal className="w-3.5 h-3.5" />
                          {detail.git_commit}
                        </span>
                      )}
                    </div>
                    {detail.git_diff_preview && (
                      <button
                        type="button"
                        onClick={() => setShowDiff((v) => !v)}
                        className="text-xs text-[#9c91f9] hover:text-white transition-colors"
                      >
                        {showDiff ? 'Hide diff' : 'Show diff'}
                      </button>
                    )}
                  </div>
                  {detail.git_diff_stat && (
                    <div className="text-xs font-mono text-slate-400">{detail.git_diff_stat}</div>
                  )}
                  {showDiff && detail.git_diff_preview && (
                    <pre className="mt-2 p-3 rounded-lg bg-[#0b0e14] border border-white/[0.06] font-mono text-[11px] leading-relaxed text-slate-300 overflow-x-auto m-0">
                      {detail.git_diff_preview}
                    </pre>
                  )}
                </section>
              )}

              {/* Technical Decisions */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-semibold text-slate-200">
                  Technical decisions ({detail.decisions.length})
                </h3>
                {detail.decisions.length === 0 ? (
                  <p className="text-xs text-slate-500">No decisions recorded for this session yet.</p>
                ) : (
                  <div className="space-y-2">
                    {detail.decisions.map((d) => (
                      <div
                        key={d.id}
                        className="p-3 rounded-lg bg-[#111620] border border-white/[0.06] flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-100 leading-snug">
                            {d.decision}
                          </div>
                          {d.rationale && (
                            <p className="mt-1 text-xs text-slate-400 leading-snug">
                              {d.rationale}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteDecision(d.id)}
                          className="p-1 text-slate-500 hover:text-rose-300 transition-colors shrink-0"
                          aria-label="Delete decision"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddDecision} className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={newDecision}
                    onChange={(e) => setNewDecision(e.target.value)}
                    placeholder="Record a technical decision…"
                    className="w-full px-3 py-2 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newRationale}
                      onChange={(e) => setNewRationale(e.target.value)}
                      placeholder="Rationale (optional)"
                      className="flex-1 px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
                    />
                    <button
                      type="submit"
                      disabled={!newDecision.trim()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-[#7c6ef6]/50 disabled:opacity-40 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </form>
              </section>

              {/* Generated Files */}
              <section className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-semibold text-slate-200">
                  Tracked files ({detail.files.length})
                </h3>
                {detail.files.length === 0 ? (
                  <p className="text-xs text-slate-500">No files tracked yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.files.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#111620] border border-white/[0.06]"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs text-slate-200 truncate">
                            {f.file_path}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {FILE_TYPE_LABELS[f.file_type]} · {CHANGE_TYPE_LABELS[f.change_type]}
                          </div>
                        </div>
                        <a
                          href={buildVsCodeHref(f.file_path)}
                          className="p-1.5 text-slate-400 hover:text-white transition-colors shrink-0"
                          title="Open in VS Code"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Pending Tasks */}
              <section className="space-y-2.5 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-semibold text-slate-200">
                  Follow-up tasks ({detail.tasks.length})
                </h3>
                <div className="space-y-1.5">
                  {detail.tasks.map((t) => {
                    const done = t.is_done === 1;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleToggleTask(t.id, t.is_done)}
                        className="w-full text-left flex items-start gap-2.5 px-3 py-2 rounded-lg bg-[#111620] border border-white/[0.06] hover:border-white/[0.14] transition-colors"
                      >
                        <span
                          className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                            done
                              ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                              : 'border-white/[0.25]'
                          }`}
                        >
                          {done && <Check className="w-2.5 h-2.5" strokeWidth={2.5} />}
                        </span>
                        <span
                          className={`text-xs leading-snug ${
                            done ? 'text-slate-500 line-through' : 'text-slate-200'
                          }`}
                        >
                          {t.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <form onSubmit={handleAddTask} className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    placeholder="Add follow-up task…"
                    className="flex-1 px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
                  />
                  <button
                    type="submit"
                    disabled={!newTask.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-[#7c6ef6]/50 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </form>
              </section>

              {/* Transcript Preview */}
              {detail.transcript_text && (
                <section className="space-y-2 pt-2 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-200">Transcript snippet</h3>
                    {detail.transcript_path && (
                      <span className="font-mono text-[11px] text-slate-500 truncate max-w-[300px]">
                        {detail.transcript_path}
                      </span>
                    )}
                  </div>
                  <pre className="p-3.5 rounded-lg bg-[#0b0e14] border border-white/[0.06] font-mono text-[11px] leading-relaxed text-slate-300 whitespace-pre-wrap break-words max-h-56 overflow-y-auto m-0">
                    {detail.transcript_text}
                  </pre>
                </section>
              )}

              {/* Lifecycle Events */}
              <section className="space-y-2 pt-2 border-t border-white/[0.06]">
                <h3 className="text-xs font-semibold text-slate-200">
                  Lifecycle events ({detail.events.length})
                </h3>
                <div className="space-y-1.5">
                  {detail.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-baseline justify-between gap-3 text-xs py-1 border-b border-white/[0.04] last:border-b-0"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-slate-200">{ev.event_type}</span>
                        <span className="ml-2 font-mono text-[11px] text-slate-500 break-all">
                          {ev.payload_json}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                        {formatTimestamp(ev.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          ) : null}
        </div>

        {/* Footer */}
        {detail && (
          <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-white/[0.08] bg-[#0b0e14] shrink-0">
            <button
              type="button"
              onClick={handleDeleteSession}
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-rose-300 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete session</span>
            </button>
            {detail.project_id && (
              <button
                type="button"
                onClick={() => {
                  onBuildContextForProject(detail.project_id!);
                  onClose();
                }}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-[#7c6ef6]/60 hover:text-white transition-colors"
              >
                Build context package
              </button>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
