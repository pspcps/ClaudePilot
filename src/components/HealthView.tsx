import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, Wrench } from 'lucide-react';
import { api } from '../api.ts';
import type { HealthCategory, HealthFinding } from '../types.ts';

interface HealthViewProps {
  refreshKey: number;
  onDataChanged: () => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const CATEGORY_LABELS: Record<HealthCategory, string> = {
  duplicate_session_files: 'Duplicate file records',
  duplicate_pending_tasks: 'Duplicate follow-up tasks',
  duplicate_session_decisions: 'Duplicate decisions',
  orphaned_session: 'Orphaned sessions (transcript missing)',
  empty_project: 'Empty projects',
  desynced_cursor: 'Desynced sync cursors',
};

const CATEGORY_ORDER: HealthCategory[] = [
  'desynced_cursor',
  'orphaned_session',
  'duplicate_pending_tasks',
  'duplicate_session_files',
  'duplicate_session_decisions',
  'empty_project',
];

export function HealthView({ refreshKey, onDataChanged, onNotify }: HealthViewProps) {
  const [findings, setFindings] = useState<HealthFinding[]>([]);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cleaningUp, setCleaningUp] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api
      .getHealthDiagnostics()
      .then((res) => {
        setFindings(res.findings);
        setCheckedAt(res.checked_at);
      })
      .catch((err) => onNotify('Failed to load diagnostics', err instanceof Error ? err.message : undefined, 'error'))
      .finally(() => setLoading(false));
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCleanup = async (finding: HealthFinding) => {
    const key = `${finding.category}:${finding.target_id}`;
    setCleaningUp(key);
    try {
      const res = await api.cleanupHealthFinding(finding.category, finding.target_id);
      onNotify(res.ok ? 'Cleaned up' : 'Skipped', res.message, res.ok ? 'success' : 'warning');
      load();
      onDataChanged();
    } catch (err) {
      onNotify('Cleanup failed', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setCleaningUp(null);
    }
  };

  const grouped = CATEGORY_ORDER.map((category) => ({
    category,
    items: findings.filter((f) => f.category === category),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Data health</h2>
          <p className="mt-1 text-xs text-slate-400">
            Duplicates, orphaned sessions, and desynced sync cursors — the same categories found manually
            during the LOC-02 incident, now checked automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1c2333] text-slate-200 hover:bg-[#252e42] transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Re-check
        </button>
      </div>

      {checkedAt && (
        <p className="text-[11px] text-slate-500">Last checked {new Date(checkedAt).toLocaleTimeString()}</p>
      )}

      {!loading && grouped.length === 0 && (
        <div className="rounded-xl bg-[#111620] border border-white/[0.08] px-6 py-14 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-3" />
          <div className="text-sm font-medium text-slate-200">No issues found</div>
          <p className="mt-1 text-xs text-slate-400">All sessions, files, and sync cursors look clean.</p>
        </div>
      )}

      {grouped.map((group) => (
        <div key={group.category} className="rounded-xl bg-[#111620] border border-white/[0.08] overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.08]">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <h3 className="text-sm font-medium text-slate-100">{CATEGORY_LABELS[group.category]}</h3>
            <span className="text-xs text-slate-500">({group.items.length})</span>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {group.items.map((finding) => {
              const key = `${finding.category}:${finding.target_id}`;
              return (
                <div key={key} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-sm text-slate-200 truncate">{finding.label}</div>
                    <div className="mt-0.5 text-xs text-slate-500 truncate">{finding.detail}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCleanup(finding)}
                    disabled={cleaningUp === key}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-white/[0.1] bg-[#181f2e] text-slate-200 hover:border-[#7c6ef6]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Wrench className="w-3 h-3" />
                    {cleaningUp === key ? 'Cleaning…' : 'Clean up'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
