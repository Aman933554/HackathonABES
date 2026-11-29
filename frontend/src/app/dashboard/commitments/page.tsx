"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCircle2,
  ExternalLink,
  Eye,
  History,
  Plus,
  Send,
  ShieldCheck,
  Target,
  UserCheck,
} from "lucide-react";
import { apiRequest, CommitmentItem, TaskItem } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, ConfirmDialog, EmptyState, Skeleton } from "@/components/ui/primitives";
import { EvidenceData, EvidenceModal } from "@/components/ui/EvidenceModal";
import { formatTimestamp } from "@/lib/utils";

const COMMITMENT_STATUSES: CommitmentItem["status"][] = [
  "Pending",
  "In Progress",
  "Delayed",
  "Overdue",
  "Not Verified",
  "Completed",
];

export default function CommitmentsAndTasksPage() {
  const { toast } = useToast();
  const [commitments, setCommitments] = useState<CommitmentItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [verifyTarget, setVerifyTarget] = useState<CommitmentItem | null>(null);
  const [reassignId, setReassignId] = useState<string | null>(null);
  const [reassignOwner, setReassignOwner] = useState("");
  const [openHistId, setOpenHistId] = useState<string | null>(null);
  const [evidenceItem, setEvidenceItem] = useState<EvidenceData | null>(null);
  const [checkingDeadlines, setCheckingDeadlines] = useState(false);

  const [syncModalTask, setSyncModalTask] = useState<TaskItem | null>(null);
  const [syncProvider, setSyncProvider] = useState<"jira" | "azure_devops" | "notion" | "slack">("jira");
  const [syncing, setSyncing] = useState(false);

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskOwner, setNewTaskOwner] = useState("");
  const [newTaskPriority, setNewTaskPriority] = useState<"Low" | "Medium" | "High" | "Critical">("High");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, t] = await Promise.all([
        apiRequest<CommitmentItem[]>("/api/commitments"),
        apiRequest<TaskItem[]>("/api/tasks"),
      ]);
      setCommitments(c);
      setTasks(t);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load PromiseGuard", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCommitmentStatusChange = async (c: CommitmentItem, nextStatus: CommitmentItem["status"]) => {
    if (nextStatus === "Completed") {
      setVerifyTarget(c);
      return;
    }
    try {
      await apiRequest(`/api/commitments/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus, verified_by_user: false }),
      });
      toast(`Commitment updated to ${nextStatus}`, "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleReassignOwner = async (c: CommitmentItem) => {
    if (!reassignOwner.trim()) return;
    try {
      await apiRequest(`/api/commitments/${c.id}`, {
        method: "PATCH",
        body: JSON.stringify({ owner_name: reassignOwner.trim(), verified_by_user: c.verified_by_user }),
      });
      setReassignId(null);
      setReassignOwner("");
      toast("Owner reassigned", "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Reassignment failed", "error");
    }
  };

  const confirmCompleteCommitment = async () => {
    if (!verifyTarget) return;
    try {
      await apiRequest(`/api/commitments/${verifyTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "Completed", verified_by_user: true, note: "Verified by user in PromiseGuard" }),
      });
      toast("Commitment explicitly verified and marked completed!", "success");
      setVerifyTarget(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleCheckDeadlines = async () => {
    setCheckingDeadlines(true);
    try {
      const res = await apiRequest<{ reminders_created: number; newly_overdue: number }>(
        "/api/commitments/check-deadlines",
        { method: "POST" }
      );
      toast(`Checked deadlines: ${res.reminders_created} reminder(s) sent, ${res.newly_overdue} marked overdue.`, "info");
      load();
    } finally {
      setCheckingDeadlines(false);
    }
  };

  const handleTaskStatus = async (taskId: string, status: TaskItem["status"]) => {
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update task", "error");
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    try {
      await apiRequest("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          assigned_to: newTaskOwner.trim() || "Unassigned",
          priority: newTaskPriority,
          due_label: "This Sprint",
        }),
      });
      setNewTaskTitle("");
      setNewTaskOwner("");
      toast("Action task created", "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to create task", "error");
    }
  };

  const handleApproveSync = async () => {
    if (!syncModalTask) return;
    setSyncing(true);
    try {
      await apiRequest(`/api/tasks/${syncModalTask.id}/sync`, {
        method: "POST",
        body: JSON.stringify({ provider: syncProvider, user_approved: true }),
      });
      toast(`Synced task to ${syncProvider}!`, "success");
      setSyncModalTask(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Integration sync failed", "error");
    } finally {
      setSyncing(false);
    }
  };

  if (loading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">PromiseGuard AI & Execution Tasks</h1>
          <p className="text-sm text-slate-400">
            Track commitment history, deadline reminders, owner reassignment, and explicit completion verification.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={handleCheckDeadlines} loading={checkingDeadlines}>
          <Bell className="w-3.5 h-3.5" /> Check Deadlines & Send Reminders
        </Button>
      </div>

      {/* PromiseGuard Commitments */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Target className="w-5 h-5 text-emerald-400" />
          <h2 className="text-lg font-semibold text-white">PromiseGuard AI Commitments ({commitments.length})</h2>
        </div>

        {commitments.length === 0 ? (
          <EmptyState
            icon={<Target className="w-6 h-6" />}
            title="No commitments detected yet"
            description="Record a meeting where participants commit to deliverables."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {commitments.map((c) => {
              const hist = c.history_json || [];
              const showHist = openHistId === c.id;
              return (
                <Card key={c.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-white">{c.owner_name}</span>
                        <Badge
                          tone={
                            c.status === "Completed"
                              ? "emerald"
                              : c.status === "Overdue" || c.status === "Delayed"
                              ? "rose"
                              : c.status === "In Progress"
                              ? "blue"
                              : "amber"
                          }
                        >
                          {c.status}
                        </Badge>
                        {c.verified_by_user && (
                          <Badge tone="blue">
                            <ShieldCheck className="w-3 h-3" /> Verified
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-slate-200">{c.task_description}</p>
                    </div>
                  </div>

                  {reassignId === c.id && (
                    <div className="flex gap-2">
                      <input
                        value={reassignOwner}
                        onChange={(e) => setReassignOwner(e.target.value)}
                        placeholder="New owner name..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/10 text-xs text-white"
                      />
                      <Button size="sm" onClick={() => handleReassignOwner(c)}>Save</Button>
                      <Button size="sm" variant="ghost" onClick={() => setReassignId(null)}>Cancel</Button>
                    </div>
                  )}

                  <div className="text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                    <div>
                      <span>Due: <strong className="text-slate-200">{c.deadline_label || "TBD"}</strong></span>
                      {" • "}
                      <Link
                        href={`/dashboard/meetings/${c.meeting_id}?t=${Math.floor(c.timestamp_seconds)}`}
                        className="text-blue-400 hover:underline"
                      >
                        {c.meeting_title} @ {formatTimestamp(c.timestamp_seconds)}
                      </Link>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={c.status}
                        onChange={(e) => handleCommitmentStatusChange(c, e.target.value as CommitmentItem["status"])}
                        className="px-2 py-1 rounded-lg bg-[#0D1221] border border-white/10 text-[11px] text-white"
                      >
                        {COMMITMENT_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setReassignId(c.id);
                          setReassignOwner(c.owner_name);
                        }}
                        title="Reassign owner"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEvidenceItem({
                            title: `Commitment by ${c.owner_name}`,
                            entityType: "Commitment",
                            meetingId: c.meeting_id,
                            meetingTitle: c.meeting_title,
                            segmentId: c.transcript_segment_id,
                            speaker: c.owner_name,
                            speakerId: c.speaker_id,
                            timestampSeconds: c.timestamp_seconds,
                            excerpt: c.evidence_excerpt,
                            confidence: c.confidence,
                          })
                        }
                        title="View Evidence"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setOpenHistId(showHist ? null : c.id)}
                        title="Audit History"
                      >
                        <History className="w-3.5 h-3.5" />
                      </Button>
                      {c.status !== "Completed" && (
                        <Button size="sm" variant="secondary" onClick={() => setVerifyTarget(c)}>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Verify
                        </Button>
                      )}
                    </div>
                  </div>

                  {showHist && (
                    <div className="pt-2 border-t border-white/10 space-y-1 text-[11px]">
                      <div className="text-slate-400 font-semibold">Commitment History:</div>
                      {hist.length === 0 ? (
                        <p className="text-slate-500">No changes logged yet.</p>
                      ) : (
                        hist.map((h, i) => (
                          <div key={i} className="text-slate-300">
                            • <strong>{h.actor}</strong>: {h.action} ({new Date(h.timestamp).toLocaleDateString()})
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

      {/* Execution Tasks */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white">Meeting-to-Execution Task Board ({tasks.length})</h2>
          <Link href="/dashboard/integrations" className="text-xs text-blue-400 hover:underline flex items-center gap-1">
            Configure Jira / Azure DevOps / Notion / Slack <ExternalLink className="w-3 h-3" />
          </Link>
        </div>

        <form onSubmit={handleCreateTask} className="glass-card p-3 flex flex-wrap gap-2">
          <input
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="New actionable task..."
            className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
          />
          <input
            value={newTaskOwner}
            onChange={(e) => setNewTaskOwner(e.target.value)}
            placeholder="Assignee (e.g. Rahul)"
            className="w-40 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
          />
          <select
            value={newTaskPriority}
            onChange={(e) => setNewTaskPriority(e.target.value as typeof newTaskPriority)}
            className="px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-xs text-white"
          >
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
            <option value="Critical">Critical</option>
          </select>
          <Button type="submit" size="sm">
            <Plus className="w-3.5 h-3.5" /> Add Task
          </Button>
        </form>

        <div className="space-y-2.5">
          {tasks.map((t) => (
            <Card key={t.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white text-sm">{t.title}</span>
                  <Badge tone={t.priority === "High" || t.priority === "Critical" ? "rose" : "blue"}>
                    {t.priority}
                  </Badge>
                  {t.external_provider && <Badge tone="emerald">Synced: {t.external_provider}</Badge>}
                </div>
                <p className="text-xs text-slate-400">
                  Assigned to: <strong className="text-slate-200">{t.assigned_to}</strong> • Due: {t.due_label}
                  {t.meeting_title ? ` • Source: ${t.meeting_title}` : ""}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={t.status}
                  onChange={(e) => handleTaskStatus(t.id, e.target.value as TaskItem["status"])}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0D1221] border border-white/10 text-xs text-white"
                >
                  <option value="Todo">Todo</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Done">Done</option>
                </select>
                <Button size="sm" variant="secondary" onClick={() => setSyncModalTask(t)}>
                  <Send className="w-3.5 h-3.5" /> Push to Integration
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(verifyTarget)}
        title="Verify Commitment Completion"
        description={`Explicitly confirm that "${verifyTarget?.owner_name}" has completed: "${verifyTarget?.task_description}"?`}
        confirmLabel="Confirm & Mark Completed"
        onCancel={() => setVerifyTarget(null)}
        onConfirm={confirmCompleteCommitment}
      />

      {syncModalTask && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-panel max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-white">Approve External Task Creation</h3>
            <p className="text-xs text-slate-300">
              VINXA AI requires explicit approval before pushing &ldquo;{syncModalTask.title}&rdquo; to an external tracker.
            </p>
            <select
              value={syncProvider}
              onChange={(e) => setSyncProvider(e.target.value as typeof syncProvider)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#0D1221] border border-white/10 text-sm text-white"
            >
              <option value="jira">Jira</option>
              <option value="azure_devops">Azure DevOps</option>
              <option value="notion">Notion</option>
              <option value="slack">Slack Notification</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setSyncModalTask(null)}>
                Cancel
              </Button>
              <Button loading={syncing} onClick={handleApproveSync}>
                Approve & Push
              </Button>
            </div>
          </div>
        </div>
      )}

      <EvidenceModal evidence={evidenceItem} onClose={() => setEvidenceItem(null)} />
    </div>
  );
}
