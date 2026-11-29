"use client";

import React, { useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiRequest } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Card, Skeleton } from "@/components/ui/primitives";

interface AnalyticsData {
  meetings_per_week: Array<{ week: string; meetings: number; duration_minutes: number }>;
  speaker_participation: Array<{ speaker: string; minutes: number }>;
  decisions_by_status: Array<{ status: string; count: number }>;
  task_completion_rate: number;
  tasks_summary: { total: number; done: number };
  commitments_summary: { total: number; pending: number; completed: number; overdue: number };
  unresolved_questions_count: number;
  resolved_questions_count: number;
  risk_trends: Array<{ level: string; count: number }>;
}

const PIE_COLORS = ["#3B82F6", "#8B5CF6", "#10B981", "#F59E0B", "#F43F5E"];

export default function AnalyticsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<AnalyticsData>("/api/analytics")
      .then(setData)
      .catch((err) => toast(err instanceof Error ? err.message : "Failed to load analytics", "error"))
      .finally(() => setLoading(false));
  }, [toast]);

  if (loading || !data) return <Skeleton className="h-[520px]" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-blue-400" /> Meeting Analytics
        </h1>
        <p className="text-sm text-slate-400">
          Factual, database-derived operational metrics. No synthetic engagement or emotion scores.
        </p>
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs text-slate-400">Task Completion Rate</div>
          <div className="text-2xl font-bold text-emerald-400 font-mono mt-1">{data.task_completion_rate}%</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {data.tasks_summary.done} / {data.tasks_summary.total} tasks completed
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-400">Overdue Commitments</div>
          <div className="text-2xl font-bold text-rose-400 font-mono mt-1">{data.commitments_summary.overdue}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {data.commitments_summary.pending} pending • {data.commitments_summary.completed} verified
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-400">Unresolved Questions</div>
          <div className="text-2xl font-bold text-amber-400 font-mono mt-1">{data.unresolved_questions_count}</div>
          <div className="text-[11px] text-slate-500 mt-1">{data.resolved_questions_count} resolved</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-400">Total Commitments</div>
          <div className="text-2xl font-bold text-blue-400 font-mono mt-1">{data.commitments_summary.total}</div>
          <div className="text-[11px] text-slate-500 mt-1">Tracked in PromiseGuard AI</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Meetings per Week & Duration */}
        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-white">Meetings & Duration (Minutes / Week)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.meetings_per_week}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="week" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#0E1322", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px" }} />
                <Bar dataKey="duration_minutes" fill="#3B82F6" radius={[6, 6, 0, 0]} name="Minutes" />
                <Bar dataKey="meetings" fill="#8B5CF6" radius={[6, 6, 0, 0]} name="Meetings" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Speaker Participation */}
        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-white">Speaker Participation (Minutes Spoken)</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.speaker_participation} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis type="number" stroke="#64748b" fontSize={11} />
                <YAxis dataKey="speaker" type="category" stroke="#94a3b8" fontSize={11} width={110} />
                <Tooltip contentStyle={{ backgroundColor: "#0E1322", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px" }} />
                <Bar dataKey="minutes" fill="#10B981" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Decisions by Status */}
        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-white">Decisions by Status</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data.decisions_by_status} dataKey="count" nameKey="status" cx="50%" cy="50%" outerRadius={85} label>
                  {data.decisions_by_status.map((_entry, idx) => (
                    <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: "#0E1322", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Risk Trends */}
        <Card className="space-y-4">
          <h2 className="text-base font-semibold text-white">Project Risk Distribution</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.risk_trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="level" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#0E1322", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "12px" }} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {data.risk_trends.map((r, i) => (
                    <Cell
                      key={i}
                      fill={r.level === "High" ? "#F43F5E" : r.level === "Medium" ? "#F59E0B" : "#10B981"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}
