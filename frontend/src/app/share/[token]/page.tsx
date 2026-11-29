"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Brain, CheckCircle2, GitBranch, Printer, Target } from "lucide-react";
import { API_BASE_URL, MeetingSummary } from "@/lib/api";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";
import { formatDuration, formatTimestamp } from "@/lib/utils";

interface SharedPayload {
  title: string;
  description: string;
  duration_seconds: number;
  created_at: string;
  is_demo: boolean;
  summary: MeetingSummary | null;
  decisions: Array<{ title: string; value: string; status: string; speaker: string }>;
  commitments: Array<{ task: string; owner: string; deadline: string; status: string }>;
  transcript: Array<{ speaker_name: string; text: string; start_time_seconds: number }>;
  expires_at: string | null;
}

export default function SharedMeetingPublicPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<SharedPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/shared/${token}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.detail || "Shared meeting link unavailable");
        }
        return res.json();
      })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) return <div className="max-w-4xl mx-auto p-8"><Skeleton className="h-96" /></div>;

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#080B14] flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-8 text-center space-y-4">
          <Brain className="w-10 h-10 text-blue-400 mx-auto" />
          <h1 className="text-xl font-bold text-white">Link Unavailable</h1>
          <p className="text-sm text-slate-400">{error || "This shared meeting link is invalid or revoked."}</p>
          <Link href="/">
            <Button variant="secondary">Back to VINXA AI</Button>
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080B14] text-slate-100 py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <Link href="/" className="flex items-center gap-2">
            <Brain className="w-6 h-6 text-blue-400" />
            <span className="font-bold text-white">VINXA AI • Shared Read-Only Notes</span>
          </Link>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Printer className="w-4 h-4" /> Export PDF
          </Button>
        </div>

        <Card className="p-6 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-white">{data.title}</h1>
            {data.is_demo && <Badge tone="amber">Demo Data</Badge>}
          </div>
          <p className="text-sm text-slate-400">
            Duration: {formatDuration(data.duration_seconds)} • Shared via VINXA AI
          </p>
          {data.summary && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <h2 className="text-sm font-semibold text-blue-300">Executive Summary</h2>
              <p className="text-sm text-slate-200 leading-relaxed">{data.summary.executive_summary}</p>
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-3">
            <h2 className="text-sm font-semibold text-violet-300 flex items-center gap-1.5">
              <GitBranch className="w-4 h-4" /> Decisions ({data.decisions.length})
            </h2>
            {data.decisions.map((d, i) => (
              <div key={i} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs space-y-1">
                <div className="flex justify-between font-semibold text-white">
                  <span>{d.title}</span>
                  <Badge tone={d.status === "Approved" ? "emerald" : "amber"}>{d.status}</Badge>
                </div>
                <p className="text-blue-300">{d.value}</p>
              </div>
            ))}
          </Card>

          <Card className="p-5 space-y-3">
            <h2 className="text-sm font-semibold text-emerald-300 flex items-center gap-1.5">
              <Target className="w-4 h-4" /> Action Items & Commitments ({data.commitments.length})
            </h2>
            {data.commitments.map((c, i) => (
              <div key={i} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs space-y-1">
                <div className="flex justify-between font-semibold text-white">
                  <span>{c.owner}</span>
                  <span className="text-slate-400">Due: {c.deadline}</span>
                </div>
                <p className="text-slate-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> {c.task}
                </p>
              </div>
            ))}
          </Card>
        </div>

        {data.transcript.length > 0 && (
          <Card className="p-6 space-y-3">
            <h2 className="text-sm font-semibold text-white">Transcript Excerpts</h2>
            <div className="space-y-2.5">
              {data.transcript.map((s, i) => (
                <div key={i} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
                  <span className="font-semibold text-blue-300">{s.speaker_name}</span>{" "}
                  <span className="font-mono text-slate-500">{formatTimestamp(s.start_time_seconds)}</span>
                  <p className="text-slate-200 mt-1">{s.text}</p>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
