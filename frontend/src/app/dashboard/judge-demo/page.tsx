"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  CheckCircle2,
  Eye,
  GitBranch,
  GitCompare,
  Mic,
  Radar,
  RefreshCw,
  Share2,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { apiRequest, Meeting } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card } from "@/components/ui/primitives";

export default function JudgeDemoPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [resetting, setResetting] = useState(false);
  const [creatingLive, setCreatingLive] = useState(false);

  const handleResetDemo = async () => {
    setResetting(true);
    try {
      await apiRequest("/api/demo/seed?reset=true", { method: "POST" });
      toast("Judge Demo Workspace reset cleanly!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Reset failed", "error");
    } finally {
      setResetting(false);
    }
  };

  const handleLaunchLiveStudio = async (mode: "demo" | "microphone") => {
    setCreatingLive(true);
    try {
      const m = await apiRequest<Meeting>("/api/meetings", {
        method: "POST",
        body: JSON.stringify({
          title: mode === "demo" ? "Judge Demo: Live Stream Simulation" : "Judge Live Mic Recording",
          description: mode === "demo" ? "Sample Demo Data WebSocket Stream" : "Real live microphone capture",
          recording_source: mode,
          template_type: "Sprint Planning",
          language: "en",
          consent_acknowledged: true,
        }),
      });
      router.push(`/dashboard/meetings/${m.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not launch studio", "error");
    } finally {
      setCreatingLive(false);
    }
  };

  const tenSteps = [
    {
      num: "01",
      title: "Live Transcription & Latency Telemetry",
      desc: "Stream audio or Demo Stream over WebSocket with <2s E2E latency HUD, duplicate prevention, and auto-reconnect.",
      icon: Mic,
      action: () => handleLaunchLiveStudio("demo"),
      actionLabel: "Open Live Demo Studio",
    },
    {
      num: "02",
      title: "Speaker Identification (Diarization)",
      desc: "Speakers labeled as Speaker 1 / Speaker 2 (clearly marked unverified estimates) with instant inline renaming.",
      icon: Users,
      href: "/dashboard/meetings",
      actionLabel: "Inspect Meeting Speakers",
    },
    {
      num: "03",
      title: "10-Section AI Summary & Follow-Ups",
      desc: "Validated JSON summary plus instant Follow-Up Email, Minutes, Client Summary, Project Update, and Slack drafts.",
      icon: Sparkles,
      href: "/dashboard/meetings",
      actionLabel: "View Meeting Summaries",
    },
    {
      num: "04",
      title: "PromiseGuard AI Commitments",
      desc: "Rahul's Dec 5 commitment and Vikram's overdue item tracked with history, reminders, and explicit verification gate.",
      icon: Target,
      href: "/dashboard/commitments",
      actionLabel: "Open PromiseGuard AI",
    },
    {
      num: "05",
      title: "Decision DNA & Change History",
      desc: "Meeting 1 approved Deadline: December 10 and Budget: ₹50,000 with full immutable approval audit log.",
      icon: GitBranch,
      href: "/dashboard/decisions",
      actionLabel: "Inspect Decision DNA",
    },
    {
      num: "06",
      title: "Contradiction Radar",
      desc: "Meeting 2 proposes December 15 (+5 days) & ₹75,000 (+₹25,000). Review side-by-side evidence before approving changes.",
      icon: Radar,
      href: "/dashboard/decisions",
      actionLabel: "Open Contradiction Radar",
    },
    {
      num: "07",
      title: "Meeting Comparison Engine",
      desc: "Compare Meeting 1 and Meeting 2 to inspect modified decisions, pending commitments, risks, and unresolved questions.",
      icon: GitCompare,
      href: "/dashboard/compare",
      actionLabel: "Compare Meeting 1 vs 2",
    },
    {
      num: "08",
      title: "Scoped AI Copilot (RAG)",
      desc: "Ask 'Did the project deadline change?' across meetings or projects with exact [Meeting @ MM:SS] citations.",
      icon: Bot,
      href: "/dashboard/copilot",
      actionLabel: "Ask AI Copilot",
    },
    {
      num: "09",
      title: "Evidence References & Audio Sync",
      desc: "Every decision, commitment, risk, and question links to its exact transcript segment ID, speaker ID, confidence, and audio timestamp.",
      icon: Eye,
      href: "/dashboard/decisions",
      actionLabel: "Inspect Evidence Viewer",
    },
    {
      num: "10",
      title: "Shareable Notes & System Health",
      desc: "Generate read-only expiring share links with PDF export, or check live subsystem health.",
      icon: Share2,
      href: "/dashboard/health",
      actionLabel: "View System Health",
    },
  ];

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="glass-card p-6 border-blue-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="amber">SAMPLE DEMO DATA</Badge>
            <Badge tone="emerald">LIVE RECORDING READY</Badge>
            <Badge tone="blue">10-Point Judge Walkthrough</Badge>
          </div>
          <h1 className="text-2xl font-bold text-white">VINXA AI — Judge Demo Mode</h1>
          <p className="text-sm text-slate-300">
            Preloaded Scenario: <strong>Meeting 1</strong> approves December 10 deadline &amp; ₹50,000 budget;{" "}
            <strong>Meeting 2</strong> proposes December 15 &amp; ₹75,000. Sample data is clearly labeled separately from real microphone/tab captures.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => handleLaunchLiveStudio("microphone")} loading={creatingLive}>
            <Mic className="w-4 h-4" /> Real Mic Test
          </Button>
          <Button variant="secondary" onClick={handleResetDemo} loading={resetting}>
            <RefreshCw className="w-4 h-4" /> Reset Demo
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {tenSteps.map((s) => {
          const Icon = s.icon;
          return (
            <Card key={s.num} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-blue-400">DEMO STEP {s.num}</span>
                  <Icon className="w-4 h-4 text-violet-400" />
                </div>
                <h2 className="text-base font-semibold text-white">{s.title}</h2>
                <p className="text-xs text-slate-400 leading-relaxed">{s.desc}</p>
              </div>
              {s.action ? (
                <Button size="sm" onClick={s.action} loading={creatingLive}>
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

      <Card className="p-4 flex items-center gap-3 text-xs text-slate-300">
        <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
        <span>
          Every sample record is tagged <code className="text-amber-300">is_demo=true</code>. Live recordings created via Microphone or Browser Tab capture are tagged <code className="text-emerald-300">is_demo=false</code>.
        </span>
      </Card>
    </div>
  );
}
