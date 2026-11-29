"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  CheckCircle2,
  GitBranch,
  Mic,
  Radar,
  RefreshCw,
  Share2,
  Sparkles,
  Target,
} from "lucide-react";
import { apiRequest, Meeting } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card } from "@/components/ui/primitives";

export default function HackathonDemoPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [resetting, setResetting] = useState(false);
  const [creatingLive, setCreatingLive] = useState(false);

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await apiRequest("/api/demo/seed?reset=true", { method: "POST" });
      toast("Hackathon Demo Workspace reset cleanly!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Reset failed", "error");
    } finally {
      setResetting(false);
    }
  };

  const handleLaunchLiveDemoStudio = async () => {
    setCreatingLive(true);
    try {
      const m = await apiRequest<Meeting>("/api/meetings", {
        method: "POST",
        body: JSON.stringify({
          title: "Live Demo: Sprint Scope & Deadline Check",
          description: "Guided interactive demo session with WebSocket streaming.",
          recording_source: "demo",
          language: "en",
          consent_acknowledged: true,
        }),
      });
      router.push(`/dashboard/meetings/${m.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not launch demo studio", "error");
    } finally {
      setCreatingLive(false);
    }
  };

  const steps = [
    {
      num: "01",
      title: "Real-Time Transcription & Speaker Diarization",
      desc: "Open Live Meeting Studio and run 'Demo Mtg 1' or 'Demo Mtg 2' over WebSockets (or record live via Chrome Mic / Tab Audio) with partial + final diarized utterances and speaker renaming.",
      icon: Mic,
      actionLabel: "Launch Live Demo Studio",
      onClick: handleLaunchLiveDemoStudio,
    },
    {
      num: "02",
      title: "Automatic 10-Section AI Summary",
      desc: "When recording stops, VINXA AI produces a validated 10-section structured summary including executive summary, decisions, action items, deadlines, questions, and risks.",
      icon: Sparkles,
      href: "/dashboard/meetings",
      actionLabel: "Inspect Preloaded Meetings",
    },
    {
      num: "03",
      title: "PromiseGuard AI Commitment Extraction",
      desc: "See Rahul's extracted commitment ('Complete frontend by December 5') and Vikram's overdue commitment. Explicit confirmation is enforced before completion.",
      icon: Target,
      href: "/dashboard/commitments",
      actionLabel: "Open PromiseGuard AI",
    },
    {
      num: "04",
      title: "Decision DNA Timeline & Contradiction Radar",
      desc: "Meeting 1 approved Deadline: December 10 & Budget: ₹50,000. Meeting 2 proposed December 15 (+5 days) & ₹75,000 (+₹25,000). Resolve conflicts without silent overwrites.",
      icon: Radar,
      href: "/dashboard/decisions",
      actionLabel: "Open Contradiction Radar",
    },
    {
      num: "05",
      title: "RAG AI Copilot Across Both Meetings",
      desc: "Ask 'Did the project deadline change?' or 'What did we decide about the budget?' and inspect grounded answers with [Meeting @ Timestamp] citations.",
      icon: Bot,
      href: "/dashboard/copilot",
      actionLabel: "Ask AI Copilot",
    },
    {
      num: "06",
      title: "Decision Knowledge Graph & Shareable Notes",
      desc: "Explore the visual entity graph or generate a read-only shareable meeting notes link with PDF export.",
      icon: Share2,
      href: "/dashboard/graph",
      actionLabel: "Open Knowledge Graph",
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="glass-card p-6 border-blue-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Badge tone="amber">Clearly Labeled Demo Mode</Badge>
            <Badge tone="blue">Zero API Keys Required</Badge>
          </div>
          <h1 className="text-2xl font-bold text-white">VINXA AI — Guided Hackathon Demo Experience</h1>
          <p className="text-sm text-slate-300">
            Walk through the complete <strong>Meeting 1 (Dec 10 / ₹50,000)</strong> →{" "}
            <strong>Meeting 2 (Dec 15 / ₹75,000)</strong> cross-meeting intelligence scenario.
          </p>
        </div>

        <Button variant="secondary" onClick={handleResetDemo} loading={resetting}>
          <RefreshCw className="w-4 h-4" /> Reset Demo Data
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {steps.map((s) => {
          const Icon = s.icon;
          return (
            <Card key={s.num} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-blue-400">STEP {s.num}</span>
                  <Icon className="w-4 h-4 text-violet-400" />
                </div>
                <h2 className="text-base font-semibold text-white">{s.title}</h2>
                <p className="text-xs text-slate-400 leading-relaxed">{s.desc}</p>
              </div>

              {s.onClick ? (
                <Button size="sm" onClick={s.onClick} loading={creatingLive}>
                  {s.actionLabel}
                </Button>
              ) : (
                <Link href={s.href || "/dashboard"}>
                  <Button size="sm" variant="secondary" className="w-full">
                    {s.actionLabel}
                  </Button>
                </Link>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="p-5 flex items-center gap-3 text-xs text-slate-300">
        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
        <span>
          Want to test with real live speech & GPT-4o? Add <code className="text-blue-300">DEEPGRAM_API_KEY</code> and{" "}
          <code className="text-blue-300">OPENAI_API_KEY</code> to <code className="text-blue-300">.env</code> and restart the backend — the provider abstraction switches automatically.
        </span>
      </Card>
    </div>
  );
}
