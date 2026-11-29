"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Send, Sparkles } from "lucide-react";
import { apiRequest, CopilotCitation, CopilotResponse, Meeting, Project } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
  citations?: CopilotCitation[];
  has_evidence?: boolean;
  provider_used?: string;
}

const SUGGESTED_PROMPTS = [
  "Did the project deadline change?",
  "What did we decide about the budget?",
  "Who is responsible for frontend?",
  "What commitments are overdue?",
  "What are the project risks?",
  "Compare Meeting 1 and Meeting 2 decisions",
];

export default function CopilotPage() {
  const { toast } = useToast();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  // Phase 7 Scopes
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [scopeType, setScopeType] = useState<"workspace" | "meeting" | "project">("workspace");
  const [selectedMeetingId, setSelectedMeetingId] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [focus, setFocus] = useState<"all" | "decisions" | "commitments" | "risks" | "comparison">("all");

  useEffect(() => {
    apiRequest<Array<{ role: "user" | "assistant"; content: string; citations_json: CopilotCitation[] }>>(
      "/api/copilot/history"
    )
      .then((hist) =>
        setMessages(
          hist.map((m) => ({
            role: m.role,
            content: m.content,
            citations: m.citations_json,
          }))
        )
      )
      .catch(() => {});

    apiRequest<Meeting[]>("/api/meetings").then(setMeetings).catch(() => {});
    apiRequest<Project[]>("/api/projects").then(setProjects).catch(() => {});
  }, []);

  const askQuestion = async (text: string) => {
    if (!text.trim()) return;
    const q = text.trim();
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: q }]);
    setLoading(true);
    try {
      const res = await apiRequest<CopilotResponse>("/api/copilot/chat", {
        method: "POST",
        body: JSON.stringify({
          message: q,
          meeting_id: scopeType === "meeting" && selectedMeetingId ? selectedMeetingId : null,
          project_id: scopeType === "project" && selectedProjectId ? selectedProjectId : null,
          focus,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.answer,
          citations: res.citations,
          has_evidence: res.has_evidence,
          provider_used: res.provider_used,
        },
      ]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Copilot query failed", "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Bot className="w-6 h-6 text-blue-400" /> AI Meeting Copilot (Scoped RAG)
          </h1>
          <p className="text-sm text-slate-400">
            Query across meetings, projects, decision histories, commitments, risks, or comparisons with timestamp citations.
          </p>
        </div>
        <Badge tone="blue">Grounded • Zero Hallucination Guard</Badge>
      </div>

      {/* Scope & Focus Controls */}
      <Card className="p-3.5 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={scopeType}
          onChange={(e) => setScopeType(e.target.value as typeof scopeType)}
          className="px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-white"
        >
          <option value="workspace">Scope: Entire Workspace</option>
          <option value="project">Scope: Specific Project</option>
          <option value="meeting">Scope: Specific Meeting</option>
        </select>

        {scopeType === "project" && (
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-white"
          >
            <option value="">Choose Project...</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}

        {scopeType === "meeting" && (
          <select
            value={selectedMeetingId}
            onChange={(e) => setSelectedMeetingId(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-white max-w-xs"
          >
            <option value="">Choose Meeting...</option>
            {meetings.map((m) => (
              <option key={m.id} value={m.id}>{m.title}</option>
            ))}
          </select>
        )}

        <select
          value={focus}
          onChange={(e) => setFocus(e.target.value as typeof focus)}
          className="px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-white"
        >
          <option value="all">Focus: All Intelligence</option>
          <option value="decisions">Focus: Decision History</option>
          <option value="commitments">Focus: Commitments</option>
          <option value="risks">Focus: Project Risks</option>
          <option value="comparison">Focus: Meeting Comparison</option>
        </select>
      </Card>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {SUGGESTED_PROMPTS.map((p) => (
          <button
            key={p}
            onClick={() => askQuestion(p)}
            className="px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-blue-600/20 border border-white/10 hover:border-blue-500/40 text-xs text-slate-200 transition-colors flex items-center gap-1.5"
          >
            <Sparkles className="w-3 h-3 text-blue-400" />
            {p}
          </button>
        ))}
      </div>

      <Card className="p-5 flex flex-col h-[490px]">
        <div className="flex-1 overflow-y-auto space-y-4 pr-2">
          {messages.length === 0 && (
            <div className="text-center py-16 text-sm text-slate-400">
              Ask a question across your meetings or projects. VINXA AI cites exact speakers, meetings, and timestamps.
            </div>
          )}

          {messages.map((m, idx) => (
            <div key={idx} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
              <div
                className={`max-w-3xl p-4 rounded-2xl text-sm whitespace-pre-wrap leading-relaxed ${
                  m.role === "user"
                    ? "bg-blue-600/25 border border-blue-500/35 text-white"
                    : "bg-white/[0.04] border border-white/10 text-slate-200"
                }`}
              >
                {m.content}
              </div>

              {m.citations && m.citations.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2 max-w-3xl">
                  {m.citations.slice(0, 4).map((c, ci) => (
                    <Link
                      key={ci}
                      href={`/dashboard/meetings/${c.meeting_id}?t=${Math.floor(c.timestamp_seconds)}`}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.03] hover:bg-blue-500/15 border border-white/10 text-[11px] text-blue-300"
                    >
                      {c.meeting_title} @ {formatTimestamp(c.timestamp_seconds)} ({c.speaker_name})
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            askQuestion(input);
          }}
          className="flex gap-2 pt-4 border-t border-white/[0.08]"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask VINXA Copilot across meetings, projects, decisions, commitments, or risks..."
            className="flex-1 px-4 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <Button type="submit" loading={loading}>
            <Send className="w-4 h-4" /> Ask
          </Button>
        </form>
      </Card>
    </div>
  );
}
