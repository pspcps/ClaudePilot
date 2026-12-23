import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { api } from '../api.ts';
import type { DuplicateMatch, ProjectSummary, SessionSurface } from '../types.ts';

interface NewSessionModalProps {
  open: boolean;
  projects: ProjectSummary[];
  onClose: () => void;
  onCreated: (sessionId: string) => void;
  onSelectExisting: (sessionId: string) => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function NewSessionModal({
  open,
  projects,
  onClose,
  onCreated,
  onSelectExisting,
  onNotify,
}: NewSessionModalProps) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [surface, setSurface] = useState<SessionSurface>('cli');
  const [objective, setObjective] = useState('');
  const [gitBranch, setGitBranch] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && !projectId && projects.length > 0) {
      setProjectId(projects[0].id);
    }
  }, [open, projectId, projects]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Live FR-12 duplicate task detection while typing title/objective
  useEffect(() => {
    if (!open) return;
    const combined = `${title} ${objective}`.trim();
    if (combined.length < 8) {
      setDuplicates([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      api
        .checkDuplicates({ task: combined, projectId: projectId || undefined })
        .then((res) => {
          if (active) setDuplicates(res.duplicates);
        })
        .catch(() => {});
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, title, objective, projectId]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await api.createSession({
        title: title.trim(),
        project_id: projectId || null,
        surface,
        status: 'started',
        objective: objective.trim(),
        git_branch: gitBranch.trim() || undefined,
      });
      onNotify('Session registered', `${res.session.id} · ${res.session.title}`, 'success');
      setTitle('');
      setObjective('');
      setGitBranch('');
      setDuplicates([]);
      onCreated(res.session.id);
      onClose();
    } catch (err) {
      onNotify('Creation failed', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-label="Register new session"
        className="animate-modal-in relative w-full max-w-lg rounded-xl bg-[#111620] border border-white/[0.12] overflow-hidden shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-slate-100">Register Claude session</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Session title</span>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Redis cluster failover load test"
              className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Project</span>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
              >
                <option value="">Unassigned</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Surface</span>
              <select
                value={surface}
                onChange={(e) => setSurface(e.target.value as SessionSurface)}
                className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
              >
                <option value="cli">Claude Code CLI</option>
                <option value="desktop">Claude Desktop</option>
                <option value="vscode">VS Code Extension</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Objective</span>
            <textarea
              rows={3}
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="What engineering outcome should this session accomplish?"
              className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Git branch (optional)</span>
            <input
              type="text"
              value={gitBranch}
              onChange={(e) => setGitBranch(e.target.value)}
              placeholder="feat/failover-test"
              className="w-full px-3 py-2 text-xs font-mono bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
            />
          </label>

          {duplicates.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-400/[0.07] border border-amber-400/25 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Possible duplicate work found</span>
              </div>
              {duplicates.map((d) => (
                <div key={d.session_id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-200 truncate">
                    <span className="font-mono text-amber-200 mr-1.5">{d.session_id}</span>
                    {d.title} ({d.similarity}%)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectExisting(d.session_id);
                    }}
                    className="text-amber-300 hover:text-amber-200 underline whitespace-nowrap shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-white/[0.08] bg-[#0b0e14]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Creating…' : 'Create session'}
          </button>
        </div>
      </form>
    </div>
  );
}
