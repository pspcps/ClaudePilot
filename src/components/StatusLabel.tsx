import {
  AlertCircle,
  CheckCircle2,
  Clock,
  PauseCircle,
  PlayCircle,
  Terminal,
  Monitor,
  Code2,
  Loader2,
} from 'lucide-react';
import type { SessionStatus, SessionSurface } from '../types.ts';
import { STATUS_META, SURFACE_META } from '../utils.ts';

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
