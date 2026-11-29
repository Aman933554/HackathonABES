"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, HelpCircle, ShieldAlert } from "lucide-react";
import { apiRequest, QuestionItem, RiskItem } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";

export default function SilentIntelligenceAndRisksPage() {
  const { toast } = useToast();
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [answerText, setAnswerText] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [q, r] = await Promise.all([
        apiRequest<QuestionItem[]>("/api/questions"),
        apiRequest<RiskItem[]>("/api/risks"),
      ]);
      setQuestions(q);
      setRisks(r);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load intelligence", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleResolveQuestion = async (id: string) => {
    try {
      await apiRequest(`/api/questions/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "Resolved", answer_text: answerText.trim() || "Resolved by owner" }),
      });
      setAnsweringId(null);
      setAnswerText("");
      toast("Question marked resolved", "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleRiskStatus = async (id: string, status: RiskItem["status"]) => {
    try {
      await apiRequest(`/api/risks/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      toast(`Risk status updated to ${status}`, "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Risk update failed", "error");
    }
  };

  if (loading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white">Silent Intelligence & Risk Predictor</h1>
        <p className="text-sm text-slate-400">
          Track unanswered questions across meetings and review AI-predicted project risks alongside transcript evidence.
        </p>
      </div>

      {/* Silent Intelligence */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <HelpCircle className="w-5 h-5 text-blue-400" />
          <h2 className="text-lg font-semibold text-white">Silent Intelligence — Unresolved Questions ({questions.length})</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {questions.map((q) => (
            <Card key={q.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-white">&ldquo;{q.question}&rdquo;</p>
                <Badge tone={q.status === "Resolved" ? "emerald" : "rose"}>{q.status}</Badge>
              </div>
              <p className="text-xs text-slate-400">
                Asked by {q.asked_by} {q.assigned_to ? `• Assigned: ${q.assigned_to}` : ""} •{" "}
                <Link
                  href={`/dashboard/meetings/${q.meeting_id}?t=${Math.floor(q.timestamp_seconds)}`}
                  className="text-blue-400 hover:underline"
                >
                  {q.meeting_title} @ {formatTimestamp(q.timestamp_seconds)}
                </Link>
              </p>

              {q.answer_text && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-200">
                  <strong>Answer:</strong> {q.answer_text}
                </div>
              )}

              {q.status === "Unresolved" && (
                answeringId === q.id ? (
                  <div className="flex gap-2">
                    <input
                      value={answerText}
                      onChange={(e) => setAnswerText(e.target.value)}
                      placeholder="Record answer..."
                      className="flex-1 px-3 py-1.5 rounded-lg bg-white/10 text-xs text-white"
                    />
                    <Button size="sm" onClick={() => handleResolveQuestion(q.id)}>Save</Button>
                  </div>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => setAnsweringId(q.id)}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Record Answer & Resolve
                  </Button>
                )
              )}
            </Card>
          ))}
        </div>
      </section>

      {/* Meeting Risk Predictor */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-amber-400" />
          <h2 className="text-lg font-semibold text-white">Meeting Risk Predictor ({risks.length})</h2>
        </div>

        <div className="space-y-3">
          {risks.map((r) => (
            <Card key={r.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className={`w-4 h-4 ${r.risk_level === "High" ? "text-rose-400" : "text-amber-400"}`} />
                  <h3 className="text-base font-semibold text-white">{r.title}</h3>
                  <Badge tone={r.risk_level === "High" ? "rose" : r.risk_level === "Medium" ? "amber" : "emerald"}>
                    {r.risk_level} Risk
                  </Badge>
                  <Badge tone={r.is_ai_prediction ? "violet" : "emerald"}>
                    {r.is_ai_prediction ? "AI-Predicted" : "Confirmed Fact"}
                  </Badge>
                </div>
                <Badge tone="slate">{r.status}</Badge>
              </div>

              <p className="text-sm text-slate-300">{r.explanation}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-slate-400 font-semibold">Transcript Evidence:</span>
                  <p className="text-slate-200 mt-1 italic">&ldquo;{r.evidence_excerpt}&rdquo;</p>
                  <Link
                    href={`/dashboard/meetings/${r.meeting_id}?t=${Math.floor(r.timestamp_seconds)}`}
                    className="text-blue-400 hover:underline mt-1 inline-block"
                  >
                    {r.meeting_title} @ {formatTimestamp(r.timestamp_seconds)}
                  </Link>
                </div>
                <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/20">
                  <span className="text-blue-300 font-semibold">Suggested Mitigation:</span>
                  <p className="text-slate-200 mt-1">{r.suggested_mitigation}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => handleRiskStatus(r.id, "Confirmed")}>
                  Confirm Risk
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleRiskStatus(r.id, "Mitigated")}>
                  Mark Mitigated
                </Button>
                <Button size="sm" variant="ghost" onClick={() => handleRiskStatus(r.id, "Dismissed")}>
                  Dismiss
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
