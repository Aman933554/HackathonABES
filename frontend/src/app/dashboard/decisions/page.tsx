"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  GitBranch,
  HelpCircle,
  History,
  Radar,
  Scale,
  XCircle,
} from "lucide-react";
import { apiRequest, ContradictionItem, DecisionRecord } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { EvidenceData, EvidenceModal } from "@/components/ui/EvidenceModal";
import { formatTimestamp } from "@/lib/utils";

export default function DecisionsAndRadarPage() {
  const { toast } = useToast();
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [contradictions, setContradictions] = useState<ContradictionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");
  const [compareResult, setCompareResult] = useState<{ conflict_detected: boolean; summary: string } | null>(null);
  const [evidenceItem, setEvidenceItem] = useState<EvidenceData | null>(null);
  const [openHistoryId, setOpenHistoryId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [decs, cons] = await Promise.all([
        apiRequest<DecisionRecord[]>("/api/decisions/timeline"),
        apiRequest<ContradictionItem[]>("/api/contradictions"),
      ]);
      setDecisions(decs);
      setContradictions(cons);
      if (decs.length >= 2 && !compareA && !compareB) {
        setCompareA(decs[0].id);
        setCompareB(decs[decs.length - 1].id);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load Decision DNA", "error");
    } finally {
      setLoading(false);
    }
  }, [compareA, compareB, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleResolve = async (relId: string, action: "Accept change" | "Reject change" | "Mark as unresolved") => {
    try {
      await apiRequest(`/api/contradictions/${relId}/resolve`, {
        method: "POST",
        body: JSON.stringify({ action, reason: `Resolved in Contradiction Radar: ${action}` }),
      });
      toast(`Conflict marked: ${action}`, "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Action failed", "error");
    }
  };

  const handleApproveReject = async (decId: string, action: "approve" | "reject") => {
    try {
      await apiRequest(`/api/decisions/${decId}/${action}`, {
        method: "POST",
        body: JSON.stringify({ reason: `User ${action}d in Decision DNA` }),
      });
      toast(`Decision ${action}d`, "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleCompare = async () => {
    if (!compareA || !compareB) return;
    try {
      const res = await apiRequest<{ conflict_detected: boolean; summary: string }>("/api/decisions/compare", {
        method: "POST",
        body: JSON.stringify({ decision_a_id: compareA, decision_b_id: compareB }),
      });
      setCompareResult(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Compare failed", "error");
    }
  };

  if (loading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white">Decision DNA & Contradiction Radar</h1>
        <p className="text-sm text-slate-400">
          Evidence-backed cross-meeting decision memory, immutable change history, and conflict approval workflow.
        </p>
      </div>

      {/* Contradiction Radar Section */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Radar className="w-5 h-5 text-rose-400" />
          <h2 className="text-lg font-semibold text-white">Contradiction Radar ({contradictions.length})</h2>
        </div>

        {contradictions.length === 0 ? (
          <Card className="p-6 text-sm text-slate-400">
            No cross-meeting decision contradictions detected yet.
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {contradictions.map((c) => (
              <Card key={c.id} className="p-5 border-rose-500/30 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="rose">CONFLICT DETECTED</Badge>
                  <Badge
                    tone={
                      c.resolution_status === "Accepted"
                        ? "emerald"
                        : c.resolution_status === "Rejected"
                        ? "slate"
                        : "amber"
                    }
                  >
                    {c.resolution_status}
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-black/30 border border-white/[0.08] text-xs">
                  <div>
                    <div className="text-slate-400">Previous Approved</div>
                    <div className="font-bold text-emerald-300 mt-0.5">{c.previous_value}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">New Proposal</div>
                    <div className="font-bold text-amber-300 mt-0.5">{c.proposed_value}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Difference</div>
                    <div className="font-bold text-rose-300 mt-0.5">{c.difference_summary}</div>
                  </div>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{c.explanation}</p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <Link
                    href={`/dashboard/meetings/${c.previous_decision.meeting_id}?t=${Math.floor(c.previous_decision.timestamp_seconds)}`}
                    className="p-2.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06]"
                  >
                    <div className="text-blue-400 font-semibold">
                      Prev: {c.previous_decision.meeting_title} @ {formatTimestamp(c.previous_decision.timestamp_seconds)}
                    </div>
                    <p className="text-slate-400 mt-1 italic">&ldquo;{c.previous_decision.evidence_excerpt}&rdquo;</p>
                  </Link>
                  <Link
                    href={`/dashboard/meetings/${c.new_decision.meeting_id}?t=${Math.floor(c.new_decision.timestamp_seconds)}`}
                    className="p-2.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06]"
                  >
                    <div className="text-violet-400 font-semibold">
                      New: {c.new_decision.meeting_title} @ {formatTimestamp(c.new_decision.timestamp_seconds)}
                    </div>
                    <p className="text-slate-400 mt-1 italic">&ldquo;{c.new_decision.evidence_excerpt}&rdquo;</p>
                  </Link>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" onClick={() => handleResolve(c.id, "Accept change")}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Accept Change
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => handleResolve(c.id, "Reject change")}>
                    <XCircle className="w-3.5 h-3.5" /> Reject Change
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => handleResolve(c.id, "Mark as unresolved")}>
                    <HelpCircle className="w-3.5 h-3.5" /> Mark Unresolved
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Manual Compare Tool */}
      {decisions.length >= 2 && (
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-blue-400" /> Compare Any Two Decisions
          </h3>
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={compareA}
              onChange={(e) => setCompareA(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-xs text-white"
            >
              {decisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.decision_value}) — {d.meeting_title}
                </option>
              ))}
            </select>
            <select
              value={compareB}
              onChange={(e) => setCompareB(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-xs text-white"
            >
              {decisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} ({d.decision_value}) — {d.meeting_title}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={handleCompare}>Compare</Button>
          </div>
          {compareResult && (
            <div className={`p-3 rounded-xl text-xs border ${compareResult.conflict_detected ? "bg-amber-500/10 border-amber-500/30 text-amber-200" : "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"}`}>
              {compareResult.summary}
            </div>
          )}
        </Card>
      )}

      {/* Visual Decision Timeline */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <GitBranch className="w-5 h-5 text-blue-400" />
          <h2 className="text-lg font-semibold text-white">Decision DNA Timeline & Audit History</h2>
        </div>

        {decisions.length === 0 ? (
          <EmptyState
            icon={<GitBranch className="w-6 h-6" />}
            title="No decisions recorded yet"
            description="Record a meeting or run Judge Demo Mode to populate Decision DNA."
          />
        ) : (
          <div className="relative pl-6 border-l-2 border-blue-500/30 space-y-4">
            {decisions.map((d) => {
              const hist = d.change_history_json || [];
              const showHist = openHistoryId === d.id;
              return (
                <Card key={d.id} className="p-4 relative space-y-3">
                  <span className="absolute -left-[31px] top-5 w-3.5 h-3.5 rounded-full bg-blue-500 ring-4 ring-[#080B14]" />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-semibold text-white">{d.title}</span>
                        <ArrowRight className="w-4 h-4 text-slate-500" />
                        <span className="text-base font-bold text-blue-300">{d.decision_value || "Recorded"}</span>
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
                        {d.is_ambiguous && (
                          <Badge tone="rose">
                            <AlertTriangle className="w-3 h-3" /> Ambiguous
                          </Badge>
                        )}
                        <Badge tone="blue">{Math.round((d.confidence ?? 0.9) * 100)}% conf</Badge>
                      </div>
                      <p className="text-xs text-slate-300 mt-1">{d.description}</p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Speaker: {d.speaker} • Source:{" "}
                        <Link
                          href={`/dashboard/meetings/${d.meeting_id}?t=${Math.floor(d.timestamp_seconds)}`}
                          className="text-blue-400 hover:underline"
                        >
                          {d.meeting_title} @ {formatTimestamp(d.timestamp_seconds)}
                        </Link>
                        {d.approved_by ? ` • Approved by ${d.approved_by}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setEvidenceItem({
                            title: `${d.title}: ${d.decision_value}`,
                            entityType: "Decision",
                            meetingId: d.meeting_id,
                            meetingTitle: d.meeting_title,
                            segmentId: d.transcript_segment_id,
                            speaker: d.speaker,
                            speakerId: d.speaker_id,
                            timestampSeconds: d.timestamp_seconds,
                            excerpt: d.evidence_excerpt,
                            confidence: d.confidence,
                            isAmbiguous: d.is_ambiguous,
                          })
                        }
                      >
                        <Eye className="w-3.5 h-3.5" /> Evidence
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setOpenHistoryId(showHist ? null : d.id)}
                      >
                        <History className="w-3.5 h-3.5" /> History ({hist.length})
                      </Button>
                      {d.status === "Proposed" && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => handleApproveReject(d.id, "approve")}>
                            Approve
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleApproveReject(d.id, "reject")}>
                            Reject
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {showHist && (
                    <div className="pt-3 border-t border-white/10 space-y-1.5 text-xs">
                      <div className="text-slate-400 font-semibold">Decision Change History:</div>
                      {hist.length === 0 ? (
                        <p className="text-slate-500">Initial record.</p>
                      ) : (
                        hist.map((h, i) => (
                          <div key={i} className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.05] flex justify-between gap-2">
                            <span>
                              <strong className="text-slate-200">{h.actor}</strong>: {h.action}
                              {h.reason ? ` — ${h.reason}` : ""}
                            </span>
                            <span className="font-mono text-slate-500 text-[10px]">
                              {new Date(h.timestamp).toLocaleString()}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <EvidenceModal evidence={evidenceItem} onClose={() => setEvidenceItem(null)} />
    </div>
  );
}
