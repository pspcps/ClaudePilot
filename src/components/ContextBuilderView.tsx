import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  Check,
  ArrowUpRight,
} from 'lucide-react';
import { api } from '../api.ts';
import type {
  ContextBuildResponse,
  ProjectSummary,
  SessionListItem,
} from '../types.ts';
import { copyText, downloadMarkdown } from '../utils.ts';
import { SessionStatusTag } from './StatusLabel.tsx';

interface ContextBuilderViewProps {
  projects: ProjectSummary[];
  sessions: SessionListItem[];
  initialProjectId?: string;
  onSelectSession: (sessionId: string) => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function ContextBuilderView({
  projects,
  sessions,
  initialProjectId,
  onSelectSession,
  onNotify,
}: ContextBuilderViewProps) {
  const [projectId, setProjectId] = useState(
    initialProjectId || projects[0]?.id || ''
  );
  const [task, setTask] = useState(
    'Add support for another country and validate performance under 800 RPS.'
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [includeDecisions, setIncludeDecisions] = useState(true);
  const [includeFiles, setIncludeFiles] = useState(true);
  const [includeTasks, setIncludeTasks] = useState(true);
  const [result, setResult] = useState<ContextBuildResponse | null>(null);
  const [copied, setCopied] = useState(false);

  // Sync project selection if navigated from Projects card
  useEffect(() => {
    if (initialProjectId) {
      setProjectId(initialProjectId);
    } else if (!projectId && projects.length > 0) {
      setProjectId(projects[0].id);
    }
  }, [initialProjectId, projects, projectId]);

  const projectSessions = sessions.filter((s) => s.project_id === projectId);

  // Select all project sessions by default whenever project changes
  useEffect(() => {
    if (!projectId) return;
    const ids = sessions.filter((s) => s.project_id === projectId).map((s) => s.id);
    setSelectedIds(ids);
  }, [projectId, sessions]);

  // Live rebuild context package via backend
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    const timer = setTimeout(() => {
      api
        .buildContext({
          projectId,
          task,
          sessionIds: selectedIds,
          includeDecisions,
          includeFiles,
          includeTasks,
        })
        .then((res) => {
          if (active) setResult(res);
        })
        .catch(() => {
          // Silently wait for next valid state
        });
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [projectId, task, selectedIds, includeDecisions, includeFiles, includeTasks]);

  const toggleSession = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopy = async () => {
    if (!result?.markdown) return;
    const ok = await copyText(result.markdown);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onNotify('Context package copied', `${result.estimated_tokens} est. tokens`, 'success');
    }
  };

  const handleDownload = () => {
    if (!result?.markdown) return;
    const slug = (result.project_id || 'context').replace(/[^a-z0-9-_]/gi, '-');
    downloadMarkdown(`context-${slug}.md`, result.markdown);
    onNotify('Downloaded Markdown', `context-${slug}.md`, 'info');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Context recovery builder</h2>
          <p className="mt-1 text-xs text-slate-400">
            Assemble a token-efficient Markdown prompt from summaries, decisions, files, and open tasks instead of dumping raw transcripts.
          </p>
        </div>
        {result && (
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
            <span className="text-slate-300">
              <span className="text-emerald-300 font-semibold">{result.savings_pct}%</span> fewer tokens
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">
              ~{result.estimated_tokens.toLocaleString()} vs {result.raw_transcript_tokens.toLocaleString()} raw
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Config Column */}
        <div className="xl:col-span-5 space-y-5">
          <div className="p-5 rounded-xl bg-[#111620] border border-white/[0.08] space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Project</span>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">New task / prompt</span>
              <textarea
                rows={4}
                value={task}
                onChange={(e) => setTask(e.target.value)}
                placeholder="Describe what you want Claude to tackle next…"
                className="w-full px-3 py-2.5 text-xs leading-relaxed bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
              />
            </label>

            {/* FR-12 Duplicate Task Detection Alert */}
            {result && result.duplicates.length > 0 && (
              <div className="p-3.5 rounded-lg bg-amber-400/[0.07] border border-amber-400/25 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Similar session detected (duplicate check)</span>
                </div>
                <div className="space-y-2">
                  {result.duplicates.map((dup) => (
                    <div
                      key={dup.session_id}
                      className="flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-slate-200 font-medium truncate">
                          <span className="font-mono text-amber-200 mr-1.5">{dup.session_id}</span>
                          {dup.title}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {dup.similarity}% overlap · {dup.matched_terms.join(', ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectSession(dup.session_id)}
                        className="inline-flex items-center gap-0.5 text-[11px] text-amber-300 hover:text-amber-200 whitespace-nowrap shrink-0"
                      >
                        <span>Inspect</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Section toggles */}
            <div className="pt-1 space-y-2">
              <div className="text-xs font-medium text-slate-400">Include sections</div>
              <div className="flex flex-wrap gap-3">
                {[
                  { label: 'Key decisions', checked: includeDecisions, set: setIncludeDecisions },
                  { label: 'Referenced files', checked: includeFiles, set: setIncludeFiles },
                  { label: 'Pending tasks', checked: includeTasks, set: setIncludeTasks },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={opt.checked}
                      onChange={(e) => opt.set(e.target.checked)}
                      className="accent-[#7c6ef6] rounded"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Past sessions selector */}
          <div className="p-5 rounded-xl bg-[#111620] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">Relevant past sessions</span>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={() => setSelectedIds(projectSessions.map((s) => s.id))}
                  className="hover:text-slate-200 transition-colors"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="hover:text-slate-200 transition-colors"
                >
                  Clear
                </button>
              </div>
            </div>

            {projectSessions.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No sessions linked to this project yet.
              </p>
            ) : (
              <div className="space-y-2">
                {projectSessions.map((s) => {
                  const checked = selectedIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#161c28] border-[#7c6ef6]/40'
                          : 'bg-[#0b0e14] border-white/[0.06] hover:border-white/[0.14]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSession(s.id)}
                        className="mt-0.5 accent-[#7c6ef6]"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-100 truncate">
                            <span className="font-mono text-slate-400 mr-1.5">{s.id}</span>
                            {s.title}
                          </span>
                          <SessionStatusTag status={s.status} />
                        </div>
                        <p className="text-xs text-slate-400 line-clamp-2">
                          {s.summary || s.objective}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Live Markdown Output */}
        <div className="xl:col-span-7 rounded-xl bg-[#111620] border border-white/[0.08] overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08]">
            <div>
              <div className="text-xs font-medium text-slate-200">
                Generated Markdown context package
              </div>
              {result && (
                <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                  {result.included_sessions.length} session{result.included_sessions.length === 1 ? '' : 's'}
                  {' · '}
                  {result.decision_count} decision{result.decision_count === 1 ? '' : 's'}
                  {' · '}
                  {result.file_count} file{result.file_count === 1 ? '' : 's'}
                  {' · '}
                  {result.pending_task_count} task{result.pending_task_count === 1 ? '' : 's'}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                disabled={!result}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-white/[0.2] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .md</span>
              </button>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!result}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Markdown'}</span>
              </button>
            </div>
          </div>

          <pre className="p-5 font-mono text-xs leading-relaxed text-slate-200 bg-[#0b0e14] overflow-x-auto whitespace-pre-wrap break-words min-h-[420px] m-0">
            {result?.markdown || '# Context Package\n\nSelect a project to generate a prompt.'}
          </pre>
        </div>
      </div>
    </div>
  );
}
