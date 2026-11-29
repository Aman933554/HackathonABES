"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bot,
  Command,
  GitBranch,
  GitCompare,
  Layers,
  LayoutDashboard,
  Mic,
  Network,
  Plug,
  Search,
  Sparkles,
  Target,
  Video,
  X,
} from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { cn } from "@/lib/utils";

interface CommandItem {
  id: string;
  label: string;
  subtitle?: string;
  group: "Actions" | "Navigate" | "Meetings" | "Decisions" | "Commitments";
  icon: React.ReactNode;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [searchResults, setSearchResults] = useState<{
    meetings: Array<{ id: string; title: string; status: string }>;
    decisions: Array<{ id: string; title: string; value: string; meeting_id: string }>;
    commitments: Array<{ id: string; task: string; owner: string }>;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSearchResults(null);
      setSelectedIdx(0);
      return;
    }
    const q = query.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<typeof searchResults>(`/api/search?q=${encodeURIComponent(q)}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [query, open]);

  const items = useMemo<CommandItem[]>(() => {
    const go = (href: string) => () => {
      onClose();
      router.push(href);
    };

    const actions: CommandItem[] = [
      {
        id: "act-new-rec",
        label: "Start New Live Recording",
        subtitle: "Open Live Meeting Studio with real-time latency HUD",
        group: "Actions",
        icon: <Mic className="w-4 h-4 text-blue-400" />,
        onSelect: go("/dashboard/meetings?new=1"),
      },
      {
        id: "act-judge",
        label: "Launch Judge Demo Mode",
        subtitle: "10-step guided hackathon walkthrough",
        group: "Actions",
        icon: <Sparkles className="w-4 h-4 text-violet-400" />,
        onSelect: go("/dashboard/judge-demo"),
      },
      {
        id: "act-deadlines",
        label: "Scan Overdue Commitments",
        subtitle: "Run PromiseGuard deadline check & send reminders",
        group: "Actions",
        icon: <Target className="w-4 h-4 text-amber-400" />,
        onSelect: async () => {
          onClose();
          try {
            const res = await apiRequest<{ overdue_count: number }>("/api/commitments/check-deadlines", {
              method: "POST",
            });
            toast(`Checked deadlines: ${res.overdue_count} overdue commitment(s) flagged.`, "info");
            router.push("/dashboard/commitments");
          } catch {
            router.push("/dashboard/commitments");
          }
        },
      },
    ];

    const nav: CommandItem[] = [
      { id: "nav-ov", label: "Overview", group: "Navigate", icon: <LayoutDashboard className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard") },
      { id: "nav-mt", label: "Meetings & Studio", group: "Navigate", icon: <Video className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/meetings") },
      { id: "nav-cmp", label: "Compare Meetings", group: "Navigate", icon: <GitCompare className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/compare") },
      { id: "nav-dec", label: "Decision DNA & Radar", group: "Navigate", icon: <GitBranch className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/decisions") },
      { id: "nav-com", label: "PromiseGuard & Tasks", group: "Navigate", icon: <Target className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/commitments") },
      { id: "nav-int", label: "Questions & Risks", group: "Navigate", icon: <AlertTriangle className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/intelligence") },
      { id: "nav-cop", label: "AI Copilot", group: "Navigate", icon: <Bot className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/copilot") },
      { id: "nav-grp", label: "Knowledge Graph", group: "Navigate", icon: <Network className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/graph") },
      { id: "nav-ana", label: "Analytics", group: "Navigate", icon: <BarChart3 className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/analytics") },
      { id: "nav-ws", label: "Workspaces & Team", group: "Navigate", icon: <Layers className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/workspaces") },
      { id: "nav-cfg", label: "Integrations & Settings", group: "Navigate", icon: <Plug className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/integrations") },
      { id: "nav-hl", label: "System Health", group: "Navigate", icon: <Activity className="w-4 h-4 text-slate-400" />, onSelect: go("/dashboard/health") },
    ];

    const q = query.trim().toLowerCase();
    const filteredBase = [...actions, ...nav].filter(
      (i) => !q || i.label.toLowerCase().includes(q) || (i.subtitle || "").toLowerCase().includes(q)
    );

    const dynamic: CommandItem[] = [];
    if (searchResults) {
      for (const m of searchResults.meetings) {
        dynamic.push({
          id: `m-${m.id}`,
          label: m.title,
          subtitle: `Meeting • ${m.status}`,
          group: "Meetings",
          icon: <Video className="w-4 h-4 text-blue-400" />,
          onSelect: go(`/dashboard/meetings/${m.id}`),
        });
      }
      for (const d of searchResults.decisions) {
        dynamic.push({
          id: `d-${d.id}`,
          label: d.title,
          subtitle: `Decision • ${d.value}`,
          group: "Decisions",
          icon: <GitBranch className="w-4 h-4 text-violet-400" />,
          onSelect: go(`/dashboard/decisions`),
        });
      }
      for (const c of searchResults.commitments) {
        dynamic.push({
          id: `c-${c.id}`,
          label: c.task,
          subtitle: `Commitment • Owner: ${c.owner}`,
          group: "Commitments",
          icon: <Target className="w-4 h-4 text-emerald-400" />,
          onSelect: go(`/dashboard/commitments`),
        });
      }
    }

    return [...dynamic, ...filteredBase];
  }, [query, searchResults, onClose, router, toast]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [items.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => (items.length ? (i + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
      } else if (e.key === "Enter" && items[selectedIdx]) {
        e.preventDefault();
        items[selectedIdx].onSelect();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, items, selectedIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-[12vh] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#0B101E]/95 border border-white/15 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-blue-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, page, meeting, decision, or commitment..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-8">No matching commands or records.</p>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                onClick={item.onSelect}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={cn(
                  "w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors",
                  idx === selectedIdx
                    ? "bg-blue-600/20 border border-blue-500/30 text-white"
                    : "border border-transparent text-slate-300 hover:bg-white/[0.04]"
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0">
                    {item.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{item.label}</div>
                    {item.subtitle && (
                      <div className="text-[11px] text-slate-400 truncate">{item.subtitle}</div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">
                    {item.group}
                  </span>
                  {idx === selectedIdx && <ArrowRight className="w-3.5 h-3.5 text-blue-400" />}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-white/[0.08] bg-white/[0.02] flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
            <span>Esc Close</span>
          </div>
          <span className="flex items-center gap-1 text-slate-400">
            <Command className="w-3 h-3" />K
          </span>
        </div>
      </div>
    </div>
  );
}
