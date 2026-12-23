import { useEffect, useState } from 'react';
import { Check, Plus, Trash2, ArrowRight } from 'lucide-react';
import { api } from '../api.ts';
import type { PendingTask, ProjectSummary, SessionListItem } from '../types.ts';
import { formatRelativeTime } from '../utils.ts';

interface FollowupsViewProps {
  projects: ProjectSummary[];
  sessions: SessionListItem[];
  refreshKey: number;
  onSelectSession: (sessionId: string) => void;
  onDataChanged: () => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function FollowupsView({
  projects,
  sessions,
  refreshKey,
  onSelectSession,
  onDataChanged,
  onNotify,
}: FollowupsViewProps) {
  const [tasks, setTasks] = useState<PendingTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [projectFilter, setProjectFilter] = useState('all');
  const [doneFilter, setDoneFilter] = useState<'all' | 'open' | 'done'>('open');
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskSessionId, setNewTaskSessionId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!newTaskSessionId && sessions.length > 0) {
      setNewTaskSessionId(sessions[0].id);
    }
  }, [sessions, newTaskSessionId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listTasks({ projectId: projectFilter, done: doneFilter })
      .then((res) => {
        if (active) setTasks(res.tasks);
      })
      .catch((err) => {
        if (active) onNotify('Failed to load follow-ups', err instanceof Error ? err.message : undefined, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectFilter, doneFilter, refreshKey, onNotify]);

  const handleToggle = async (task: PendingTask) => {
    const nextDone = task.is_done === 0;
    try {
      await api.toggleTask(task.id, nextDone);
      setTasks((prev) =>
        prev
          .map((t) => (t.id === task.id ? { ...t, is_done: nextDone ? 1 : 0 } : t))
          .filter((t) => {
            if (doneFilter === 'open') return t.is_done === 0;
            if (doneFilter === 'done') return t.is_done === 1;
            return true;
          })
      );
      onDataChanged();
    } catch (err) {
      onNotify('Update failed', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleDelete = async (taskId: number) => {
    try {
      await api.deleteTask(taskId);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      onDataChanged();
    } catch (err) {
      onNotify('Delete failed', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim() || !newTaskSessionId || submitting) return;
    setSubmitting(true);
    try {
      await api.addTask(newTaskSessionId, newTaskText.trim());
      setNewTaskText('');
      onNotify('Follow-up added', `Linked to ${newTaskSessionId}`, 'success');
      onDataChanged();
    } catch (err) {
      onNotify('Failed to add task', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Pending follow-ups</h2>
          <p className="mt-1 text-xs text-slate-400">
            Unfinished tasks extracted from sessions and manual wrap-ups so open loops stay visible.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#111620] border border-white/[0.08]">
            {(['open', 'done', 'all'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDoneFilter(mode)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors capitalize ${
                  doneFilter === mode
                    ? 'bg-[#1f2737] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter follow-ups by project"
            className="px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
          >
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Quick add follow-up */}
      <form
        onSubmit={handleAdd}
        className="flex flex-col sm:flex-row gap-2.5 p-4 rounded-xl bg-[#111620] border border-white/[0.08]"
      >
        <input
          type="text"
          value={newTaskText}
          onChange={(e) => setNewTaskText(e.target.value)}
          placeholder="Add a follow-up task…"
          aria-label="New follow-up task"
          className="flex-1 px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.08] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
        />
        <select
          value={newTaskSessionId}
          onChange={(e) => setNewTaskSessionId(e.target.value)}
          aria-label="Link to session"
          className="px-3 py-2 text-xs font-mono bg-[#0b0e14] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6] sm:w-48"
        >
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id} — {s.title.slice(0, 22)}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={submitting || !newTaskText.trim() || !newTaskSessionId}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add task</span>
        </button>
      </form>

      {/* Task list */}
      <div className="rounded-xl bg-[#111620] border border-white/[0.08] divide-y divide-white/[0.06]">
        {loading && tasks.length === 0 ? (
          <div className="p-6 space-y-3">
            <div className="h-4 w-3/4 rounded bg-white/[0.05] animate-pulse" />
            <div className="h-4 w-2/3 rounded bg-white/[0.05] animate-pulse" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="text-sm font-medium text-slate-200">
              {doneFilter === 'open' ? 'No pending follow-ups' : 'No tasks in this view'}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Every tracked engineering loop is clear for the selected filter.
            </p>
          </div>
        ) : (
          tasks.map((task) => {
            const done = task.is_done === 1;
            return (
              <div
                key={task.id}
                className="flex items-start justify-between gap-4 px-5 py-4 hover:bg-[#161c28] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => handleToggle(task)}
                    aria-label={done ? 'Mark as open' : 'Mark as completed'}
                    className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                      done
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : 'border-white/[0.25] hover:border-[#7c6ef6]'
                    }`}
                  >
                    {done && <Check className="w-3 h-3" strokeWidth={2.5} />}
                  </button>
                  <div className="min-w-0">
                    <div
                      className={`text-sm leading-snug ${
                        done ? 'text-slate-500 line-through' : 'text-slate-100'
                      }`}
                    >
                      {task.description}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                      <button
                        type="button"
                        onClick={() => onSelectSession(task.session_id)}
                        className="inline-flex items-center gap-1 font-mono text-slate-300 hover:text-[#9c91f9] transition-colors"
                      >
                        <span>{task.session_id}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span>{task.project_name || 'Unassigned'}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono">{formatRelativeTime(task.created_at)}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleDelete(task.id)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-400/10 transition-colors shrink-0"
                  aria-label="Delete task"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
