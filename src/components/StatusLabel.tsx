import {
  AlertCircle,
  CheckCircle2,
  Clock,
  GitBranch,
  GitMerge,
  GitPullRequest,
  PauseCircle,
  PlayCircle,
  Terminal,
  Monitor,
  Code2,
  Loader2,
} from 'lucide-react';
import type { SessionDetail, SessionListItem, SessionStatus, SessionSurface } from '../types.ts';
import { OUTCOME_META, STATUS_META, SURFACE_META } from '../utils.ts';

export function SessionStatusTag({ status }: { status: SessionStatus }) {
  const meta = STATUS_META[status];
  let Icon = PlayCircle;
  if (status === 'working') Icon = Loader2;
  else if (status === 'waiting_for_input') Icon = Clock;
  else if (status === 'idle_stopped') Icon = PauseCircle;
  else if (status === 'completed') Icon = CheckCircle2;
  else if (status === 'error') Icon = AlertCircle;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${meta.bgClass} ${meta.borderClass} ${meta.colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
      <span>{meta.shortLabel}</span>
    </span>
  );
}

export function OutcomeTag({ session }: { session: Pick<SessionListItem, 'outcome'> }) {
  const meta = OUTCOME_META[session.outcome];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${meta.bgClass} ${meta.borderClass} ${meta.colorClass}`}
    >
      {meta.label}
    </span>
  );
}

export function GitStatusTag({
  session,
}: {
  session: Pick<SessionDetail | SessionListItem, 'git_branch' | 'git_merged' | 'pr_state' | 'pr_number' | 'git_ahead' | 'git_behind' | 'git_status_checked_at'>;
}) {
  if (!session.git_branch) return null;
  if (!session.git_status_checked_at) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500 whitespace-nowrap shrink-0">
        <GitBranch className="w-3 h-3" strokeWidth={1.75} />
        Not checked yet
      </span>
    );
  }
  if (session.pr_state === 'open' && session.pr_number) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-amber-300 whitespace-nowrap shrink-0">
        <GitPullRequest className="w-3 h-3" strokeWidth={1.75} />
        PR #{session.pr_number} open
      </span>
    );
  }
  if (session.git_ahead === null || session.git_behind === null) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-500 whitespace-nowrap shrink-0">
        <GitBranch className="w-3 h-3" strokeWidth={1.75} />
        Not tracked (no repo found)
      </span>
    );
  }
  if (session.pr_state === 'merged' || session.git_merged === 1) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-emerald-300 whitespace-nowrap shrink-0">
        <GitMerge className="w-3 h-3" strokeWidth={1.75} />
        Merged
      </span>
    );
  }
  const ahead = session.git_ahead ?? 0;
  const behind = session.git_behind ?? 0;
  if (ahead === 0 && behind === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-slate-400 whitespace-nowrap shrink-0">
        <GitBranch className="w-3 h-3" strokeWidth={1.75} />
        Up to date
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-400 whitespace-nowrap shrink-0">
      <GitBranch className="w-3 h-3" strokeWidth={1.75} />
      {ahead} ahead, {behind} behind
    </span>
  );
}

export function SurfaceIndicator({ surface }: { surface: SessionSurface }) {
  const meta = SURFACE_META[surface];
  const Icon = surface === 'cli' ? Terminal : surface === 'desktop' ? Monitor : Code2;
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap shrink-0"
      title={meta.description}
    >
      <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} />
      <span>{meta.label}</span>
    </span>
  );
}
