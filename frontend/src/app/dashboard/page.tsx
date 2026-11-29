"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bot,
  Calendar,
  CheckCircle2,
  Clock,
  GitBranch,
  GitCompare,
  HelpCircle,
  Mic,
  Radar,
  ShieldAlert,
  Sparkles,
  Target,
  Video,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest, Project } from "@/lib/api";
import { Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { formatDuration, formatTimestamp } from "@/lib/utils";

interface DashboardOverview {
  stats: {
    total_meetings: number;
    total_recording_hours: number;
    decisions_made: number;
    pending_commitments: number;
    completed_tasks: number;
    unresolved_questions: number;
    open_conflicts: number;
  };
  recent_meetings: Array<{
    id: string;
    title: string;
    status: string;
    duration_seconds: number;
    recording_source: string;
    is_demo: boolean;
    created_at: string;
  }>;
  upcoming_tasks: Array<{
    id: string;
    title: string;
    assigned_to: string;
    due_label: string;
    priority: string;
    status: string;
  }>;
  overdue_commitments: Array<{
    id: string;
    task_description: string;
    owner_name: string;
    deadline_label: string;
    meeting_id: string;
    meeting_title: string;
  }>;
  risk_overview: {
    high: number;
    medium: number;
    low: number;
    items: Array<{
      id: string;
      title: string;
      risk_level: string;
      is_ai_prediction: boolean;
      meeting_id: string;
      meeting_title: string;
    }>;
  };
  activity_chart: Array<{ date: string; meetings: number; decisions: number; minutes: number }>;
  decision_timeline: Array<{
    id: string;
    title: string;
    decision_value: string;
    status: string;
    speaker: string;
    meeting_id: string;
    meeting_title: string;
    decision_date: string;
    timestamp_seconds: number;
  }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (projectId) params.set("project_id", projectId);
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      const [ov, projs] = await Promise.all([
        apiRequest<DashboardOverview>(`/api/dashboard/overview?${params.toString()}`),
        apiRequest<Project[]>("/api/projects"),
      ]);
      setData(ov);
      setProjects(projs);
    } finally {
      setLoading(false);
    }
  }, [projectId, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const seedDemo = async () => {
    setSeeding(true);
    try {
      await apiRequest("/api/demo/seed?reset=false", { method: "POST" });
      await load();
    } finally {
      setSeeding(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-80" />
      </div>
    );
  }

  const stats = data?.stats;

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Intelligence Dashboard</h1>
          <p className="text-sm text-slate-400">
            Real-time metrics computed directly from your workspace database records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-200"
          >
            <option value="" className="bg-[#0B101E]">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#0B101E]">
                {p.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="bg-transparent text-slate-200 focus:outline-none"
            />
            <span className="text-slate-500">–</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="bg-transparent text-slate-200 focus:outline-none"
            />
          </div>

          <Link href="/dashboard/meetings?new=1">
            <Button size="sm">
              <Mic className="w-3.5 h-3.5" /> Start Recording
            </Button>
          </Link>
        </div>
      </div>

      {/* Conflict Alert Banner */}
      {stats && stats.open_conflicts > 0 && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Radar className="w-5 h-5 text-rose-400 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-rose-200">
                Contradiction Radar: {stats.open_conflicts} Unresolved Decision Conflict(s) Detected
              </p>
              <p className="text-xs text-rose-300/80">
                New meeting proposals differ from previously approved decisions. Review before approving changes.
              </p>
            </div>
          </div>
          <Link href="/dashboard/decisions">
            <Button size="sm" variant="danger">
              Review Conflicts
            </Button>
          </Link>
        </div>
      )}

      {/* Quick Action Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            href: "/dashboard/meetings?new=1",
            title: "Start Live Recording",
            desc: "Real-time STT + Latency HUD",
            icon: Mic,
            accent: "from-blue-500/20 to-cyan-500/10 border-blue-500/30 text-blue-300",
          },
          {
            href: "/dashboard/compare",
            title: "Compare Meetings",
            desc: "Diff decisions & commitments",
            icon: GitCompare,
            accent: "from-violet-500/20 to-fuchsia-500/10 border-violet-500/30 text-violet-300",
          },
          {
            href: "/dashboard/copilot",
            title: "Ask AI Copilot",
            desc: "Scoped cross-meeting RAG",
            icon: Bot,
            accent: "from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-300",
          },
          {
            href: "/dashboard/judge-demo",
            title: "Judge Demo Mode",
            desc: "10-step guided tour",
            icon: Sparkles,
            accent: "from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-300",
          },
        ].map((q) => {
          const Icon = q.icon;
          return (
            <Link
              key={q.href}
              href={q.href}
              className={`group p-3.5 rounded-2xl bg-gradient-to-br ${q.accent} border backdrop-blur-xl transition-all hover:scale-[1.01] hover:shadow-lg`}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-black/30 border border-white/10 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{q.title}</div>
                  <div className="text-[11px] text-slate-300/80 truncate">{q.desc}</div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* 6 KPI Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: "Total Meetings", value: stats?.total_meetings ?? 0, icon: Video, tone: "text-blue-400" },
          { label: "Recording Hours", value: `${stats?.total_recording_hours ?? 0}h`, icon: Clock, tone: "text-cyan-400" },
          { label: "Decisions Made", value: stats?.decisions_made ?? 0, icon: GitBranch, tone: "text-violet-400" },
          { label: "Pending Commitments", value: stats?.pending_commitments ?? 0, icon: Target, tone: "text-amber-400" },
          { label: "Completed Tasks", value: stats?.completed_tasks ?? 0, icon: CheckCircle2, tone: "text-emerald-400" },
          { label: "Unresolved Questions", value: stats?.unresolved_questions ?? 0, icon: HelpCircle, tone: "text-rose-400" },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} className="glass-card-hover p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">{kpi.label}</span>
                <Icon className={`w-4 h-4 ${kpi.tone}`} />
              </div>
              <div className="text-2xl font-bold text-white font-mono">{kpi.value}</div>
            </Card>
          );
        })}
      </div>

      {stats && stats.total_meetings === 0 ? (
        <EmptyState
          icon={<Sparkles className="w-6 h-6" />}
          title="Your workspace is ready"
          description="Record your first live meeting or load the Hackathon Demo Scenario (Meeting 1 -> Meeting 2 contradiction flow) to explore all AI intelligence modules."
          action={
            <div className="flex gap-3">
              <Button onClick={seedDemo} loading={seeding}>
                Load Demo Scenario
              </Button>
              <Link href="/dashboard/meetings?new=1">
                <Button variant="secondary">Create First Meeting</Button>
              </Link>
            </div>
          }
        />
      ) : (
        <>
          {/* Activity Chart & Risk Overview */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">Meeting & Decision Activity</h2>
                  <p className="text-xs text-slate-400">Meetings recorded vs decisions extracted</p>
                </div>
                <Badge tone="blue">Live DB Metrics</Badge>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.activity_chart || []}>
                    <defs>
                      <linearGradient id="colorM" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorD" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0E1322",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: "12px",
                        fontSize: "12px",
                      }}
                    />
                    <Area type="monotone" dataKey="meetings" stroke="#3B82F6" fillOpacity={1} fill="url(#colorM)" />
                    <Area type="monotone" dataKey="decisions" stroke="#8B5CF6" fillOpacity={1} fill="url(#colorD)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" /> Project Risk Overview
                </h2>
                <Link href="/dashboard/intelligence" className="text-xs text-blue-400 hover:underline">
                  View all
                </Link>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25">
                  <div className="text-lg font-bold text-rose-300">{data?.risk_overview.high ?? 0}</div>
                  <div className="text-[11px] text-rose-400">High</div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25">
                  <div className="text-lg font-bold text-amber-300">{data?.risk_overview.medium ?? 0}</div>
                  <div className="text-[11px] text-amber-400">Medium</div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                  <div className="text-lg font-bold text-emerald-300">{data?.risk_overview.low ?? 0}</div>
                  <div className="text-[11px] text-emerald-400">Low</div>
                </div>
              </div>
              <div className="space-y-2">
                {(data?.risk_overview.items || []).map((r) => (
                  <div key={r.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white truncate">{r.title}</span>
                      <Badge tone={r.risk_level === "High" ? "rose" : r.risk_level === "Medium" ? "amber" : "emerald"}>
                        {r.risk_level}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between mt-1 text-[11px] text-slate-400">
                      <span className="truncate">{r.meeting_title}</span>
                      <span>{r.is_ai_prediction ? "AI-Predicted" : "Confirmed"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Recent Meetings, Overdue Commitments, Upcoming Tasks, Decision Timeline */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Recent Meetings */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Recent Meetings</h2>
                <Link href="/dashboard/meetings" className="text-xs text-blue-400 hover:underline">
                  Manage all →
                </Link>
              </div>
              <div className="space-y-2.5">
                {(data?.recent_meetings || []).map((m) => (
                  <Link
                    key={m.id}
                    href={`/dashboard/meetings/${m.id}`}
                    className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-colors"
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white truncate">{m.title}</span>
                        {m.is_demo && <Badge tone="amber">Demo</Badge>}
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Source: {m.recording_source} • {formatDuration(m.duration_seconds)}
                      </p>
                    </div>
                    <Badge tone={m.status === "completed" ? "emerald" : "blue"}>{m.status}</Badge>
                  </Link>
                ))}
              </div>
            </Card>

            {/* Decision Timeline */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Decision Timeline (Decision DNA)</h2>
                <Link href="/dashboard/decisions" className="text-xs text-blue-400 hover:underline">
                  Open Decision DNA →
                </Link>
              </div>
              <div className="space-y-2.5">
                {(data?.decision_timeline || []).map((d) => (
                  <Link
                    key={d.id}
                    href={`/dashboard/meetings/${d.meeting_id}?t=${Math.floor(d.timestamp_seconds)}`}
                    className="block p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white">
                        {d.title}: <span className="text-blue-300">{d.decision_value || "Recorded"}</span>
                      </span>
                      <Badge
                        tone={
                          d.status === "Approved"
                            ? "emerald"
                            : d.status === "Rejected"
                            ? "rose"
                            : d.status === "Superseded"
                            ? "slate"
                            : "amber"
                        }
                      >
                        {d.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {d.meeting_title} • {d.speaker} @ {formatTimestamp(d.timestamp_seconds)}
                    </p>
                  </Link>
                ))}
              </div>
            </Card>

            {/* Overdue Commitments */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400" /> Overdue Commitments
                </h2>
                <Link href="/dashboard/commitments" className="text-xs text-blue-400 hover:underline">
                  PromiseGuard →
                </Link>
              </div>
              {(data?.overdue_commitments || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No overdue commitments right now.</p>
              ) : (
                <div className="space-y-2.5">
                  {data?.overdue_commitments.map((c) => (
                    <div key={c.id} className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs">
                      <div className="flex justify-between font-semibold text-white">
                        <span>{c.owner_name}</span>
                        <span className="text-rose-300">Due: {c.deadline_label}</span>
                      </div>
                      <p className="text-slate-300 mt-1">{c.task_description}</p>
                      <p className="text-slate-400 mt-1">{c.meeting_title}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Upcoming Tasks */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Upcoming Execution Tasks</h2>
                <Link href="/dashboard/commitments" className="text-xs text-blue-400 hover:underline">
                  Task Board →
                </Link>
              </div>
              <div className="space-y-2.5">
                {(data?.upcoming_tasks || []).map((t) => (
                  <div key={t.id} className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
                    <div className="min-w-0 pr-2">
                      <p className="font-medium text-white truncate">{t.title}</p>
                      <p className="text-slate-400 mt-0.5">
                        Owner: {t.assigned_to} • Due: {t.due_label}
                      </p>
                    </div>
                    <Badge tone={t.priority === "High" || t.priority === "Critical" ? "rose" : "blue"}>
                      {t.priority}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
