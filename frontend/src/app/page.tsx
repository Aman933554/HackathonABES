"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Bot,
  Brain,
  CheckCircle2,
  GitBranch,
  Lock,
  LogOut,
  Mic,
  Play,
  Share2,
  Sparkles,
  Target,
  Users,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/primitives";

export default function LandingPage() {
  const router = useRouter();
  const { demoLogin, user, logout } = useAuth();
  const { toast } = useToast();
  const [demoLoading, setDemoLoading] = useState(false);

  const handleExploreDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      toast("Entered VINXA AI Interactive Demo Workspace", "success");
      router.push("/dashboard/demo");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start demo", "error");
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080B14] text-slate-100 bg-vinxa-radial bg-grid-modern">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#080B14]/85 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-600/25">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-lg tracking-tight text-white">VINXA</span>
              <span className="ml-1 text-xs font-semibold text-blue-400">AI</span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300">
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How It Works
            </a>
            <a href="#features" className="hover:text-white transition-colors">
              Features
            </a>
            <a href="#security" className="hover:text-white transition-colors">
              Security
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            {user ? (
              <>
                <Link href="/dashboard">
                  <Button size="sm">
                    Open Dashboard <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </Link>
                <Link href="/signup">
                  <Button variant="secondary" size="sm">
                    Sign Up
                  </Button>
                </Link>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    logout();
                    toast("Logged out", "info");
                    router.push("/login");
                  }}
                >
                  <LogOut className="w-3.5 h-3.5" /> Logout
                </Button>
              </>
            ) : (
              <>
                <Link href="/login">
                  <Button variant="ghost" size="sm">
                    Sign In
                  </Button>
                </Link>
                <Link href="/signup">
                  <Button size="sm">Sign Up</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-16 text-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-medium mb-6"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Open a tab. Start talking. Turn conversations into intelligence.</span>
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.05 }}
          className="text-4xl sm:text-5xl font-bold tracking-tight max-w-3xl mx-auto leading-[1.12] gradient-text"
        >
          AI Meeting Recorder, Live Transcript &amp; Decision Memory
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="mt-5 text-base sm:text-lg text-slate-400 max-w-2xl mx-auto"
        >
          Host live meetings, invite teammates with one link, detect speakers in real time,
          generate structured AI summaries, and track every decision &amp; action item automatically.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.15 }}
          className="mt-8 flex flex-wrap items-center justify-center gap-4"
        >
          <Link href={user ? "/dashboard/meetings" : "/signup"}>
            <Button size="lg">
              <Mic className="w-4 h-4" />
              {user ? "Open Meeting Studio" : "Start Free Meeting"}
            </Button>
          </Link>
          <Button
            variant="secondary"
            size="lg"
            loading={demoLoading}
            onClick={handleExploreDemo}
          >
            <Play className="w-4 h-4 text-blue-400" />
            Try Interactive Demo
          </Button>
        </motion.div>
      </section>

      {/* 4-Step Visual Workflow */}
      <section id="how-it-works" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 border-t border-white/[0.06]">
        <div className="text-center max-w-xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">How VINXA AI Works</h2>
          <p className="text-sm text-slate-400 mt-2">
            Four simple steps from live conversation to verified team execution.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              step: "01",
              title: "Start & Invite",
              desc: "Start a meeting from your browser, share the join link, and capture mic or tab audio.",
            },
            {
              step: "02",
              title: "Live Voice & Transcript",
              desc: "See who is speaking with live voice detection and speaker-labeled transcripts.",
            },
            {
              step: "03",
              title: "AI Summary & Tasks",
              desc: "Generate a 10-section report with decisions, deadlines, risks, and action items.",
            },
            {
              step: "04",
              title: "Ask AI & Share",
              desc: "Search past meetings with AI Copilot, share read-only notes, or send follow-up emails.",
            },
          ].map((item) => (
            <div key={item.step} className="glass-card p-5">
              <span className="text-2xl font-bold font-mono text-blue-400/70">{item.step}</span>
              <h3 className="text-base font-semibold text-white mt-2">{item.title}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Core Useful Features */}
      <section id="features" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 border-t border-white/[0.06]">
        <div className="text-center max-w-xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">Everything You Need in One Platform</h2>
          <p className="text-sm text-slate-400 mt-2">
            Built for real meetings — no filler, just actionable meeting intelligence.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: <Mic className="w-5 h-5 text-blue-400" />,
              title: "Mic & Browser Tab Recording",
              desc: "Record your microphone or shared Chrome/Edge tab audio with waveform, pause/resume, and consent notice.",
            },
            {
              icon: <Users className="w-5 h-5 text-cyan-400" />,
              title: "Multi-Person Voice & Rooms",
              desc: "Invite teammates via link, see live speaking indicators on each participant tile, and chat in-room.",
            },
            {
              icon: <Sparkles className="w-5 h-5 text-violet-400" />,
              title: "10-Section AI Summary",
              desc: "Automatically extract executive summary, decisions, action items, deadlines, questions, and risks.",
            },
            {
              icon: <GitBranch className="w-5 h-5 text-amber-400" />,
              title: "Decision & Conflict Tracking",
              desc: "Track decisions across meetings and catch conflicting budget or deadline changes automatically.",
            },
            {
              icon: <Target className="w-5 h-5 text-emerald-400" />,
              title: "Task & Follow-Up Center",
              desc: "Manage extracted tasks by status and priority, and send reviewed follow-up emails with approval.",
            },
            {
              icon: <Bot className="w-5 h-5 text-blue-400" />,
              title: "AI Copilot & Shareable Notes",
              desc: "Ask questions grounded in meeting transcripts with timestamps, or publish a private read-only share link.",
            },
          ].map((feat) => (
            <div key={feat.title} className="glass-card p-5 hover:border-blue-500/30 transition-colors">
              <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center mb-3">
                {feat.icon}
              </div>
              <h3 className="text-base font-semibold text-white">{feat.title}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{feat.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Security & Privacy */}
      <section id="security" className="max-w-6xl mx-auto px-4 sm:px-6 py-14 border-t border-white/[0.06]">
        <div className="glass-card p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-2 gap-6 items-center border-blue-500/20">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-2">
              <Lock className="w-4 h-4" /> Security &amp; Privacy
            </div>
            <h2 className="text-2xl font-bold text-white">Your Meetings Stay Private</h2>
            <p className="text-sm text-slate-400 mt-2 leading-relaxed">
              Workspace-isolated data, real email OTP verification, explicit recording consent,
              and revocable public share links.
            </p>
          </div>
          <ul className="space-y-2.5 text-xs sm:text-sm text-slate-300">
            {[
              "Explicit recording consent before microphone or tab capture starts",
              "All AI & speech API keys stay strictly on the backend server",
              "Revocable public share links with optional transcript visibility",
              "Human approval required before sending follow-up emails",
            ].map((point) => (
              <li key={point} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/[0.08] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-blue-400" />
            <span className="font-semibold text-white">VINXA AI</span>
            <span>— AI Meeting Intelligence Platform</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/login" className="hover:text-white">Sign In</Link>
            <Link href="/signup" className="hover:text-white">Create Account</Link>
            <button onClick={handleExploreDemo} className="hover:text-white inline-flex items-center gap-1">
              <Share2 className="w-3 h-3" /> Demo Workspace
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
