import { useEffect, useMemo, useState } from 'react';
import { Clock3, Cpu, DollarSign, FileCode2, Minus, Plus } from 'lucide-react';
import { api } from '../api.ts';
import type { UsageSummary } from '../types.ts';
import { formatCost, formatTokens } from '../utils.ts';

const HEATMAP_DAYS = 119; // ~17 weeks, GitHub-style contribution grid

function buildHeatmapCells(byDay: Array<{ day: string; cost_usd: number }>): Array<{ date: string; cost: number }> {
  const costByDate = new Map(byDay.map((d) => [d.day, d.cost_usd]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - HEATMAP_DAYS);
  start.setDate(start.getDate() - start.getDay()); // align to Sunday

  const cells: Array<{ date: string; cost: number }> = [];
  const cur = new Date(start);
  while (cur <= today) {
    const iso = cur.toISOString().slice(0, 10);
    cells.push({ date: iso, cost: costByDate.get(iso) ?? 0 });
    cur.setDate(cur.getDate() + 1);
  }
  return cells;
}

// Sequential, single-hue intensity bins on the app's existing accent color —
// no new palette to validate, just lighter→darker steps of #7c6ef6.
function heatmapCellClass(cost: number, maxCost: number): string {
  if (cost <= 0) return 'bg-white/[0.04]';
  const ratio = maxCost > 0 ? cost / maxCost : 0;
  if (ratio <= 0.25) return 'bg-[#7c6ef6]/25';
  if (ratio <= 0.5) return 'bg-[#7c6ef6]/45';
  if (ratio <= 0.75) return 'bg-[#7c6ef6]/70';
  return 'bg-[#7c6ef6]';
}

const HOUR_LABELS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));

interface UsageViewProps {
  refreshKey: number;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function UsageView({ refreshKey, onNotify }: UsageViewProps) {
  const [summary, setSummary] = useState<UsageSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getUsageSummary()
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch((err) => {
        if (active) onNotify('Failed to load usage', err instanceof Error ? err.message : undefined, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, onNotify]);

  const kpis = [
    { label: 'Total cost', value: formatCost(summary?.total_cost_usd ?? null), hint: 'All synced sessions' },
    {
      label: 'Tokens used',
      value: formatTokens((summary?.total_input_tokens ?? 0) + (summary?.total_output_tokens ?? 0)),
      hint: `${formatTokens(summary?.total_input_tokens)} in · ${formatTokens(summary?.total_output_tokens)} out`,
    },
    { label: 'Lines added', value: String(summary?.total_lines_added ?? 0), hint: 'Across all sessions' },
    { label: 'Lines removed', value: String(summary?.total_lines_removed ?? 0), hint: 'Across all sessions' },
  ];

  const maxDayCost = Math.max(1, ...(summary?.by_day ?? []).map((d) => d.cost_usd));

  const heatmapCells = useMemo(() => buildHeatmapCells(summary?.by_day ?? []), [summary]);
  const heatmapWeeks = useMemo(() => {
    const weeks: Array<Array<{ date: string; cost: number }>> = [];
    for (let i = 0; i < heatmapCells.length; i += 7) {
      weeks.push(heatmapCells.slice(i, i + 7));
    }
    return weeks;
  }, [heatmapCells]);
  const maxHeatmapCost = Math.max(0, ...heatmapCells.map((c) => c.cost));

  const maxModelCost = Math.max(1, ...(summary?.by_model ?? []).map((m) => m.cost_usd));
  const maxHourCount = Math.max(1, ...(summary?.by_hour ?? []).map((h) => h.session_count));
  const hourCounts = new Map((summary?.by_hour ?? []).map((h) => [h.hour, h.session_count]));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">Usage & cost</h2>
        <p className="mt-1 text-xs text-slate-400">
          Parsed from each session's transcript cost checkpoints — not all sessions have one yet, run a
          usage backfill from Hooks & setup to fill in older sessions.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="p-5 rounded-xl border bg-[#111620] border-white/[0.08]">
            <div className="text-xs font-medium text-slate-400">{kpi.label}</div>
            <div className="mt-2 text-3xl font-semibold tracking-tight tabular-nums font-mono text-slate-100">
              {kpi.value}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">{kpi.hint}</div>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="h-40 rounded-xl bg-[#111620] border border-white/[0.08] animate-pulse" />
      ) : (
        <>
          {(summary?.by_day.length ?? 0) > 0 && (
            <div className="rounded-xl bg-[#111620] border border-white/[0.08] p-5">
              <h3 className="text-sm font-medium text-slate-100 mb-4 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-[#9b8ffc]" />
                Cost by day
              </h3>
              <div className="flex items-end gap-1 h-28">
                {summary!.by_day.map((d) => (
                  <div
                    key={d.day}
                    title={`${d.day}: ${formatCost(d.cost_usd)}`}
                    className="flex-1 min-w-[6px] rounded-t bg-[#7c6ef6]/70 hover:bg-[#7c6ef6] transition-colors"
                    style={{ height: `${Math.max(4, (d.cost_usd / maxDayCost) * 100)}%` }}
                  />
                ))}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-slate-500">
                <span>{summary!.by_day[0]?.day}</span>
                <span>{summary!.by_day[summary!.by_day.length - 1]?.day}</span>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-[#111620] border border-white/[0.08] p-5">
            <h3 className="text-sm font-medium text-slate-100 mb-4 flex items-center gap-1.5">
              <Clock3 className="w-3.5 h-3.5 text-[#9b8ffc]" />
              Activity heatmap
            </h3>
            <div className="flex gap-[3px] overflow-x-auto pb-1">
              {heatmapWeeks.map((week) => (
                <div key={week[0]?.date} className="flex flex-col gap-[3px]">
                  {week.map((cell) => (
                    <div
                      key={cell.date}
                      title={`${cell.date}: ${formatCost(cell.cost)}`}
                      className={`w-2.5 h-2.5 rounded-[2px] ${heatmapCellClass(cell.cost, maxHeatmapCost)}`}
                    />
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
              <span>Less</span>
              <div className="w-2.5 h-2.5 rounded-[2px] bg-white/[0.04]" />
              <div className="w-2.5 h-2.5 rounded-[2px] bg-[#7c6ef6]/25" />
              <div className="w-2.5 h-2.5 rounded-[2px] bg-[#7c6ef6]/45" />
              <div className="w-2.5 h-2.5 rounded-[2px] bg-[#7c6ef6]/70" />
              <div className="w-2.5 h-2.5 rounded-[2px] bg-[#7c6ef6]" />
              <span>More</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {(summary?.by_model.length ?? 0) > 0 && (
              <div className="rounded-xl bg-[#111620] border border-white/[0.08] p-5">
                <h3 className="text-sm font-medium text-slate-100 mb-4 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#9b8ffc]" />
                  Cost by model
                </h3>
                <div className="space-y-3">
                  {summary!.by_model.map((m) => (
                    <div key={m.model_name}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-mono text-slate-300 truncate">{m.model_name}</span>
                        <span className="text-slate-400 tabular-nums shrink-0 ml-2">
                          {formatCost(m.cost_usd)} · {formatTokens(m.input_tokens + m.output_tokens)} tok
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#7c6ef6]"
                          style={{ width: `${Math.max(2, (m.cost_usd / maxModelCost) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl bg-[#111620] border border-white/[0.08] p-5">
              <h3 className="text-sm font-medium text-slate-100 mb-4 flex items-center gap-1.5">
                <Clock3 className="w-3.5 h-3.5 text-[#9b8ffc]" />
                Activity by hour of day
              </h3>
              <div className="flex items-end gap-[3px] h-20">
                {HOUR_LABELS.map((h) => {
                  const count = hourCounts.get(h) ?? 0;
                  return (
                    <div
                      key={h}
                      title={`${h}:00 — ${count} session${count === 1 ? '' : 's'}`}
                      className="flex-1 min-w-[4px] rounded-t bg-[#7c6ef6]/70 hover:bg-[#7c6ef6] transition-colors"
                      style={{ height: `${Math.max(3, (count / maxHourCount) * 100)}%` }}
                    />
                  );
                })}
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-slate-500">
                <span>00:00</span>
                <span>12:00</span>
                <span>23:00</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#111620] border border-white/[0.08] overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-xs font-medium text-slate-400">
                  <th className="py-3 pl-5 pr-3">Project</th>
                  <th className="py-3 px-3 text-right">Sessions</th>
                  <th className="py-3 px-3 text-right">Cost</th>
                  <th className="py-3 pl-3 pr-5 text-right">Lines changed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {(summary?.by_project ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-10 text-center text-xs text-slate-400">
                      No cost data parsed yet. Run a usage backfill from Hooks & setup.
                    </td>
                  </tr>
                ) : (
                  summary!.by_project.map((p) => (
                    <tr key={p.project_id ?? 'unassigned'}>
                      <td className="py-3 pl-5 pr-3 text-sm text-slate-200 flex items-center gap-1.5">
                        <FileCode2 className="w-3.5 h-3.5 text-slate-500" />
                        {p.project_name ?? 'Unassigned'}
                      </td>
                      <td className="py-3 px-3 text-right text-xs font-mono text-slate-400 tabular-nums">
                        {p.session_count}
                      </td>
                      <td className="py-3 px-3 text-right text-xs font-mono text-slate-200 tabular-nums">
                        {formatCost(p.cost_usd)}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right text-xs font-mono tabular-nums">
                        <span className="text-emerald-400 inline-flex items-center gap-0.5">
                          <Plus className="w-2.5 h-2.5" />
                          {p.lines_added}
                        </span>
                        <span className="mx-1.5 text-slate-600">/</span>
                        <span className="text-rose-400 inline-flex items-center gap-0.5">
                          <Minus className="w-2.5 h-2.5" />
                          {p.lines_removed}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
