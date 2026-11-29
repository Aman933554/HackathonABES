"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, GitCompare, GitBranch, HelpCircle, Target } from "lucide-react";
import { apiRequest, Meeting } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";

interface EvidenceRef {
  id: string;
  meeting_id: string;
  meeting_title: string;
  title?: string;
  decision_value?: string;
  status?: string;
  speaker?: string;
  timestamp_seconds?: number;
  evidence_excerpt?: string;
  owner_name?: string;
  task_description?: string;
  deadline_label?: string;
  risk_level?: string;
  explanation?: string;
  question?: string;
  answer_text?: string;
}

interface CompareResult {
  meetings: Array<{ id: string; title: string; is_demo: boolean }>;
  new_decisions: EvidenceRef[];
  modified_decisions: Array<{ topic: string; previous: EvidenceRef; current: EvidenceRef }>;
  unchanged_decisions: EvidenceRef[];
  completed_commitments: EvidenceRef[];
  pending_commitments: EvidenceRef[];
  overdue_tasks: Array<{ id: string; title: string; assigned_to: string; due_label: string; priority: string; meeting_title: string }>;
  new_risks: EvidenceRef[];
  resolved_questions: EvidenceRef[];
  unresolved_questions: EvidenceRef[];
}

export default function MeetingComparisonPage() {
  const { toast } = useToast();
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);

  useEffect(() => {
    apiRequest<Meeting[]>("/api/meetings")
      .then((list) => {
        setMeetings(list);
        if (list.length >= 2) {
          setSelectedIds([list[1].id, list[0].id]);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const toggleMeeting = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const runCompare = async () => {
    if (selectedIds.length < 2) {
      toast("Select at least two meetings to compare.", "error");
      return;
    }
    setComparing(true);
    try {
      const res = await apiRequest<CompareResult>("/api/meetings/compare", {
        method: "POST",
        body: JSON.stringify({ meeting_ids: selectedIds }),
      });
      setResult(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Comparison failed", "error");
    } finally {
      setComparing(false);
    }
  };

  if (loading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <GitCompare className="w-6 h-6 text-blue-400" /> Meeting Comparison Engine
          </h1>
          <p className="text-sm text-slate-400">
            Select two or more meetings to compare new/modified/unchanged decisions, commitments, tasks, risks, and questions.
          </p>
        </div>
        <Button onClick={runCompare} loading={comparing}>
          Compare Selected ({selectedIds.length})
        </Button>
      </div>

      <Card className="p-4 space-y-3">
        <div className="text-xs font-semibold text-slate-300">Select Meetings to Compare (chronological diff):</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {meetings.map((m) => {
            const active = selectedIds.includes(m.id);
            return (
              <button
                key={m.id}
                onClick={() => toggleMeeting(m.id)}
                className={`p-3 rounded-xl border text-left text-xs transition-colors ${
                  active ? "bg-blue-600/20 border-blue-500 text-white" : "bg-white/[0.03] border-white/10 text-slate-400"
                }`}
              >
                <div className="font-semibold truncate">{m.title}</div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {m.template_type || "Team Meeting"} {m.is_demo ? "• Demo Data" : ""}
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {result && (
        <div className="space-y-6">
          {/* Modified Decisions */}
          <Card className="p-5 space-y-3 border-rose-500/25">
            <h2 className="text-base font-semibold text-rose-300 flex items-center gap-2">
              <GitBranch className="w-4 h-4" /> Modified Decisions ({result.modified_decisions.length})
            </h2>
            {result.modified_decisions.length === 0 ? (
              <p className="text-xs text-slate-400">No modified decisions across selected meetings.</p>
            ) : (
              result.modified_decisions.map((mod, idx) => (
                <div key={idx} className="p-4 rounded-xl bg-black/30 border border-white/10 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <Badge tone="emerald">Previous ({mod.previous.status})</Badge>
                    <div className="font-semibold text-white mt-1">{mod.previous.decision_value}</div>
                    <p className="text-slate-400 italic mt-1">&ldquo;{mod.previous.evidence_excerpt}&rdquo;</p>
                    <Link
                      href={`/dashboard/meetings/${mod.previous.meeting_id}?t=${Math.floor(mod.previous.timestamp_seconds || 0)}`}
                      className="text-blue-400 hover:underline mt-1 inline-block"
                    >
                      {mod.previous.meeting_title} @ {formatTimestamp(mod.previous.timestamp_seconds || 0)}
                    </Link>
                  </div>
                  <div>
                    <Badge tone="amber">Current ({mod.current.status})</Badge>
                    <div className="font-semibold text-white mt-1">{mod.current.decision_value}</div>
                    <p className="text-slate-400 italic mt-1">&ldquo;{mod.current.evidence_excerpt}&rdquo;</p>
                    <Link
                      href={`/dashboard/meetings/${mod.current.meeting_id}?t=${Math.floor(mod.current.timestamp_seconds || 0)}`}
                      className="text-blue-400 hover:underline mt-1 inline-block"
                    >
                      {mod.current.meeting_title} @ {formatTimestamp(mod.current.timestamp_seconds || 0)}
                    </Link>
                  </div>
                </div>
              ))
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold text-blue-300">New Decisions ({result.new_decisions.length})</h3>
              {result.new_decisions.map((d) => (
                <div key={d.id} className="p-2.5 rounded-lg bg-white/[0.03] text-xs">
                  <strong>{d.title}:</strong> {d.decision_value} ({d.meeting_title})
                </div>
              ))}
              <h3 className="text-sm font-semibold text-slate-300 pt-2">Unchanged Decisions ({result.unchanged_decisions.length})</h3>
              {result.unchanged_decisions.map((d) => (
                <div key={d.id} className="p-2.5 rounded-lg bg-white/[0.03] text-xs">
                  <strong>{d.title}:</strong> {d.decision_value} [{d.status}]
                </div>
              ))}
            </Card>

            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
                <Target className="w-4 h-4" /> Commitments (Completed: {result.completed_commitments.length} / Pending: {result.pending_commitments.length})
              </h3>
              {result.pending_commitments.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs">
                  <strong>{c.owner_name}</strong> ({c.status}): {c.task_description} — Due {c.deadline_label}
                </div>
              ))}
              {result.completed_commitments.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> {c.owner_name}: {c.task_description}
                </div>
              ))}
            </Card>

            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> Risks & Open Tasks ({result.new_risks.length} risks / {result.overdue_tasks.length} open tasks)
              </h3>
              {result.new_risks.map((r) => (
                <div key={r.id} className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs">
                  <strong>[{r.risk_level}] {r.title}:</strong> {r.explanation}
                </div>
              ))}
              {result.overdue_tasks.map((t) => (
                <div key={t.id} className="p-2.5 rounded-lg bg-white/[0.03] text-xs">
                  Task: {t.title} ({t.assigned_to} • {t.due_label})
                </div>
              ))}
            </Card>

            <Card className="p-5 space-y-3">
              <h3 className="text-sm font-semibold text-violet-300 flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4" /> Questions (Resolved: {result.resolved_questions.length} / Unresolved: {result.unresolved_questions.length})
              </h3>
              {result.resolved_questions.map((q) => (
                <div key={q.id} className="p-2.5 rounded-lg bg-emerald-500/10 text-xs">
                  Resolved: {q.question} → {q.answer_text}
                </div>
              ))}
              {result.unresolved_questions.map((q) => (
                <div key={q.id} className="p-2.5 rounded-lg bg-amber-500/10 text-xs">
                  Unresolved: {q.question} ({q.meeting_title})
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
