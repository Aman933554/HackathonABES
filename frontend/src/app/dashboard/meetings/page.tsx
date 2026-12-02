"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  Download,
  Edit3,
  Mic,
  Monitor,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  Video,
} from "lucide-react";
import { apiRequest, Meeting, Project } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, ConfirmDialog, EmptyState, Skeleton } from "@/components/ui/primitives";
import { formatDuration } from "@/lib/utils";

function MeetingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [participantFilter, setParticipantFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");

  // Create modal
  const [createOpen, setCreateOpen] = useState(searchParams.get("new") === "1");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newProjectId, setNewProjectId] = useState("");
  const [newTemplate, setNewTemplate] = useState("Team Meeting");
  const [newSource, setNewSource] = useState<"microphone" | "browser_tab" | "demo">("microphone");
  const [newLanguage, setNewLanguage] = useState("auto");
  const [consentChecked, setConsentChecked] = useState(true);
  const [creating, setCreating] = useState(false);
  const [instantStarting, setInstantStarting] = useState(false);

  // Rename & Delete
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Meeting | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (projectFilter) params.set("project_id", projectFilter);
      if (participantFilter.trim()) params.set("participant", participantFilter.trim());
      if (dateFrom) params.set("date_from", dateFrom);
      const [mList, pList] = await Promise.all([
        apiRequest<Meeting[]>(`/api/meetings?${params.toString()}`),
        apiRequest<Project[]>("/api/projects"),
      ]);
      setMeetings(mList);
      setProjects(pList);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load meetings", "error");
    } finally {
      setLoading(false);
    }
  }, [search, projectFilter, participantFilter, dateFrom, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    if (!consentChecked) {
      toast("Please acknowledge the recording consent policy before creating a live session.", "error");
      return;
    }
    setCreating(true);
    try {
      const created = await apiRequest<Meeting>("/api/meetings", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim(),
          project_id: newProjectId || null,
          recording_source: newSource,
          template_type: newTemplate,
          language: newLanguage,
          summary_language: newLanguage === "auto" ? "en" : newLanguage,
          consent_acknowledged: true,
        }),
      });
      toast("Meeting created! Starting Live Studio...", "success");
      setCreateOpen(false);
      router.push(`/dashboard/meetings/${created.id}?autostart=1`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create meeting", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleInstantStart = async () => {
    setInstantStarting(true);
    try {
      const nowLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const created = await apiRequest<Meeting>("/api/meetings", {
        method: "POST",
        body: JSON.stringify({
          title: `Live Meeting (${nowLabel})`,
          description: "Instant live recording session",
          recording_source: "microphone",
          template_type: "Team Meeting",
          language: "auto",
          summary_language: "en",
          consent_acknowledged: true,
        }),
      });
      toast("Starting live meeting...", "success");
      router.push(`/dashboard/meetings/${created.id}?autostart=1`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start meeting", "error");
    } finally {
      setInstantStarting(false);
    }
  };

  const handleRename = async (id: string) => {
    if (!renameValue.trim()) return;
    try {
      await apiRequest(`/api/meetings/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ title: renameValue.trim() }),
      });
      setRenamingId(null);
      toast("Meeting renamed", "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Rename failed", "error");
    }
  };

  const handleArchive = async (id: string) => {
    try {
      await apiRequest(`/api/meetings/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "archived" }),
      });
      toast("Meeting archived", "info");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Archive failed", "error");
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/meetings/${deleteTarget.id}`, { method: "DELETE" });
      toast("Meeting permanently deleted", "info");
      setDeleteTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Delete failed", "error");
    }
  };

  const handleExport = async (meetingId: string) => {
    try {
      const res = await apiRequest<{ filename: string; content: string }>(
        `/api/meetings/${meetingId}/export?format=markdown`
      );
      const blob = new Blob([res.content], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Export failed", "error");
    }
  };

  const handleCopyInvite = async (meetingId: string) => {
    try {
      const res = await apiRequest<{ join_token?: string; join_url: string }>(`/api/meetings/${meetingId}/invite-link`, {
        method: "POST",
      });
      const shareUrl =
        res.join_token && typeof window !== "undefined"
          ? `${window.location.origin}/meet/${res.join_token}`
          : res.join_url;
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
      toast(`Invite link copied: ${shareUrl}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not copy invite link", "error");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Meetings & Live Studio</h1>
          <p className="text-sm text-slate-400">
            Create, search, filter, record, analyze, export, and share your meetings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button onClick={handleInstantStart} loading={instantStarting}>
            <Mic className="w-4 h-4" /> Start Meeting Now
          </Button>
          <Button variant="secondary" onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Custom Meeting
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search meeting title..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
          />
        </div>
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-200"
        >
          <option value="" className="bg-[#0B101E]">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id} className="bg-[#0B101E]">
              {p.name}
            </option>
          ))}
        </select>
        <input
          value={participantFilter}
          onChange={(e) => setParticipantFilter(e.target.value)}
          placeholder="Filter by participant (e.g. Rahul)"
          className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
        />
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-200"
        />
      </Card>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : meetings.length === 0 ? (
        <EmptyState
          icon={<Video className="w-6 h-6" />}
          title="No meetings match your filters"
          description="Create a new live recording studio session or clear filters."
          action={<Button onClick={() => setCreateOpen(true)}>Create Meeting</Button>}
        />
      ) : (
        <div className="space-y-3">
          {meetings.map((m) => (
            <Card key={m.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 flex-1 min-w-0">
                {renamingId === m.id ? (
                  <div className="flex items-center gap-2">
                    <input
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 border border-blue-500 text-sm text-white flex-1"
                    />
                    <Button size="sm" onClick={() => handleRename(m.id)}>Save</Button>
                    <Button size="sm" variant="ghost" onClick={() => setRenamingId(null)}>Cancel</Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/dashboard/meetings/${m.id}`} className="text-base font-semibold text-white hover:text-blue-400 truncate">
                      {m.title}
                    </Link>
                    <Badge tone={m.status === "completed" ? "emerald" : m.status === "recording" ? "rose" : "blue"}>
                      {m.status}
                    </Badge>
                    {m.template_type && <Badge tone="violet">{m.template_type}</Badge>}
                    {m.is_demo && <Badge tone="amber">Demo Data</Badge>}
                  </div>
                )}
                <p className="text-xs text-slate-400 line-clamp-1">{m.description || "No description provided."}</p>
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 font-mono">
                  <span>Source: {m.recording_source}</span>
                  <span>Lang: {m.language}</span>
                  <span>Duration: {formatDuration(m.duration_seconds)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/dashboard/meetings/${m.id}`}>
                  <Button size="sm">Open Studio</Button>
                </Link>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleCopyInvite(m.id)}
                  title="Copy Guest Invite Link"
                  className="text-blue-300 border-blue-500/30 hover:bg-blue-500/15"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Invite
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setRenamingId(m.id);
                    setRenameValue(m.title);
                  }}
                  title="Rename"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleExport(m.id)} title="Export Transcript">
                  <Download className="w-3.5 h-3.5" />
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleArchive(m.id)} title="Archive">
                  <Archive className="w-3.5 h-3.5" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(m)} title="Delete" className="text-rose-400 hover:text-rose-300">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create Meeting Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="glass-panel max-w-lg w-full p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Launch Live Meeting Studio</h2>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Meeting Title *</label>
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Sprint 2 Architecture & Budget Sync"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Agenda / Context</label>
              <input
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Optional meeting agenda..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Project</label>
                <select
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0D1221] border border-white/10 text-sm text-white"
                >
                  <option value="">General Workspace</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Spoken Language</label>
                <select
                  value={newLanguage}
                  onChange={(e) => setNewLanguage(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0D1221] border border-white/10 text-sm text-white"
                >
                  <option value="en">English (en)</option>
                  <option value="hi">Hindi (hi)</option>
                  <option value="hinglish">Hinglish</option>
                  <option value="auto">Auto-Detect</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Meeting Template</label>
              <select
                value={newTemplate}
                onChange={(e) => setNewTemplate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#0D1221] border border-white/10 text-sm text-white"
              >
                {[
                  "Team Meeting",
                  "Client Meeting",
                  "Sprint Planning",
                  "Brainstorming",
                  "Interview",
                  "Project Review",
                  "College Meeting",
                ].map((tpl) => (
                  <option key={tpl} value={tpl}>
                    {tpl}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Audio Capture Source</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: "microphone", label: "Microphone", icon: Mic },
                  { id: "browser_tab", label: "Browser Tab", icon: Monitor },
                  { id: "demo", label: "Demo Stream", icon: Sparkles },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => setNewSource(opt.id as typeof newSource)}
                      className={`p-3 rounded-xl border text-xs font-medium flex flex-col items-center gap-1.5 transition-colors ${
                        newSource === opt.id
                          ? "bg-blue-600/20 border-blue-500 text-white"
                          : "bg-white/[0.03] border-white/10 text-slate-400"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recording Consent Policy */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 accent-blue-500"
              />
              <span>
                <strong>Recording Consent Notice:</strong> I confirm all participants are informed that audio &
                transcripts will be stored privately in this RLS-protected workspace. VINXA AI never records without explicit action.
              </span>
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={creating}>
                Launch Studio
              </Button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Meeting Permanently?"
        description={`Are you sure you want to delete "${deleteTarget?.title}"? All transcript segments, highlights, and meeting-specific intelligence will be removed.`}
        confirmLabel="Delete Meeting"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}

export default function MeetingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <MeetingsContent />
    </Suspense>
  );
}
