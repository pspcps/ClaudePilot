import { useCallback, useEffect, useState } from 'react';
import { Bell, Copy, DollarSign, Play, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { api } from '../api.ts';
import type {
  HookEventType,
  LocalSyncStatus,
  ProjectSummary,
  SessionListItem,
  SessionSurface,
} from '../types.ts';
import { copyText, formatRelativeTime } from '../utils.ts';

interface HooksSetupViewProps {
  projects: ProjectSummary[];
  sessions: SessionListItem[];
  sseConnected: boolean;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  onDataChanged: () => void;
  onSelectSession: (sessionId: string) => void;
  onNotify: (title: string, description?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const SETTINGS_JSON_SNIPPET = `{
  "hooks": {
    "SessionStart":     [{ "hooks": [{ "type": "command", "command": "node ~/.claudepilot/hook-forward.mjs SessionStart" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node ~/.claudepilot/hook-forward.mjs UserPromptSubmit" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "command": "node ~/.claudepilot/hook-forward.mjs PostToolUse" }] }],
    "Notification":     [{ "hooks": [{ "type": "command", "command": "node ~/.claudepilot/hook-forward.mjs Notification" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "node ~/.claudepilot/hook-forward.mjs Stop" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "node ~/.claudepilot/hook-forward.mjs SessionEnd" }] }]
  }
}`;

const HOOK_FORWARDER_SNIPPET = `#!/usr/bin/env node
// Fail-open hook forwarder: never blocks Claude Code if ClaudePilot is offline.
const eventArg = process.argv[2] || '';
const targetUrl = (process.env.CLAUDEPILOT_URL || 'http://127.0.0.1:12345').replace(/\\/+$/, '');
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => (raw += chunk));
process.stdin.on('end', async () => {
  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    await fetch(\`\${targetUrl}/api/hooks/event\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: eventArg || payload.hook_event_name || 'Unknown',
        sessionId: payload.session_id || payload.sessionId || undefined,
        timestamp: new Date().toISOString(),
        payload,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
  } catch {
    // Intentionally swallow errors so Claude never hangs
  }
  process.exit(0);
});`;

const SAMPLE_JSONL = `{"sessionId":"e12a94b0-61d2-4f9e-a180-33c7d8e91f20","gitBranch":"feat/rate-limiter","surface":"cli","type":"user","message":{"role":"user","content":"Implement sliding-window Redis rate limiter for public API routes"}}
{"sessionId":"e12a94b0-61d2-4f9e-a180-33c7d8e91f20","type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Decided to use atomic Redis Lua INCR + EXPIRE sliding windows to keep checks under 1ms."},{"type":"tool_use","name":"Write","input":{"file_path":"services/api/middleware/rate-limit.ts"}}]}}
{"sessionId":"e12a94b0-61d2-4f9e-a180-33c7d8e91f20","type":"assistant","message":{"role":"assistant","content":"Completed middleware implementation. TODO: add burst allowance integration test for webhooks."}}`;

export function HooksSetupView({
  projects,
  sessions,
  sseConnected,
  notificationsEnabled,
  onToggleNotifications,
  onDataChanged,
  onSelectSession,
  onNotify,
}: HooksSetupViewProps) {
  const [targetSessionId, setTargetSessionId] = useState(sessions[0]?.id ?? '');
  const [eventType, setEventType] = useState<HookEventType>('Notification');
  const [toolFile, setToolFile] = useState('services/osm/lua/redis-lookup.lua');
  const [simulatingError, setSimulatingError] = useState(false);
  const [lastAck, setLastAck] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const [jsonlText, setJsonlText] = useState(SAMPLE_JSONL);
  const [importProjectId, setImportProjectId] = useState(projects[0]?.id ?? '');
  const [importSurface, setImportSurface] = useState<SessionSurface>('cli');
  const [importing, setImporting] = useState(false);
  const [schemaSql, setSchemaSql] = useState('');

  const [syncStatus, setSyncStatus] = useState<LocalSyncStatus | null>(null);
  const [scanning, setScanning] = useState(false);

  const loadSyncStatus = useCallback(() => {
    api
      .getSyncStatus()
      .then((res) => setSyncStatus(res))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!targetSessionId && sessions.length > 0) setTargetSessionId(sessions[0].id);
  }, [sessions, targetSessionId]);

  useEffect(() => {
    if (!importProjectId && projects.length > 0) setImportProjectId(projects[0].id);
  }, [projects, importProjectId]);

  useEffect(() => {
    api
      .getSchema()
      .then((res) => setSchemaSql(res.sql))
      .catch(() => {});
    loadSyncStatus();
  }, [loadSyncStatus]);

  const handleScanNow = async () => {
    setScanning(true);
    try {
      const res = await api.triggerSyncScan();
      setSyncStatus(res.status);
      onDataChanged();
      onNotify(
        res.updated_sessions.length > 0
          ? `Synced ${res.updated_sessions.length} session(s)`
          : 'Sync complete',
        res.status.dir_exists
          ? `${res.scanned_files} .jsonl file(s) scanned`
          : `No folder found at ${res.status.projects_dir}`,
        res.updated_sessions.length > 0 ? 'success' : 'info'
      );
    } catch (err) {
      onNotify('Sync failed', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleFireHook = async () => {
    setSending(true);
    try {
      const payload: Record<string, unknown> = { surface: 'cli' };
      if (eventType === 'PostToolUse') {
        payload.tool = simulatingError ? 'Bash' : 'Write';
        if (simulatingError) {
          payload.exit_code = 1;
          payload.error = 'Test suite failed: 2 assertions in lookup.test.ts';
        } else {
          payload.file = toolFile.trim();
        }
      }
      if (eventType === 'Notification') {
        payload.kind = 'input_required';
        payload.prompt = 'Approve production migration plan?';
      }
      const res = await api.sendHookEvent({
        eventType,
        sessionId: targetSessionId || undefined,
        payload,
      });
      setLastAck(`200 OK · ${res.ack_ms}ms · ${res.session_id} → ${res.status}`);
      onNotify(
        `Hook: ${eventType}`,
        res.message,
        res.status === 'error' ? 'error' : res.status === 'waiting_for_input' ? 'warning' : 'success'
      );
      onDataChanged();
    } catch (err) {
      onNotify('Hook failed', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleImportJsonl = async () => {
    if (!jsonlText.trim() || importing) return;
    setImporting(true);
    try {
      const parsed = await api.importJsonl({
        content: jsonlText,
        project_id: importProjectId || null,
        surface: importSurface,
      });
      onNotify(
        `Imported ${parsed.session_id}`,
        `${parsed.lines_parsed} lines · ${parsed.files_count} files · ${parsed.decisions_count} decisions`,
        'success'
      );
      onDataChanged();
      onSelectSession(parsed.session_id);
    } catch (err) {
      onNotify('Import failed', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonlText(reader.result);
        onNotify('Transcript loaded', file.name, 'info');
      }
    };
    reader.readAsText(file);
  };

  const handleCopySnippet = async (label: string, text: string) => {
    const ok = await copyText(text);
    onNotify(ok ? `${label} copied` : 'Copy failed', undefined, ok ? 'success' : 'error');
  };

  const handleResetDemo = async () => {
    await api.resetDemo();
    loadSyncStatus();
    onDataChanged();
    onNotify('Demo workspace restored', 'SQLite database re-seeded with initial PRD sessions.', 'info');
  };

  const handleBackfillUsage = async () => {
    const res = await api.backfillUsage();
    onDataChanged();
    onNotify(
      'Usage backfill complete',
      `${res.updated} session(s) updated, ${res.skipped_no_usage_data} had no cost checkpoint yet, ${res.skipped_missing_file} had a missing transcript.`,
      'success'
    );
  };

  const handleClearDemo = async () => {
    await api.clearDemo();
    loadSyncStatus();
    onDataChanged();
    onNotify(
      'Sample data cleared',
      'Local watcher will populate only your real ~/.claude/projects/ sessions.',
      'info'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Hooks, local sync & schema</h2>
          <p className="mt-1 text-xs text-slate-400">
            Connect ClaudePilot directly to your local Claude Code transcripts and live lifecycle hooks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 mr-2">
            Live stream:{' '}
            <span className={sseConnected ? 'text-emerald-300' : 'text-slate-500'}>
              {sseConnected ? 'Connected' : 'Reconnecting'}
            </span>
          </span>
          <button
            type="button"
            onClick={onToggleNotifications}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              notificationsEnabled
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                : 'border-white/[0.1] bg-[#161c28] text-slate-300 hover:text-white'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{notificationsEnabled ? 'Alerts enabled' : 'Enable alerts'}</span>
          </button>
          <button
            type="button"
            onClick={handleBackfillUsage}
            title="Re-parse transcripts to fill in cost/token/line data for sessions synced before usage tracking existed"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-300 hover:text-white transition-colors whitespace-nowrap"
          >
            <DollarSign className="w-3.5 h-3.5" />
            <span>Backfill usage</span>
          </button>
          <button
            type="button"
            onClick={handleClearDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-300 hover:text-rose-200 hover:border-rose-400/30 transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear sample data</span>
          </button>
          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-300 hover:text-white transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset sample data</span>
          </button>
        </div>
      </div>

      {/* Connect Local Claude (Realtime Sync) Card */}
      <div className="p-5 rounded-xl bg-[#111620] border border-white/[0.08] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100">Connect your local Claude Code</h3>
            <p className="text-xs text-slate-400">
              When run locally, ClaudePilot automatically watches{' '}
              <code className="text-slate-300">{syncStatus?.projects_dir || '~/.claude/projects'}</code>{' '}
              read-only by byte offset and streams updates live via SSE.
            </p>
          </div>
          <button
            type="button"
            onClick={handleScanNow}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>{scanning ? 'Syncing…' : 'Sync now'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 border-y border-white/[0.06] text-xs">
          <div>
            <span className="text-slate-500">Folder: </span>
            <span className={syncStatus?.dir_exists ? 'text-emerald-300' : 'text-amber-300'}>
              {syncStatus ? (syncStatus.dir_exists ? 'Detected' : 'Not found in this environment') : 'Checking…'}
            </span>
          </div>
          <div>
            <span className="text-slate-500">Watcher: </span>
            <span className={syncStatus?.watching ? 'text-emerald-300' : 'text-slate-300'}>
              {syncStatus?.watching ? 'Active (realtime)' : 'Polling fallback'}
            </span>
          </div>
          <div className="font-mono tabular-nums">
            <span className="text-slate-500 font-sans">Tracked files: </span>
            <span className="text-slate-200">{syncStatus?.tracked_files ?? 0}</span>
          </div>
          <div className="font-mono tabular-nums">
            <span className="text-slate-500 font-sans">Synced sessions: </span>
            <span className="text-slate-200">{syncStatus?.synced_sessions ?? 0}</span>
          </div>
          {syncStatus?.last_scan_at && (
            <div className="text-slate-400 font-mono tabular-nums">
              Last scan {formatRelativeTime(syncStatus.last_scan_at)}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="space-y-2">
            <div className="font-medium text-slate-200">1. One-command start</div>
            <p className="text-slate-400 leading-relaxed">
              Installs dependencies, configures hooks for port <code className="text-slate-300">12345</code>, starts the server, and opens your browser.
            </p>
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0b0e14] border border-white/[0.06] font-mono text-[11px] text-slate-200">
              <span className="truncate">chmod +x start.sh && ./start.sh</span>
              <button
                type="button"
                onClick={() => handleCopySnippet('Start script', 'chmod +x start.sh && ./start.sh')}
                className="text-slate-400 hover:text-white shrink-0"
                aria-label="Copy start script command"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-medium text-slate-200">2. Optional custom port</div>
            <p className="text-slate-400 leading-relaxed">
              Pass any valid port (<code className="text-slate-300">1–65535</code>) to <code className="text-slate-300">./start.sh</code> and hooks automatically update to match.
            </p>
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0b0e14] border border-white/[0.06] font-mono text-[11px] text-slate-200">
              <span className="truncate">./start.sh 12345</span>
              <button
                type="button"
                onClick={() => handleCopySnippet('Custom port command', './start.sh 12345')}
                className="text-slate-400 hover:text-white shrink-0"
                aria-label="Copy custom port command"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-medium text-slate-200">3. Use Claude normally</div>
            <p className="text-slate-400 leading-relaxed">
              Start any CLI, Desktop, or VS Code session. Use <span className="text-slate-200">Clear sample data</span> above to show only your live local sessions.
            </p>
            <div className="px-3 py-2 rounded-lg bg-[#0b0e14] border border-white/[0.06] font-mono text-[11px] text-slate-400 truncate">
              http://127.0.0.1:{syncStatus?.server_port ?? 12345}/api/hooks/event
            </div>
          </div>
        </div>
      </div>

      {/* Top Grid: Live Hook Simulator + JSONL Importer */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        {/* Hook Simulator */}
        <div className="p-5 rounded-xl bg-[#111620] border border-white/[0.08] flex flex-col gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Test lifecycle hook endpoint</h3>
            <p className="mt-1 text-xs text-slate-400">
              Send a real payload to <code className="text-slate-300">POST /api/hooks/event</code> and watch the dashboard update over SSE.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Target session</span>
              <select
                value={targetSessionId}
                onChange={(e) => setTargetSessionId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.title.slice(0, 24)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Event type</span>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value as HookEventType)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
              >
                <option value="SessionStart">SessionStart → started</option>
                <option value="UserPromptSubmit">UserPromptSubmit → working</option>
                <option value="PostToolUse">PostToolUse → working / error</option>
                <option value="Notification">Notification → waiting_for_input</option>
                <option value="Stop">Stop → idle_stopped</option>
                <option value="SessionEnd">SessionEnd → completed</option>
              </select>
            </label>
          </div>

          {eventType === 'PostToolUse' && (
            <div className="space-y-2.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulatingError}
                  onChange={(e) => setSimulatingError(e.target.checked)}
                  className="accent-rose-500"
                />
                <span>Simulate non-zero exit code (triggers error alert)</span>
              </label>
              {!simulatingError && (
                <input
                  type="text"
                  value={toolFile}
                  onChange={(e) => setToolFile(e.target.value)}
                  placeholder="Modified file path…"
                  className="w-full px-3 py-2 text-xs font-mono bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
                />
              )}
            </div>
          )}

          <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-xs text-slate-400">
              {lastAck || 'Ready to dispatch payload'}
            </span>
            <button
              type="button"
              onClick={handleFireHook}
              disabled={sending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{sending ? 'Sending…' : 'Send hook event'}</span>
            </button>
          </div>
        </div>

        {/* JSONL Importer */}
        <div className="p-5 rounded-xl bg-[#111620] border border-white/[0.08] flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Read-only JSONL transcript importer</h3>
              <p className="mt-1 text-xs text-slate-400">
                Paste or upload a <code className="text-slate-300">~/.claude/projects/*.jsonl</code> transcript to index files, decisions, and tasks.
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-white/[0.2] cursor-pointer whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>Load .jsonl</span>
              <input type="file" accept=".jsonl,.txt,.log" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <select
              value={importProjectId}
              onChange={(e) => setImportProjectId(e.target.value)}
              aria-label="Target project for import"
              className="px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
            >
              <option value="">Unassigned project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={importSurface}
              onChange={(e) => setImportSurface(e.target.value as SessionSurface)}
              aria-label="Source surface"
              className="px-3 py-2 text-xs bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-100 focus:outline-none focus:border-[#7c6ef6]"
            >
              <option value="cli">Claude Code CLI</option>
              <option value="desktop">Claude Desktop</option>
              <option value="vscode">VS Code Extension</option>
            </select>
          </div>

          <textarea
            rows={5}
            value={jsonlText}
            onChange={(e) => setJsonlText(e.target.value)}
            aria-label="JSONL transcript content"
            className="w-full px-3 py-2 text-[11px] font-mono leading-relaxed bg-[#0b0e14] border border-white/[0.1] rounded-lg text-slate-200 focus:outline-none focus:border-[#7c6ef6]"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleImportJsonl}
              disabled={importing || !jsonlText.trim()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#1c2436] border border-white/[0.12] text-slate-100 hover:border-[#7c6ef6]/60 disabled:opacity-50 transition-colors"
            >
              {importing ? 'Indexing…' : 'Parse & index transcript'}
            </button>
          </div>
        </div>
      </div>

      {/* Copyable Snippets from PRD Pages 4, 5, 7 */}
      <div className="space-y-4">
        <SnippetCard
          title="~/.claude/settings.json"
          subtitle="Register Claude Code lifecycle hooks"
          code={SETTINGS_JSON_SNIPPET}
          onCopy={() => handleCopySnippet('settings.json', SETTINGS_JSON_SNIPPET)}
        />
        <SnippetCard
          title="~/.claudepilot/hook-forward.mjs"
          subtitle="Fail-open forwarder (exits 0 within 1.5s so Claude never stalls)"
          code={HOOK_FORWARDER_SNIPPET}
          onCopy={() => handleCopySnippet('hook-forward.mjs', HOOK_FORWARDER_SNIPPET)}
        />
        {schemaSql && (
          <SnippetCard
            title="schema.sql · SQLite 3.45+ (WAL + FTS5)"
            subtitle="Active database schema powering this local workspace"
            code={schemaSql}
            onCopy={() => handleCopySnippet('schema.sql', schemaSql)}
          />
        )}
      </div>
    </div>
  );
}

function SnippetCard({
  title,
  subtitle,
  code,
  onCopy,
}: {
  title: string;
  subtitle: string;
  code: string;
  onCopy: () => void;
}) {
  return (
    <div className="rounded-xl bg-[#111620] border border-white/[0.08] overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-white/[0.08]">
        <div className="min-w-0">
          <div className="font-mono text-xs font-medium text-slate-200 truncate">{title}</div>
          <div className="text-[11px] text-slate-500">{subtitle}</div>
        </div>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/[0.1] bg-[#161c28] text-slate-200 hover:border-white/[0.2] transition-colors whitespace-nowrap shrink-0"
        >
          <Copy className="w-3 h-3" />
          <span>Copy</span>
        </button>
      </div>
      <pre className="p-4 font-mono text-[11px] leading-relaxed text-slate-300 bg-[#0b0e14] overflow-x-auto max-h-64 m-0">
        {code}
      </pre>
    </div>
  );
}
