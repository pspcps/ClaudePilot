import { useState } from 'react';
import {
  ArrowUpRight,
  Edit3,
  FolderGit2,
  Plus,
  Check,
  X,
} from 'lucide-react';
import type { ProjectStatus, ProjectSummary } from '../types.ts';
import { PROJECT_STATUS_META } from '../utils.ts';

interface ProjectsViewProps {
  projects: ProjectSummary[];
  onCreateProject: (body: {
    name: string;
    root_path: string;
    status: ProjectStatus;
    architecture: string;
  }) => Promise<void>;
  onUpdateProject: (
    id: string,
    body: Partial<{ architecture: string; status: ProjectStatus; root_path: string }>
  ) => Promise<void>;
  onViewProjectSessions: (projectId: string) => void;
  onBuildContext: (projectId: string) => void;
}

export function ProjectsView({
  projects,
  onCreateProject,
  onUpdateProject,
  onViewProjectSessions,
  onBuildContext,
}: ProjectsViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRootPath, setNewRootPath] = useState('');
  const [newStatus, setNewStatus] = useState<ProjectStatus>('active');
  const [newArch, setNewArch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editArch, setEditArch] = useState('');
  const [editStatus, setEditStatus] = useState<ProjectStatus>('active');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreateProject({
        name: newName.trim(),
        root_path: newRootPath.trim(),
        status: newStatus,
        architecture: newArch.trim(),
      });
      setNewName('');
      setNewRootPath('');
      setNewStatus('active');
      setNewArch('');
      setShowCreate(false);
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (p: ProjectSummary) => {
    setEditingId(p.id);
    setEditArch(p.architecture);
    setEditStatus(p.status);
  };

  const saveEdit = async (id: string) => {
    await onUpdateProject(id, { architecture: editArch.trim(), status: editStatus });
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Project memory</h2>
          <p className="mt-1 text-xs text-slate-400">
            Persistent architecture notes, aggregated technical decisions, and open tasks grouped by repository.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New project</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-xl bg-[#111620] border border-white/[0.12] space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Register project</h3>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-slate-400 hover:text-slate-200 p-1"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Project name</span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Search Indexer"
                className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Local root path</span>
              <input
                type="text"
                value={newRootPath}
                onChange={(e) => setNewRootPath(e.target.value)}
                placeholder="~/dev/services/search"
                className="w-full px-3 py-2 text-xs font-mono bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Status</span>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ProjectStatus)}
                className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
              >
                <option value="active">Active</option>
                <option value="in_progress">In progress</option>
                <option value="research">Research</option>
                <option value="completed">Completed</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">Architecture notes</span>
            <textarea
              rows={3}
              value={newArch}
              onChange={(e) => setNewArch(e.target.value)}
              placeholder="Summarize core stack, invariants, and architectural choices so future sessions stay grounded."
              className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !newName.trim()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] disabled:opacity-50 transition-colors"
            >
              {submitting ? 'Saving…' : 'Create project'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {projects.map((p) => {
          const isEditing = editingId === p.id;
          const statusMeta = PROJECT_STATUS_META[p.status] ?? PROJECT_STATUS_META.active;
          return (
            <div
              key={p.id}
              className="p-6 rounded-xl bg-[#111620] border border-white/[0.08] flex flex-col gap-5"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className={statusMeta.colorClass}>{statusMeta.label}</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="font-mono truncate">{p.root_path || 'No root path'}</span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold text-slate-100 truncate">
                    {p.name}
                  </h3>
                </div>
                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => startEdit(p)}
                    className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors shrink-0"
                    title="Edit architecture notes"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {isEditing ? (
                <div className="space-y-3">
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ProjectStatus)}
                    className="px-2.5 py-1.5 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
                  >
                    <option value="active">Active</option>
                    <option value="in_progress">In progress</option>
                    <option value="research">Research</option>
                    <option value="completed">Completed</option>
                  </select>
                  <textarea
                    rows={3}
                    value={editArch}
                    onChange={(e) => setEditArch(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => saveEdit(p.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-[#7c6ef6] text-white hover:bg-[#6d5ce7]"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm leading-relaxed text-slate-300">
                  {p.architecture || 'No architecture notes recorded yet. Click edit to document key invariants.'}
                </p>
              )}

              {/* Numeric metrics row */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3 border-y border-white/[0.06] text-xs">
                <div>
                  <span className="font-mono font-semibold text-slate-100 tabular-nums">
                    {p.session_count}
                  </span>{' '}
                  <span className="text-slate-400">sessions</span>
                </div>
                <div>
                  <span className="font-mono font-semibold text-sky-300 tabular-nums">
                    {p.active_count}
                  </span>{' '}
                  <span className="text-slate-400">active</span>
                </div>
                <div>
                  <span className="font-mono font-semibold text-slate-100 tabular-nums">
                    {p.file_count}
                  </span>{' '}
                  <span className="text-slate-400">files</span>
                </div>
                <div>
                  <span className="font-mono font-semibold text-slate-100 tabular-nums">
                    {p.decision_count}
                  </span>{' '}
                  <span className="text-slate-400">decisions</span>
                </div>
                <div>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      p.open_task_count > 0 ? 'text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    {p.open_task_count}
                  </span>{' '}
                  <span className="text-slate-400">open tasks</span>
                </div>
              </div>

              {/* Aggregated key decisions */}
              <div className="space-y-2 flex-1">
                <div className="text-xs font-medium text-slate-400">Recent technical decisions</div>
                {p.key_decisions.length === 0 ? (
                  <p className="text-xs text-slate-500">No decisions logged yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {p.key_decisions.map((d) => (
                      <li key={d.id} className="text-xs text-slate-300 flex items-baseline gap-2">
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">
                          {d.session_id}
                        </span>
                        <span className="leading-snug">{d.decision}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Card footer actions */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onViewProjectSessions(p.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                >
                  <FolderGit2 className="w-3.5 h-3.5 text-slate-400" />
                  <span>View sessions</span>
                </button>
                <button
                  type="button"
                  onClick={() => onBuildContext(p.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-[#7c6ef6]/50 hover:text-white transition-colors whitespace-nowrap"
                >
                  <span>Build context</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
