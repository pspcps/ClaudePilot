import { useEffect, useState } from 'react';
import { Copy, ExternalLink, FileCode2, Search, RotateCcw } from 'lucide-react';
import { api } from '../api.ts';
import type { ProjectSummary, SessionFile } from '../types.ts';
import {
  buildVsCodeHref,
  CHANGE_TYPE_LABELS,
  copyText,
  FILE_TYPE_LABELS,
  formatRelativeTime,
} from '../utils.ts';

interface FilesViewProps {
  projects: ProjectSummary[];
  refreshKey: number;
  onSelectSession: (sessionId: string) => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function FilesView({ projects, refreshKey, onSelectSession, onNotify }: FilesViewProps) {
  const [files, setFiles] = useState<SessionFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [projectFilter, setProjectFilter] = useState('all');
  const [fileTypeFilter, setFileTypeFilter] = useState('all');
  const [changeFilter, setChangeFilter] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listFiles({
        projectId: projectFilter,
        fileType: fileTypeFilter,
        changeType: changeFilter,
        q: search,
      })
      .then((res) => {
        if (active) setFiles(res.files);
      })
      .catch((err) => {
        if (active) onNotify('Failed to load files', err instanceof Error ? err.message : undefined, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectFilter, fileTypeFilter, changeFilter, search, refreshKey, onNotify]);

  const handleCopyPath = async (fp: string) => {
    const ok = await copyText(fp);
    onNotify(ok ? 'File path copied' : 'Copy failed', fp, ok ? 'success' : 'error');
  };

  const hasFilters =
    projectFilter !== 'all' ||
    fileTypeFilter !== 'all' ||
    changeFilter !== 'all' ||
    search.trim() !== '';

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Generated files registry</h2>
          <p className="mt-1 text-xs text-slate-400">
            Central index of source files, specs, migrations, and configs created or modified across Claude sessions.
          </p>
        </div>
        <div className="text-xs font-mono text-slate-400 tabular-nums">
          {files.length} file{files.length === 1 ? '' : 's'} tracked
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search path or session…"
            aria-label="Search files"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-[#7c6ef6]"
          />
        </div>

        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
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
          value={fileTypeFilter}
          onChange={(e) => setFileTypeFilter(e.target.value)}
          aria-label="Filter by file type"
          className="px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
        >
          <option value="all">All file types</option>
          <option value="source">Source</option>
          <option value="docs">Docs</option>
          <option value="database">Database</option>
          <option value="config">Config</option>
        </select>

        <select
          value={changeFilter}
          onChange={(e) => setChangeFilter(e.target.value)}
          aria-label="Filter by change type"
          className="px-3 py-1.5 text-xs bg-[#111620] border border-white/[0.08] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
        >
          <option value="all">All changes</option>
          <option value="created">Created</option>
          <option value="modified">Modified</option>
          <option value="analyzed">Analyzed</option>
        </select>

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setProjectFilter('all');
              setFileTypeFilter('all');
              setChangeFilter('all');
              setSearch('');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Table */}
      <div className="rounded-xl bg-[#111620] border border-white/[0.08] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-slate-400">
                <th className="py-3 pl-5 pr-3 whitespace-nowrap">File</th>
                <th className="py-3 px-3 whitespace-nowrap">Type / Change</th>
                <th className="py-3 px-3 whitespace-nowrap">Session</th>
                <th className="py-3 px-3 whitespace-nowrap text-right">Recorded</th>
                <th className="py-3 pl-3 pr-5 whitespace-nowrap text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading && files.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i} className="h-[52px]">
                    <td colSpan={5} className="px-5 py-3">
                      <div className="h-4 w-1/2 rounded bg-white/[0.05] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : files.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center">
                    <div className="text-sm font-medium text-slate-200">No files match these filters</div>
                    <p className="mt-1 text-xs text-slate-400">
                      Adjust filters or import a JSONL transcript containing file Write/Edit tool calls.
                    </p>
                  </td>
                </tr>
              ) : (
                files.map((file) => (
                  <tr key={file.id} className="hover:bg-[#161c28] transition-colors">
                    <td className="py-3 pl-5 pr-3 min-w-[240px]">
                      <div className="flex items-center gap-2">
                        <FileCode2 className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="text-sm font-medium text-slate-100">{file.file_name}</span>
                      </div>
                      <div className="mt-0.5 pl-6 font-mono text-xs text-slate-400 truncate max-w-md">
                        {file.file_path}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-xs text-slate-300">
                      <span>{FILE_TYPE_LABELS[file.file_type]}</span>
                      <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                      <span
                        className={
                          file.change_type === 'created'
                            ? 'text-emerald-300'
                            : file.change_type === 'modified'
                              ? 'text-sky-300'
                              : 'text-slate-400'
                        }
                      >
                        {CHANGE_TYPE_LABELS[file.change_type]}
                      </span>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectSession(file.session_id)}
                        className="text-left group"
                      >
                        <div className="font-mono text-xs text-slate-300 group-hover:text-[#9c91f9] transition-colors">
                          {file.session_id}
                        </div>
                        <div className="text-xs text-slate-500 max-w-[200px] truncate">
                          {file.project_name || 'Unassigned'}
                        </div>
                      </button>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-right font-mono text-xs text-slate-400 tabular-nums">
                      {formatRelativeTime(file.recorded_at)}
                    </td>

                    <td className="py-3 pl-3 pr-5 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyPath(file.file_path)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-white/[0.08] bg-[#181f2e] text-slate-200 hover:border-white/[0.2] transition-colors whitespace-nowrap"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy path</span>
                        </button>
                        <a
                          href={buildVsCodeHref(file.file_path)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-white/[0.08] bg-[#181f2e] text-slate-200 hover:border-[#7c6ef6]/50 hover:text-white transition-colors whitespace-nowrap"
                          title="Open in VS Code"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>VS Code</span>
                        </a>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
