import {
  CheckCircle2,
  Copy,
  GitBranch,
  Search,
  Sparkles,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type { ProjectSummary, SessionCounts, SessionListItem, SessionStatus } from '../types.ts';
import { formatCost, formatDurationMs, formatRelativeTime } from '../utils.ts';
import { GitStatusTag, OutcomeTag, SessionStatusTag, SurfaceIndicator } from './StatusLabel.tsx';

interface OverviewViewProps {
  sessions: SessionListItem[];
  counts: SessionCounts;
  projects: ProjectSummary[];
  loading: boolean;
  statusFilter: string;
  projectFilter: string;
  surfaceFilter: string;
  searchQuery: string;
  onStatusFilterChange: (status: string) => void;
  onProjectFilterChange: (projectId: string) => void;
  onSurfaceFilterChange: (surface: string) => void;
  onSearchQueryChange: (q: string) => void;
  onSelectSession: (id: string) => void;
  onResumeSession: (session: SessionListItem) => void;
  onQuickComplete: (session: SessionListItem) => void;
  onNavigateFollowups: () => void;
  onOpenNewSession: () => void;
  onResetFilters: () => void;
}

const STATUS_TABS: Array<{ id: string; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'working', label: 'Working' },
  { id: 'waiting_for_input', label: 'Waiting' },
  { id: 'idle_stopped', label: 'Idle' },
  { id: 'error', label: 'Errors' },
  { id: 'completed', label: 'Completed' },
  { id: 'done_with_followups', label: 'Needs follow-up' },
  { id: 'abandoned', label: 'Abandoned' },
];

export function OverviewView({
  sessions,
  counts,
  projects,
  loading,
  statusFilter,
  projectFilter,
  surfaceFilter,
  searchQuery,
  onStatusFilterChange,
  onProjectFilterChange,
  onSurfaceFilterChange,
  onSearchQueryChange,
  onSelectSession,
  onResumeSession,
  onQuickComplete,
  onNavigateFollowups,
  onOpenNewSession,
  onResetFilters,
}: OverviewViewProps) {
  const kpis: Array<{
    label: string;
    value: number;
    hint: string;
    tone: string;
    onClick: () => void;
    active: boolean;
  }> = [
    {
      label: 'Working',
      value: counts.working + counts.started,
      hint: `${counts.error} error${counts.error === 1 ? '' : 's'}`,
      tone: 'text-sky-300',
      onClick: () => onStatusFilterChange(statusFilter === 'working' ? 'all' : 'working'),
      active: statusFilter === 'working',
    },
    {
      label: 'Waiting for input',
      value: counts.waiting_for_input,
      hint: counts.waiting_for_input > 0 ? 'Needs response' : 'All clear',
      tone: counts.waiting_for_input > 0 ? 'text-amber-300' : 'text-slate-100',
      onClick: () =>
        onStatusFilterChange(statusFilter === 'waiting_for_input' ? 'all' : 'waiting_for_input'),
      active: statusFilter === 'waiting_for_input',
    },
    {
      label: 'Completed',
      value: counts.completed,
      hint: `${counts.idle_stopped} idle stopped`,
      tone: 'text-emerald-300',
      onClick: () => onStatusFilterChange(statusFilter === 'completed' ? 'all' : 'completed'),
      active: statusFilter === 'completed',
    },
    {
      label: 'Pending follow-ups',
      value: counts.open_tasks,
      hint: 'Open across projects',
      tone: 'text-slate-100',
      onClick: onNavigateFollowups,
      active: false,
    },
  ];

  const hasFilters =
    statusFilter !== 'all' ||
    projectFilter !== 'all' ||
    surfaceFilter !== 'all' ||
    searchQuery.trim() !== '';

  const getTabCount = (tabId: string): number => {
    if (tabId === 'all') return counts.total;
    if (tabId === 'working') return counts.working;
    if (tabId === 'waiting_for_input') return counts.waiting_for_input;
    if (tabId === 'idle_stopped') return counts.idle_stopped;
    if (tabId === 'error') return counts.error;
    if (tabId === 'completed') return counts.completed;
    return 0;
  };

  return (
    <div className="space-y-6">
      {/* 4 KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.onClick}
            className={`text-left p-5 rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7c6ef6] ${
              kpi.active
                ? 'bg-[#161c28] border-[#7c6ef6]/60'
                : 'bg-[#111620] border-white/[0.08] hover:border-white/[0.16] hover:bg-[#141a26]'
            }`}
          >
            <div className="text-xs font-medium text-slate-400">{kpi.label}</div>
            <div className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums font-mono ${kpi.tone}`}>
              {kpi.value}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">{kpi.hint}</div>
          </button>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#111620] border border-white/[0.08] overflow-x-auto max-w-full"
          role="tablist"
          aria-label="Filter sessions by status"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            const tabCount = getTabCount(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onStatusFilterChange(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7c6ef6] ${
                  active
                    ? 'bg-[#1f2737] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {tabCount}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Filter sessions…"
              aria-label="Filter sessions"
              className="w-full sm:w-52 pl-8 pr-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => onProjectFilterChange(e.target.value)}
            aria-label="Filter by project"
            className="px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
          >
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={surfaceFilter}
            onChange={(e) => onSurfaceFilterChange(e.target.value)}
            aria-label="Filter by surface"
            className="px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
          >
            <option value="all">All surfaces</option>
            <option value="cli">CLI</option>
            <option value="desktop">Desktop</option>
            <option value="vscode">VS Code</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Sessions Data Table */}
      <div className="rounded-xl bg-[#111620] border border-white/[0.08] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-slate-400">
                <th className="py-3 pl-5 pr-3 whitespace-nowrap">Session</th>
                <th className="py-3 px-3 whitespace-nowrap">Surface</th>
                <th className="py-3 px-3 whitespace-nowrap">Status</th>
                <th className="py-3 px-3 whitespace-nowrap hidden md:table-cell">Branch</th>
                <th className="py-3 px-3 whitespace-nowrap text-right hidden xl:table-cell">Cost</th>
                <th className="py-3 px-3 whitespace-nowrap text-right hidden lg:table-cell">Artifacts</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Updated</th>
                <th className="py-3 pl-3 pr-5 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading && sessions.length === 0 ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="h-[60px]">
                    <td colSpan={8} className="px-5 py-3">
                      <div className="h-4 w-2/3 rounded bg-white/[0.05] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : sessions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-14 text-center">
                    <div className="text-sm font-medium text-slate-200">
                      {hasFilters ? 'No matching sessions found' : 'No Claude Code sessions indexed yet'}
                    </div>
                    <p className="mt-1 text-xs text-slate-400 max-w-md mx-auto">
                      {hasFilters
                        ? 'Try clearing your status, surface, or project filters to inspect all tracked sessions.'
                        : 'Register a new session or import a local JSONL transcript from Hooks & Setup.'}
                    </p>
                    <div className="mt-4 flex items-center justify-center gap-3">
                      {hasFilters ? (
                        <button
                          type="button"
                          onClick={onResetFilters}
                          className="px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1c2333] text-slate-200 hover:bg-[#252e42] transition-colors"
                        >
                          Clear filters
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onOpenNewSession}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>New session</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                sessions.map((session) => (
                  <tr
                    key={session.id}
                    onClick={() => onSelectSession(session.id)}
                    className="group hover:bg-[#161c28] transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 pl-5 pr-3 min-w-[260px] max-w-[440px]">
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono text-xs font-medium text-slate-400 shrink-0 tabular-nums">
                          {session.id}
                        </span>
                        <span className="text-sm font-medium text-slate-100 group-hover:text-white truncate">
                          {session.title}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400 truncate">
                        <span>{session.project_name || 'Unassigned'}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="truncate">
                          {session.error_message || session.summary || session.objective}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <SurfaceIndicator surface={session.surface} />
                    </td>

                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <SessionStatusTag status={session.status as SessionStatus} />
                        <OutcomeTag session={session} />
                      </div>
                    </td>

                    <td className="py-3.5 px-3 whitespace-nowrap hidden md:table-cell">
                      {session.git_branch ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-400 max-w-[160px] truncate">
                            <GitBranch className="w-3 h-3 shrink-0 text-slate-500" />
                            <span className="truncate">{session.git_branch}</span>
                          </span>
                          <GitStatusTag session={session} />
                        </div>
                      ) : (
                        <span className="text-xs text-slate-600">—</span>
                      )}
                    </td>

                    <td className="py-3.5 px-3 whitespace-nowrap text-right hidden xl:table-cell">
                      <div className="text-xs font-mono tabular-nums text-slate-400">
                        {formatCost(session.cost_usd)}
                      </div>
                      <div className="text-[11px] text-slate-600">{formatDurationMs(session.api_duration_ms)}</div>
                    </td>

                    <td className="py-3.5 px-3 whitespace-nowrap text-right hidden lg:table-cell">
                      <div className="text-xs text-slate-400 font-mono tabular-nums">
                        <span>{session.file_count}f</span>
                        <span aria-hidden="true" className="mx-1 text-slate-600">·</span>
                        <span>{session.decision_count}d</span>
                        <span aria-hidden="true" className="mx-1 text-slate-600">·</span>
                        <span className={session.open_task_count > 0 ? 'text-amber-300' : 'text-slate-500'}>
                          {session.open_task_count}t
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-3 whitespace-nowrap text-right font-mono text-xs text-slate-400 tabular-nums">
                      {formatRelativeTime(session.last_event_at)}
                    </td>

                    <td
                      className="py-3.5 pl-3 pr-5 whitespace-nowrap text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        {session.status === 'idle_stopped' && (
                          <button
                            type="button"
                            onClick={() => onQuickComplete(session)}
                            title="Mark completed"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-emerald-400/25 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20 transition-colors whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Complete</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onResumeSession(session)}
                          title={`Copy: claude --resume ${session.claude_id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-white/[0.1] bg-[#181f2e] text-slate-200 hover:border-[#7c6ef6]/50 hover:text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Resume</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Subtle state-machine reminder matching PRD Page 3 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>
            Lifecycle: <span className="font-mono text-slate-400">started → working ⇄ waiting_for_input → idle_stopped → completed</span>
          </span>
        </div>
        <span>Stop hooks pause sessions as idle instead of marking them completed.</span>
      </div>
    </div>
  );
}
