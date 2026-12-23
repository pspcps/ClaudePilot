/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckSquare,
  FileCode2,
  FolderKanban,
  Layers,
  LayoutDashboard,
  Menu,
  Plus,
  Search,
  ShieldAlert,
  Webhook,
  X,
} from 'lucide-react';
import { api } from './api.ts';
import type {
  NavView,
  ProjectStatus,
  ProjectSummary,
  SessionCounts,
  SessionListItem,
  ToastItem,
} from './types.ts';
import { copyText } from './utils.ts';
import { OverviewView } from './components/OverviewView.tsx';
import { ProjectsView } from './components/ProjectsView.tsx';
import { FilesView } from './components/FilesView.tsx';
import { ContextBuilderView } from './components/ContextBuilderView.tsx';
import { FollowupsView } from './components/FollowupsView.tsx';
import { UsageView } from './components/UsageView.tsx';
import { HealthView } from './components/HealthView.tsx';
import { HooksSetupView } from './components/HooksSetupView.tsx';
import { SessionDrawer } from './components/SessionDrawer.tsx';
import { SearchModal } from './components/SearchModal.tsx';
import { NewSessionModal } from './components/NewSessionModal.tsx';

const EMPTY_COUNTS: SessionCounts = {
  total: 0,
  started: 0,
  working: 0,
  waiting_for_input: 0,
  idle_stopped: 0,
  completed: 0,
  error: 0,
  open_tasks: 0,
};

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'files', label: 'Files', icon: FileCode2 },
  { id: 'context', label: 'Context builder', icon: Layers },
  { id: 'followups', label: 'Follow-ups', icon: CheckSquare },
  { id: 'usage', label: 'Usage', icon: Activity },
  { id: 'health', label: 'Data health', icon: ShieldAlert },
  { id: 'hooks', label: 'Hooks & setup', icon: Webhook },
];

const VIEW_TITLES: Record<NavView, string> = {
  overview: 'Overview',
  projects: 'Projects',
  files: 'Files registry',
  context: 'Context builder',
  followups: 'Follow-ups',
  usage: 'Usage & cost',
  health: 'Data health',
  hooks: 'Hooks & setup',
};

export default function App() {
  const [view, setView] = useState<NavView>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [allSessions, setAllSessions] = useState<SessionListItem[]>([]);
  const [counts, setCounts] = useState<SessionCounts>(EMPTY_COUNTS);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [healthFindingsCount, setHealthFindingsCount] = useState(0);

  // Overview filters
  const [statusFilter, setStatusFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [surfaceFilter, setSurfaceFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Context builder deep link
  const [contextProjectId, setContextProjectId] = useState<string | undefined>(undefined);

  // Overlays
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newSessionOpen, setNewSessionOpen] = useState(false);

  // Live SSE & notifications
  const [sseConnected, setSseConnected] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted'
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback(
    (
      title: string,
      description?: string,
      tone: ToastItem['tone'] = 'info',
      sessionId?: string
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, title, description, tone, sessionId }, ...prev].slice(0, 4));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  // Load projects & full sessions list
  useEffect(() => {
    let active = true;
    Promise.all([api.listProjects(), api.listSessions({})])
      .then(([projRes, sessRes]) => {
        if (!active) return;
        setProjects(projRes.projects);
        setAllSessions(sessRes.sessions);
        setCounts(sessRes.counts);
      })
      .catch((err) => {
        if (active) {
          pushToast('Backend unavailable', err instanceof Error ? err.message : undefined, 'error');
        }
      });
    return () => {
      active = false;
    };
  }, [refreshKey, pushToast]);

  // Light-weight health check just for the nav badge count — the Data health
  // view itself fetches full findings independently.
  useEffect(() => {
    let active = true;
    api
      .getHealthDiagnostics()
      .then((res) => {
        if (active) setHealthFindingsCount(res.findings.length);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshKey]);

  // Load filtered sessions for Overview
  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listSessions({
        status: statusFilter,
        projectId: projectFilter,
        surface: surfaceFilter,
        q: searchQuery,
      })
      .then((res) => {
        if (!active) return;
        setSessions(res.sessions);
        setCounts(res.counts);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [statusFilter, projectFilter, surfaceFilter, searchQuery, refreshKey]);

  // Real-time SSE stream for hook events & mutations
  useEffect(() => {
    const source = new EventSource('/api/events/stream');
    source.addEventListener('connected', () => setSseConnected(true));
    source.addEventListener('session_updated', () => {
      triggerRefresh();
    });
    source.addEventListener('project_updated', () => {
      triggerRefresh();
    });
    source.addEventListener('hook_event', (ev) => {
      try {
        const data = JSON.parse(ev.data) as {
          session_id: string;
          event_type: string;
          status: string;
          notify: boolean;
          message: string;
        };
        if (data.notify) {
          const tone = data.status === 'error' ? 'error' : 'warning';
          pushToast(`Attention: ${data.session_id}`, data.message, tone, data.session_id);
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            new Notification(`ClaudePilot · ${data.session_id}`, { body: data.message });
          }
        }
      } catch {
        // Ignore malformed event payload
      }
      triggerRefresh();
    });
    source.onerror = () => setSseConnected(false);
    return () => {
      source.close();
      setSseConnected(false);
    };
  }, [triggerRefresh, pushToast]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleResumeSession = async (session: SessionListItem) => {
    try {
      const res = await api.resumeSession(session.id);
      const ok = await copyText(res.command);
      pushToast(
        ok ? `Resume command copied (${session.id})` : 'Copy failed',
        res.command,
        ok ? 'success' : 'error'
      );
      triggerRefresh();
    } catch (err) {
      pushToast('Resume failed', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleQuickComplete = async (session: SessionListItem) => {
    try {
      await api.updateSession(session.id, { status: 'completed' });
      pushToast('Session completed', `${session.id} · ${session.title}`, 'success');
      triggerRefresh();
    } catch (err) {
      pushToast('Update failed', err instanceof Error ? err.message : undefined, 'error');
    }
  };

  const handleCreateProject = async (body: {
    name: string;
    root_path: string;
    status: ProjectStatus;
    architecture: string;
  }) => {
    const res = await api.createProject(body);
    pushToast('Project created', res.project.name, 'success');
    triggerRefresh();
  };

  const handleUpdateProject = async (
    id: string,
    body: Partial<{ architecture: string; status: ProjectStatus; root_path: string }>
  ) => {
    await api.updateProject(id, body);
    pushToast('Project memory saved', undefined, 'success');
    triggerRefresh();
  };

  const handleToggleNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      pushToast('Browser alerts unsupported', 'In-app toast alerts remain active.', 'info');
      return;
    }
    if (Notification.permission === 'granted') {
      setNotificationsEnabled((v) => !v);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setNotificationsEnabled(true);
      pushToast('Desktop notifications enabled', 'Alerts fire for waiting_for_input and error states.', 'success');
    } else {
      pushToast('Notification permission denied', 'In-app toast alerts remain active.', 'warning');
    }
  };

  const openContextBuilder = (projectId?: string) => {
    setContextProjectId(projectId);
    setView('context');
    setMobileNavOpen(false);
  };

  const navBadgeCount = (id: NavView): number | null => {
    if (id === 'overview' && counts.waiting_for_input + counts.error > 0) {
      return counts.waiting_for_input + counts.error;
    }
    if (id === 'followups' && counts.open_tasks > 0) {
      return counts.open_tasks;
    }
    if (id === 'health' && healthFindingsCount > 0) {
      return healthFindingsCount;
    }
    return null;
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0e121a] border-r border-white/[0.08]">
      <div className="h-14 px-5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
        <button
          type="button"
          onClick={() => {
            setView('overview');
            setMobileNavOpen(false);
          }}
          className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap"
        >
          ClaudePilot
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white"
          aria-label="Close menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          const badge = navBadgeCount(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setView(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1a2232] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 truncate">
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>{item.label}</span>
              </span>
              {badge !== null && (
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-white/[0.06] space-y-2 shrink-0">
        <div className="text-xs text-slate-500">
          Local SQLite store · Read-only transcripts
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
          <span>{counts.total} sessions</span>
          <span>{projects.length} projects</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-64 max-w-[80vw] h-full z-50">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb | Search ⌘K | Primary Action */}
        <header className="h-14 sticky top-0 z-30 bg-[#0b0e14]/90 backdrop-blur border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">Command center</span>
              <span className="text-slate-600 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-100 truncate whitespace-nowrap">
                {VIEW_TITLES[view]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-lg border border-white/[0.1] bg-[#111620] text-slate-400 hover:text-slate-200 hover:border-white/[0.2] transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search index</span>
              <kbd className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-400">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setNewSessionOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#7c6ef6] text-white hover:bg-[#6d5ce7] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New session</span>
              <span className="sm:hidden">New</span>
            </button>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {view === 'overview' && (
            <OverviewView
              sessions={sessions}
              counts={counts}
              projects={projects}
              loading={loading}
              statusFilter={statusFilter}
              projectFilter={projectFilter}
              surfaceFilter={surfaceFilter}
              searchQuery={searchQuery}
              onStatusFilterChange={setStatusFilter}
              onProjectFilterChange={setProjectFilter}
              onSurfaceFilterChange={setSurfaceFilter}
              onSearchQueryChange={setSearchQuery}
              onSelectSession={setSelectedSessionId}
              onResumeSession={handleResumeSession}
              onQuickComplete={handleQuickComplete}
              onNavigateFollowups={() => setView('followups')}
              onOpenNewSession={() => setNewSessionOpen(true)}
              onResetFilters={() => {
                setStatusFilter('all');
                setProjectFilter('all');
                setSurfaceFilter('all');
                setSearchQuery('');
              }}
            />
          )}

          {view === 'projects' && (
            <ProjectsView
              projects={projects}
              onCreateProject={handleCreateProject}
              onUpdateProject={handleUpdateProject}
              onViewProjectSessions={(pid) => {
                setProjectFilter(pid);
                setStatusFilter('all');
                setView('overview');
              }}
              onBuildContext={(pid) => openContextBuilder(pid)}
            />
          )}

          {view === 'files' && (
            <FilesView
              projects={projects}
              refreshKey={refreshKey}
              onSelectSession={setSelectedSessionId}
              onNotify={pushToast}
            />
          )}

          {view === 'context' && (
            <ContextBuilderView
              projects={projects}
              sessions={allSessions}
              initialProjectId={contextProjectId}
              onSelectSession={setSelectedSessionId}
              onNotify={pushToast}
            />
          )}

          {view === 'followups' && (
            <FollowupsView
              projects={projects}
              sessions={allSessions}
              refreshKey={refreshKey}
              onSelectSession={setSelectedSessionId}
              onDataChanged={triggerRefresh}
              onNotify={pushToast}
            />
          )}

          {view === 'usage' && <UsageView refreshKey={refreshKey} onNotify={pushToast} />}

          {view === 'health' && (
            <HealthView refreshKey={refreshKey} onDataChanged={triggerRefresh} onNotify={pushToast} />
          )}

          {view === 'hooks' && (
            <HooksSetupView
              projects={projects}
              sessions={allSessions}
              sseConnected={sseConnected}
              notificationsEnabled={notificationsEnabled}
              onToggleNotifications={handleToggleNotifications}
              onDataChanged={triggerRefresh}
              onSelectSession={setSelectedSessionId}
              onNotify={pushToast}
            />
          )}
        </main>
      </div>

      {/* Overlays */}
      <SessionDrawer
        sessionId={selectedSessionId}
        refreshKey={refreshKey}
        onClose={() => setSelectedSessionId(null)}
        onDataChanged={triggerRefresh}
        onBuildContextForProject={(pid) => openContextBuilder(pid)}
        onNotify={pushToast}
      />

      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectSession={setSelectedSessionId}
      />

      <NewSessionModal
        open={newSessionOpen}
        projects={projects}
        onClose={() => setNewSessionOpen(false)}
        onCreated={(id) => {
          triggerRefresh();
          setSelectedSessionId(id);
        }}
        onSelectExisting={setSelectedSessionId}
        onNotify={pushToast}
      />

      {/* Toast Notifications */}
      <div
        className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 w-full max-w-sm pointer-events-none px-4 sm:px-0"
        aria-live="polite"
      >
        {toasts.map((toast) => {
          const borderTone =
            toast.tone === 'error'
              ? 'border-rose-400/35'
              : toast.tone === 'warning'
                ? 'border-amber-400/35'
                : toast.tone === 'success'
                  ? 'border-emerald-400/30'
                  : 'border-white/[0.14]';
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto p-3.5 rounded-xl bg-[#141a26] border ${borderTone} shadow-xl flex items-start justify-between gap-3`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">{toast.title}</div>
                {toast.description && (
                  <div className="mt-0.5 text-xs text-slate-400 font-mono break-all line-clamp-2">
                    {toast.description}
                  </div>
                )}
                {toast.sessionId && (
                  <button
                    type="button"
                    onClick={() => setSelectedSessionId(toast.sessionId!)}
                    className="mt-1.5 text-[11px] font-medium text-[#9c91f9] hover:text-white"
                  >
                    Open session
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="text-slate-500 hover:text-slate-200 shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
