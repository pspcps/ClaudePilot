import type {
  FileChangeType,
  FileType,
  ProjectStatus,
  SessionOutcome,
  SessionStatus,
  SessionSurface,
} from './types.ts';

export const STATUS_META: Record<
  SessionStatus,
  { label: string; shortLabel: string; colorClass: string; bgClass: string; borderClass: string }
> = {
  started: {
    label: 'Started',
    shortLabel: 'Started',
    colorClass: 'text-slate-300',
    bgClass: 'bg-slate-400/10',
    borderClass: 'border-slate-400/25',
  },
  working: {
    label: 'Working',
    shortLabel: 'Working',
    colorClass: 'text-sky-300',
    bgClass: 'bg-sky-400/10',
    borderClass: 'border-sky-400/25',
  },
  waiting_for_input: {
    label: 'Waiting for input',
    shortLabel: 'Waiting',
    colorClass: 'text-amber-300',
    bgClass: 'bg-amber-400/10',
    borderClass: 'border-amber-400/25',
  },
  idle_stopped: {
    label: 'Idle (stopped)',
    shortLabel: 'Idle',
    colorClass: 'text-slate-300',
    bgClass: 'bg-slate-500/15',
    borderClass: 'border-slate-400/25',
  },
  completed: {
    label: 'Completed',
    shortLabel: 'Completed',
    colorClass: 'text-emerald-300',
    bgClass: 'bg-emerald-400/10',
    borderClass: 'border-emerald-400/25',
  },
  error: {
    label: 'Error',
    shortLabel: 'Error',
    colorClass: 'text-rose-300',
    bgClass: 'bg-rose-400/10',
    borderClass: 'border-rose-400/25',
  },
};

// Derived outcome shown alongside the raw status tag — status alone can't tell
// "done, nothing left" from "done but has 5 open follow-ups" from "abandoned."
export const OUTCOME_META: Record<
  SessionOutcome,
  { label: string; colorClass: string; bgClass: string; borderClass: string }
> = {
  active: { label: 'Active', colorClass: 'text-sky-300', bgClass: 'bg-sky-400/10', borderClass: 'border-sky-400/25' },
  error: { label: 'Error', colorClass: 'text-rose-300', bgClass: 'bg-rose-400/10', borderClass: 'border-rose-400/25' },
  done_clean: {
    label: 'Done',
    colorClass: 'text-emerald-300',
    bgClass: 'bg-emerald-400/10',
    borderClass: 'border-emerald-400/25',
  },
  done_with_followups: {
    label: 'Needs follow-up',
    colorClass: 'text-amber-300',
    bgClass: 'bg-amber-400/10',
    borderClass: 'border-amber-400/25',
  },
  abandoned: {
    label: 'Abandoned',
    colorClass: 'text-slate-400',
    bgClass: 'bg-slate-500/15',
    borderClass: 'border-slate-400/25',
  },
};

export const SURFACE_META: Record<SessionSurface, { label: string; description: string }> = {
  cli: { label: 'CLI', description: 'Claude Code CLI' },
  desktop: { label: 'Desktop', description: 'Claude Desktop' },
  vscode: { label: 'VS Code', description: 'VS Code Extension' },
};

export const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; colorClass: string }> = {
  active: { label: 'Active', colorClass: 'text-emerald-300' },
  in_progress: { label: 'In progress', colorClass: 'text-sky-300' },
  research: { label: 'Research', colorClass: 'text-violet-300' },
  completed: { label: 'Completed', colorClass: 'text-slate-300' },
};

export const FILE_TYPE_LABELS: Record<FileType, string> = {
  source: 'Source',
  docs: 'Docs',
  database: 'Database',
  config: 'Config',
};

export const CHANGE_TYPE_LABELS: Record<FileChangeType, string> = {
  created: 'Created',
  modified: 'Modified',
  analyzed: 'Analyzed',
};

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function buildVsCodeHref(filePath: string): string {
  const cleaned = filePath.replace(/^~\//, '/Users/dev/');
  const normalized = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return `vscode://file${encodeURI(normalized)}`;
}

export function downloadMarkdown(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatCost(usd: number | null | undefined): string {
  if (usd === null || usd === undefined) return '—';
  if (usd === 0) return '$0.00';
  return usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms <= 0) return '—';
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${totalSeconds}s`;
}

export function formatTokens(count: number | null | undefined): string {
  if (!count) return '—';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
  return String(count);
}
