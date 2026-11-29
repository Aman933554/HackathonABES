"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Bot,
  Brain,
  CheckCircle2,
  GitBranch,
  Lock,
  Mic,
  Play,
  Radar,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Zap,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/primitives";

export default function LandingPage() {
  const router = useRouter();
  const { demoLogin, user } = useAuth();
  const { toast } = useToast();
  const [demoLoading, setDemoLoading] = useState(false);

  const handleExploreDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      toast("Entered VINXA AI Hackathon Demo Workspace", "success");
      router.push("/dashboard/demo");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start demo", "error");
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070A12] text-slate-100 bg-vinxa-radial bg-grid-modern">
      {/* 1. Navigation */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#080B14]/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-600/30">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-lg tracking-tight text-white">VINXA</span>
              <span className="ml-1 text-xs font-semibold text-blue-400">AI</span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-8 text-sm text-slate-300">
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How It Works
            </a>
            <a href="#security" className="hover:text-white transition-colors">
              Security
            </a>
            <a href="#pricing" className="hover:text-white transition-colors">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {user ? (
              <Link href="/dashboard">
                <Button size="sm">Open Dashboard</Button>
              </Link>
            ) : (
              <>
                <Link href="/login">
                  <Button variant="ghost" size="sm">
                    Sign In
                  </Button>
                </Link>
                <Link href="/signup">
                  <Button size="sm">Get Started</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 2. Hero Section */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-16 pb-20 text-center">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-medium mb-6"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Don&apos;t Just Record Meetings. Remember Every Decision. Track Every Promise.</span>
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.05 }}
          className="text-4xl sm:text-6xl font-bold tracking-tight max-w-4xl mx-auto leading-[1.1] gradient-text"
        >
          Your Meetings Have a Memory. Now They Have Intelligence.
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="mt-6 text-lg sm:text-xl text-slate-400 max-w-2xl mx-auto"
        >
          Turn conversations into decisions, commitments, and measurable outcomes with
          AI-powered meeting intelligence.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="mt-8 flex flex-wrap items-center justify-center gap-4"
        >
          <Link href={user ? "/dashboard/meetings" : "/signup"}>
            <Button size="lg">
              <Mic className="w-4 h-4" />
              Start Recording
            </Button>
          </Link>
          <Button
            variant="secondary"
            size="lg"
            loading={demoLoading}
            onClick={handleExploreDemo}
          >
            <Play className="w-4 h-4 text-blue-400" />
            Explore Demo
          </Button>
          <Link href="/dashboard/judge-demo">
            <Button variant="outline" size="lg">
              <Sparkles className="w-4 h-4 text-violet-400" />
              Judge Walkthrough
            </Button>
          </Link>
        </motion.div>

        {/* 3. Animated Product Dashboard Preview */}
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65, delay: 0.2 }}
          className="mt-14 glass-card p-4 sm:p-6 text-left border-blue-500/20"
        >
          <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/[0.08]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              <span className="ml-2 text-xs font-mono text-slate-400">
                vinxa.ai/studio • Autonomous Decision Memory Active
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              Live Intelligence
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Live Transcript Preview */}
            <div className="glass-panel p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-blue-400" />
                  Live Diarized Transcript
                </span>
                <span className="font-mono">00:36</span>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.06]">
                  <span className="text-blue-400 font-semibold">Ananya (PM)</span>{" "}
                  <span className="font-mono text-slate-500">00:44</span>
                  <p className="text-slate-300 mt-1">
                    &ldquo;Let&apos;s officially approve the project deadline as December 10 and budget at ₹50,000.&rdquo;
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-violet-500/10 border border-violet-500/25">
                  <span className="text-violet-300 font-semibold">Rahul (Frontend)</span>{" "}
                  <span className="font-mono text-slate-500">01:12</span>
                  <p className="text-slate-200 mt-1">
                    &ldquo;I will complete the frontend login page and studio UI by December 5.&rdquo;
                  </p>
                </div>
              </div>
            </div>

            {/* Contradiction Radar Preview */}
            <div className="glass-panel p-4 space-y-3 border-amber-500/30">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                  <Radar className="w-3.5 h-3.5" />
                  Contradiction Radar
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-semibold">
                  CONFLICT DETECTED
                </span>
              </div>
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Previous Approved:</span>
                  <span className="font-semibold text-emerald-300">₹50,000 (Meeting 1)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">New Proposal:</span>
                  <span className="font-semibold text-amber-300">₹75,000 (Meeting 2)</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-white/10">
                  <span className="text-slate-400">Variance:</span>
                  <span className="font-bold text-rose-300">+₹25,000</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Approved baseline protected until explicitly accepted by owner.
              </p>
            </div>

            {/* PromiseGuard & Copilot Preview */}
            <div className="glass-panel p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-emerald-400" />
                  PromiseGuard & Copilot
                </span>
                <span className="text-blue-400 text-[11px]">RAG Grounded</span>
              </div>
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">Rahul</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                    Pending Verification
                  </span>
                </div>
                <p className="text-slate-200">Complete frontend UI • Due December 5</p>
              </div>
              <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-xs">
                <span className="text-blue-300 font-semibold flex items-center gap-1">
                  <Bot className="w-3.5 h-3.5" /> Copilot Answer
                </span>
                <p className="text-slate-300 mt-1">
                  Meeting 1 approved Dec 10; Meeting 2 proposed Dec 15 (+5 days) [Meeting 2 @ 00:36].
                </p>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* 4. Core Features */}
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 border-t border-white/[0.06]">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold text-white">Six Engines of Organizational Memory</h2>
          <p className="text-slate-400 mt-3">
            Built for teams that refuse to lose decisions, promises, and context across meetings.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            {
              icon: <Mic className="w-5 h-5 text-blue-400" />,
              title: "Real-Time Transcription",
              desc: "Stream microphone or browser tab audio over WebSockets with speaker diarization and English/Hindi/Hinglish support.",
            },
            {
              icon: <Sparkles className="w-5 h-5 text-violet-400" />,
              title: "AI Meeting Summaries",
              desc: "Validated 10-section structured summaries with executive takeaways, action items, deadlines, and risk analysis.",
            },
            {
              icon: <GitBranch className="w-5 h-5 text-cyan-400" />,
              title: "Decision DNA & Contradiction Radar",
              desc: "Track every decision across meetings, visualize changes on a timeline, and automatically flag conflicting proposals.",
            },
            {
              icon: <Target className="w-5 h-5 text-emerald-400" />,
              title: "PromiseGuard AI",
              desc: "Automatically detect commitments, assign owners and deadlines, and require explicit verification before completion.",
            },
            {
              icon: <Brain className="w-5 h-5 text-amber-400" />,
              title: "Cross-Meeting Memory & Graph",
              desc: "Explore an interactive Knowledge Graph connecting people, meetings, decisions, commitments, tasks, and risks.",
            },
            {
              icon: <Bot className="w-5 h-5 text-blue-400" />,
              title: "RAG AI Meeting Copilot",
              desc: "Ask questions across all meetings with pgvector semantic search and exact meeting + timestamp citations.",
            },
          ].map((feat) => (
            <div key={feat.title} className="glass-card p-6 hover:border-blue-500/30 transition-colors">
              <div className="w-10 h-10 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center mb-4">
                {feat.icon}
              </div>
              <h3 className="text-lg font-semibold text-white">{feat.title}</h3>
              <p className="text-sm text-slate-400 mt-2 leading-relaxed">{feat.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 5. How It Works */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 border-t border-white/[0.06]">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold text-white">How VINXA AI Works</h2>
          <p className="text-slate-400 mt-3">Four stages from live conversation to verified execution.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { step: "01", title: "Record", desc: "Capture mic or browser tab audio with explicit user consent and real-time waveform telemetry." },
            { step: "02", title: "Understand", desc: "Generate validated 10-part AI summaries, extract commitments, risks, and unresolved questions." },
            { step: "03", title: "Remember", desc: "Index transcript embeddings into cross-meeting memory, Decision DNA, and Contradiction Radar." },
            { step: "04", title: "Execute", desc: "Approve tasks, verify promises, sync to Jira/Notion/Slack, and share read-only meeting notes." },
          ].map((item) => (
            <div key={item.step} className="glass-card p-6 relative overflow-hidden">
              <span className="text-4xl font-bold font-mono text-blue-500/20">{item.step}</span>
              <h3 className="text-xl font-semibold text-white mt-2">{item.title}</h3>
              <p className="text-sm text-slate-400 mt-2">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 6. Use Cases */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-20 border-t border-white/[0.06]">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold text-white">Built for High-Velocity Teams</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { icon: <Zap className="w-5 h-5 text-blue-400" />, title: "Startups", desc: "Keep founders and engineers aligned on shifting deadlines, budgets, and customer commitments." },
            { icon: <Activity className="w-5 h-5 text-violet-400" />, title: "Developers", desc: "Convert architecture reviews into tracked Jira/Azure DevOps tasks and catch API blockers early." },
            { icon: <Users className="w-5 h-5 text-emerald-400" />, title: "Students", desc: "Turn hackathon standups and project team calls into searchable notes and clear deliverables." },
            { icon: <ShieldCheck className="w-5 h-5 text-amber-400" />, title: "Enterprises", desc: "Audit decision lineage across departments with Row Level Security and zero silent overwrites." },
          ].map((uc) => (
            <div key={uc.title} className="glass-card p-6">
              <div className="mb-3">{uc.icon}</div>
              <h3 className="text-base font-semibold text-white">{uc.title}</h3>
              <p className="text-sm text-slate-400 mt-2">{uc.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 7. Security & Privacy */}
      <section id="security" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 border-t border-white/[0.06]">
        <div className="glass-card p-8 sm:p-10 grid grid-cols-1 lg:grid-cols-2 gap-8 items-center border-blue-500/20">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-3">
              <Lock className="w-4 h-4" /> Security & Privacy First
            </div>
            <h2 className="text-3xl font-bold text-white">Your Conversations Stay Strictly Private</h2>
            <p className="text-slate-400 mt-3 leading-relaxed">
              Every workspace is protected by PostgreSQL Row Level Security (RLS), authenticated
              WebSocket handshakes, and explicit user-triggered recording consent.
            </p>
          </div>
          <ul className="space-y-3 text-sm text-slate-300">
            {[
              "Explicit recording consent notice before microphone or tab capture starts",
              "Zero API secrets exposed in frontend client bundles",
              "Workspace-isolated Row Level Security across all 18 database tables",
              "Configurable share-link expiration and instant revocation",
              "Transparent distinction between AI-predicted risks and verified facts",
            ].map((point) => (
              <li key={point} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Why VINXA AI > Google Meet */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="text-center mb-10">
          <span className="text-xs font-semibold uppercase tracking-widest text-blue-400">
            Beyond Video Calls
          </span>
          <h2 className="text-3xl sm:text-4xl font-bold text-white mt-2">
            Why Teams Upgrade from Google Meet to VINXA AI
          </h2>
          <p className="text-slate-400 text-sm mt-2 max-w-2xl mx-auto">
            Google Meet ends when you hang up. VINXA AI remembers every decision, guards every promise, and catches conflicts across weeks.
          </p>
        </div>

        <div className="glass-card overflow-hidden border-blue-500/20">
          <div className="grid grid-cols-3 bg-white/[0.03] border-b border-white/[0.08] px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Capability</span>
            <span>Standard Google Meet</span>
            <span className="text-blue-300">VINXA AI Studio</span>
          </div>
          {[
            ["Live Video, Mic, Screen Share & Captions", "Yes", "Yes + Live AI Signal Detection"],
            ["Cross-Meeting Decision Memory & Approval", "None — lost after call", "Decision DNA + Audit History + Ambiguity Guard"],
            ["Contradiction Radar (Budget / Deadline Drift)", "Manual human memory", "Automatic conflict alert with proof from both calls"],
            ["Commitment Accountability (PromiseGuard)", "None", "Owner tracking + Verification Gate before completion"],
            ["Multi-Meeting Diff & Scoped AI Copilot", "None", "Side-by-side comparison + timestamped RAG answers"],
          ].map(([cap, gm, vx]) => (
            <div
              key={cap}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 px-5 py-3.5 border-b border-white/[0.06] last:border-none text-xs sm:text-sm items-center"
            >
              <span className="font-medium text-white">{cap}</span>
              <span className="text-slate-400">{gm}</span>
              <span className="text-emerald-300 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                {vx}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 8. Pricing Plans */}
      <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 py-20 border-t border-white/[0.06]">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold text-white">Simple, Transparent Pricing</h2>
          <p className="text-slate-400 mt-2">Start free or scale autonomous meeting intelligence across your org.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              name: "Free",
              price: "$0",
              desc: "For students, solo builders, and hackathon teams.",
              features: ["Live Mic & Tab Recording", "Demo Workspace Access", "AI Summaries & Highlights", "Up to 10 meetings / month"],
              cta: "Start Free",
              highlighted: false,
            },
            {
              name: "Pro",
              price: "$19",
              desc: "For founders, PMs, and fast-moving developers.",
              features: ["Unlimited Meetings", "Decision DNA & Contradiction Radar", "PromiseGuard AI & Copilot RAG", "PDF & Shareable Notes Export"],
              cta: "Get Started Pro",
              highlighted: true,
            },
            {
              name: "Team",
              price: "$49",
              desc: "For engineering & corporate teams.",
              features: ["Multi-workspace RLS Isolation", "Jira, Azure DevOps, Notion & Slack", "Knowledge Graph & Analytics", "Custom Retention & Priority SLA"],
              cta: "Launch Team Workspace",
              highlighted: false,
            },
          ].map((plan) => (
            <div
              key={plan.name}
              className={`glass-card p-7 flex flex-col justify-between ${
                plan.highlighted ? "border-blue-500/50 ring-1 ring-blue-500/30" : ""
              }`}
            >
              <div>
                <h3 className="text-lg font-semibold text-white">{plan.name}</h3>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-4xl font-bold text-white">{plan.price}</span>
                  <span className="text-sm text-slate-400">/month</span>
                </div>
                <p className="text-sm text-slate-400 mt-2">{plan.desc}</p>
                <ul className="mt-6 space-y-2.5 text-sm text-slate-300">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link href="/signup" className="mt-8 block">
                <Button variant={plan.highlighted ? "primary" : "secondary"} className="w-full">
                  {plan.cta}
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* 9. Footer */}
      <footer className="border-t border-white/[0.08] py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-400">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-blue-400" />
            <span className="font-semibold text-white">VINXA AI</span>
            <span>— Autonomous Meeting Intelligence Platform</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/login" className="hover:text-white">Sign In</Link>
            <Link href="/signup" className="hover:text-white">Get Started</Link>
            <button onClick={handleExploreDemo} className="hover:text-white">Explore Demo</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
