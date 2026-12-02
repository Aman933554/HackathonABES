"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Activity,
  BarChart3,
  Bell,
  Bot,
  Brain,
  CheckCheck,
  FileText,
  GitBranch,
  GitCompare,
  Home,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Network,
  Plug,
  Search,
  Sparkles,
  Target,
  Video,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  apiRequest,
  getActiveWorkspaceId,
  Meeting,
  NotificationItem,
  setActiveWorkspaceId,
  WorkspaceSummary,
} from "@/lib/api";
import { Badge, Button } from "@/components/ui/primitives";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { cn } from "@/lib/utils";

const NAV_GROUPS = [
  {
    title: "Menu",
    items: [
      { href: "/", label: "Home", icon: Home },
      { href: "/dashboard/meetings", label: "Meetings", icon: Video },
      { href: "/dashboard/notes", label: "Notes", icon: FileText },
      { href: "/dashboard/decisions", label: "Decisions", icon: GitBranch },
      { href: "/dashboard/commitments", label: "Tasks", icon: Target },
      { href: "/dashboard/copilot", label: "AI Copilot", icon: Bot },
      { href: "/dashboard/workspaces", label: "Team", icon: Layers },
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    ],
  },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{
    meetings: Array<{ id: string; title: string; status: string }>;
    decisions: Array<{ id: string; title: string; value: string; meeting_id: string }>;
    commitments: Array<{ id: string; task: string; owner: string }>;
    transcript_matches?: Array<{
      id: string;
      meeting_id: string;
      meeting_title: string;
      speaker_name: string;
      text: string;
      start_time_seconds: number;
    }>;
  } | null>(null);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [providerMode, setProviderMode] = useState<{ stt_is_demo: boolean; llm_is_demo: boolean } | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [currentWsId, setCurrentWsId] = useState<string>("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [startingMeeting, setStartingMeeting] = useState(false);

  const handleQuickStartMeeting = async () => {
    setStartingMeeting(true);
    setMobileOpen(false);
    try {
      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const created = await apiRequest<Meeting>("/api/meetings", {
        method: "POST",
        body: JSON.stringify({
          title: `Live Meeting (${nowLabel})`,
          description: "Instant live recording session",
          recording_source: "microphone",
          template_type: "Team Meeting",
          language: "auto",
          summary_language: "en",
          consent_acknowledged: true,
        }),
      });
      router.push(`/dashboard/meetings/${created.id}?autostart=1`);
    } catch {
      router.push("/dashboard/meetings?new=1");
    } finally {
      setStartingMeeting(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    apiRequest<NotificationItem[]>("/api/notifications")
      .then(setNotifications)
      .catch(() => {});
    apiRequest<{ stt_is_demo: boolean; llm_is_demo: boolean }>("/api/providers/status")
      .then(setProviderMode)
      .catch(() => {});
    apiRequest<WorkspaceSummary[]>("/api/workspaces")
      .then((wsList) => {
        setWorkspaces(wsList);
        const stored = getActiveWorkspaceId();
        if (stored && wsList.some((w) => w.id === stored)) {
          setCurrentWsId(stored);
        } else if (wsList[0]) {
          setCurrentWsId(wsList[0].id);
        }
      })
      .catch(() => {});
  }, [user, pathname]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !user) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<typeof searchResults>(`/api/search?q=${encodeURIComponent(q)}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, user]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: "PATCH" });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const markAllRead = async () => {
    await apiRequest("/api/notifications/read-all", { method: "POST" });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#080B14] flex items-center justify-center text-slate-400 text-sm">
        Initializing VINXA AI Workspace...
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="min-h-screen bg-[#080B14] text-slate-100 flex">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 w-64 bg-[#0B101E]/95 border-r border-white/[0.08] backdrop-blur-xl flex flex-col transition-transform lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.08]">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-600/20">
              <Brain className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-base tracking-tight text-white">
              VINXA <span className="text-blue-400 text-xs">AI</span>
            </span>
          </Link>
          <button onClick={() => setMobileOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 space-y-2">
          {workspaces.length > 0 && (
            <select
              value={currentWsId}
              onChange={(e) => {
                setCurrentWsId(e.target.value);
                setActiveWorkspaceId(e.target.value);
                window.location.reload();
              }}
              className="w-full px-2.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-200"
              aria-label="Switch Workspace"
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id} className="bg-[#0B101E]">
                  {w.name} ({w.role})
                </option>
              ))}
            </select>
          )}
          <Button
            className="w-full justify-center"
            size="sm"
            loading={startingMeeting}
            onClick={handleQuickStartMeeting}
          >
            <Mic className="w-4 h-4" /> Start Meeting
          </Button>
        </div>

        <nav className="flex-1 px-3 py-2 space-y-4 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {group.title}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/dashboard"
                    ? pathname === "/dashboard"
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-all",
                      active
                        ? "bg-gradient-to-r from-blue-600/20 to-violet-600/10 text-blue-300 border border-blue-500/30 shadow-[0_0_20px_rgba(37,99,235,0.12)]"
                        : "text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent"
                    )}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500/30 to-violet-500/30 border border-white/15 flex items-center justify-center text-xs font-bold text-white">
              {(user.full_name || user.email)[0].toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">{user.full_name || "Member"}</p>
              <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              logout();
              router.push("/login");
            }}
            className="w-full justify-start text-slate-400 hover:text-rose-300"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 border-b border-white/[0.08] bg-[#080B14]/85 backdrop-blur-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-xl relative">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden text-slate-300 hover:text-white">
              <Menu className="w-5 h-5" />
            </button>

            {pathname !== "/dashboard" && (
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined" && window.history.length > 1) {
                    router.back();
                  } else {
                    router.push("/dashboard");
                  }
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-slate-200 transition-colors shrink-0"
                title="Go Back"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            )}

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Global search: meetings, decisions, commitments..."
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
              {searchResults && (
                <div className="absolute left-0 right-0 mt-2 glass-panel p-3 shadow-2xl z-50 max-h-80 overflow-y-auto space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Search Results</span>
                    <button onClick={() => setSearchQuery("")} className="hover:text-white">
                      Clear
                    </button>
                  </div>
                  {searchResults.meetings.map((m) => (
                    <Link
                      key={m.id}
                      href={`/dashboard/meetings/${m.id}`}
                      onClick={() => setSearchQuery("")}
                      className="block p-2 rounded-lg hover:bg-white/[0.06] text-xs"
                    >
                      <span className="text-blue-400 font-semibold">Meeting:</span> {m.title}
                    </Link>
                  ))}
                  {searchResults.decisions.map((d) => (
                    <Link
                      key={d.id}
                      href="/dashboard/decisions"
                      onClick={() => setSearchQuery("")}
                      className="block p-2 rounded-lg hover:bg-white/[0.06] text-xs"
                    >
                      <span className="text-violet-400 font-semibold">Decision:</span> {d.title} ({d.value})
                    </Link>
                  ))}
                  {searchResults.commitments.map((c) => (
                    <Link
                      key={c.id}
                      href="/dashboard/commitments"
                      onClick={() => setSearchQuery("")}
                      className="block p-2 rounded-lg hover:bg-white/[0.06] text-xs"
                    >
                      <span className="text-emerald-400 font-semibold">Commitment ({c.owner}):</span> {c.task}
                    </Link>
                  ))}
                  {(searchResults.transcript_matches || []).map((tm) => {
                    const mins = String(Math.floor(tm.start_time_seconds / 60)).padStart(2, "0");
                    const secs = String(Math.floor(tm.start_time_seconds % 60)).padStart(2, "0");
                    return (
                      <Link
                        key={tm.id}
                        href={`/dashboard/meetings/${tm.meeting_id}?t=${Math.floor(tm.start_time_seconds)}`}
                        onClick={() => setSearchQuery("")}
                        className="block p-2 rounded-lg hover:bg-white/[0.06] text-xs"
                      >
                        <span className="text-amber-300 font-mono mr-1.5">[{mins}:{secs}]</span>
                        <span className="text-slate-300 font-semibold">{tm.meeting_title}</span>
                        <span className="text-slate-400"> • {tm.speaker_name}: </span>
                        <span className="text-slate-200">{tm.text}</span>
                      </Link>
                    );
                  })}
                  {searchResults.meetings.length === 0 &&
                    searchResults.decisions.length === 0 &&
                    searchResults.commitments.length === 0 &&
                    (searchResults.transcript_matches || []).length === 0 && (
                      <p className="text-xs text-slate-500 py-2">No matching records found.</p>
                    )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs text-slate-300 transition-colors"
              title="Open Command Palette"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              <span>Quick Actions</span>
              <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-mono text-slate-300">
                Ctrl K
              </kbd>
            </button>

            {providerMode && (
              <Badge tone={providerMode.stt_is_demo && providerMode.llm_is_demo ? "amber" : "emerald"}>
                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse mr-1" />
                {providerMode.stt_is_demo ? "Demo AI / Local Mode" : "Live AI Connected"}
              </Badge>
            )}

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-300"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 glass-panel p-4 shadow-2xl z-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Notifications</span>
                    <button
                      onClick={markAllRead}
                      className="text-xs text-blue-400 hover:underline flex items-center gap-1"
                    >
                      <CheckCheck className="w-3.5 h-3.5" /> Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-2">
                    {notifications.length === 0 && (
                      <p className="text-xs text-slate-400 py-4 text-center">No notifications yet.</p>
                    )}
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => {
                          markRead(n.id);
                          setNotifOpen(false);
                          router.push(n.link_url || "/dashboard");
                        }}
                        className={cn(
                          "p-2.5 rounded-xl border cursor-pointer transition-colors text-xs",
                          n.is_read
                            ? "bg-white/[0.02] border-white/[0.05] text-slate-400"
                            : "bg-blue-500/10 border-blue-500/25 text-slate-200"
                        )}
                      >
                        <div className="font-semibold text-white">{n.title}</div>
                        <p className="mt-0.5 text-slate-400">{n.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto bg-grid-modern">{children}</main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
