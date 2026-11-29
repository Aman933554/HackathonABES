"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Layers, Mail, Plus, Shield, Trash2, UserPlus, Users } from "lucide-react";
import {
  apiRequest,
  getActiveWorkspaceId,
  setActiveWorkspaceId,
  WorkspaceSummary,
} from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";

interface WorkspaceDetail {
  workspace: {
    id: string;
    name: string;
    slug: string;
    your_role: string;
    is_demo: boolean;
    invitations: Array<{ token: string; email: string; role: string; status: string }>;
  };
  members: Array<{ user_id: string; email: string; full_name: string; role: string }>;
  projects: Array<{ id: string; name: string; description: string; status: string }>;
  analytics: {
    meetings_count: number;
    decisions_count: number;
    commitments_count: number;
    tasks_count: number;
  };
}

export default function WorkspacesPage() {
  const { toast } = useToast();
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [selectedWsId, setSelectedWsId] = useState<string>("");
  const [detail, setDetail] = useState<WorkspaceDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const [newWsName, setNewWsName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member" | "viewer">("member");
  const [acceptToken, setAcceptToken] = useState("");
  const [newProjectName, setNewProjectName] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const list = await apiRequest<WorkspaceSummary[]>("/api/workspaces");
      setWorkspaces(list);
      const active = getActiveWorkspaceId();
      const target = active && list.some((w) => w.id === active) ? active : list[0]?.id || "";
      setSelectedWsId(target);
      if (target) {
        const d = await apiRequest<WorkspaceDetail>(`/api/workspaces/${target}`);
        setDetail(d);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load workspaces", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const selectWorkspace = async (wsId: string) => {
    setSelectedWsId(wsId);
    setActiveWorkspaceId(wsId);
    const d = await apiRequest<WorkspaceDetail>(`/api/workspaces/${wsId}`);
    setDetail(d);
    toast("Switched active workspace", "info");
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    try {
      const created = await apiRequest<{ id: string }>("/api/workspaces", {
        method: "POST",
        body: JSON.stringify({ name: newWsName.trim() }),
      });
      setNewWsName("");
      setActiveWorkspaceId(created.id);
      toast("Workspace created!", "success");
      loadList();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed", "error");
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !selectedWsId) return;
    try {
      await apiRequest(`/api/workspaces/${selectedWsId}/invite`, {
        method: "POST",
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      setInviteEmail("");
      toast("Invitation created!", "success");
      selectWorkspace(selectedWsId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Invite failed", "error");
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!acceptToken.trim()) return;
    try {
      const res = await apiRequest<{ workspace_id: string; workspace_name: string }>(
        `/api/workspaces/accept-invite/${encodeURIComponent(acceptToken.trim())}`,
        { method: "POST" }
      );
      setAcceptToken("");
      setActiveWorkspaceId(res.workspace_id);
      toast(`Joined workspace: ${res.workspace_name}`, "success");
      loadList();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Invalid invitation token", "error");
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    try {
      await apiRequest("/api/projects", {
        method: "POST",
        headers: selectedWsId ? { "X-Workspace-Id": selectedWsId } : {},
        body: JSON.stringify({ name: newProjectName.trim(), description: "Workspace project" }),
      });
      setNewProjectName("");
      toast("Project added to workspace!", "success");
      selectWorkspace(selectedWsId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not create project", "error");
    }
  };

  const handleUpdateRole = async (userId: string, role: string) => {
    try {
      await apiRequest(`/api/workspaces/${selectedWsId}/members/${userId}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      toast("Member role updated", "success");
      selectWorkspace(selectedWsId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Update failed", "error");
    }
  };

  const handleRemoveMember = async (userId: string) => {
    try {
      await apiRequest(`/api/workspaces/${selectedWsId}/members/${userId}`, { method: "DELETE" });
      toast("Member removed", "info");
      selectWorkspace(selectedWsId);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Remove failed", "error");
    }
  };

  if (loading) return <Skeleton className="h-96" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Layers className="w-6 h-6 text-blue-400" /> Multi-Project Workspaces & RBAC
        </h1>
        <p className="text-sm text-slate-400">
          Create isolated workspaces, invite teammates with role-based permissions, and organize multi-project history.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-4 space-y-3">
          <h2 className="text-sm font-semibold text-white">Your Workspaces</h2>
          <div className="space-y-2">
            {workspaces.map((w) => (
              <button
                key={w.id}
                onClick={() => selectWorkspace(w.id)}
                className={`w-full p-3 rounded-xl border text-left text-xs transition-colors ${
                  selectedWsId === w.id ? "bg-blue-600/20 border-blue-500 text-white" : "bg-white/[0.03] border-white/10 text-slate-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{w.name}</span>
                  <Badge tone="blue">{w.role}</Badge>
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {w.projects_count} projects • {w.meetings_count} meetings • {w.members_count} members
                </div>
              </button>
            ))}
          </div>

          <form onSubmit={handleCreateWorkspace} className="pt-3 border-t border-white/10 flex gap-2">
            <input
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="New workspace name..."
              className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
            />
            <Button type="submit" size="sm">
              <Plus className="w-3.5 h-3.5" />
            </Button>
          </form>

          <form onSubmit={handleAcceptInvite} className="pt-2 flex gap-2">
            <input
              value={acceptToken}
              onChange={(e) => setAcceptToken(e.target.value)}
              placeholder="Paste invite token..."
              className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
            />
            <Button type="submit" size="sm" variant="secondary">
              Join
            </Button>
          </form>
        </Card>

        {detail && (
          <Card className="lg:col-span-2 p-5 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white">{detail.workspace.name}</h2>
                <p className="text-xs text-slate-400">
                  Role: <strong>{detail.workspace.your_role}</strong> • Strict Workspace Isolation Active
                </p>
              </div>
              <div className="flex gap-3 text-xs font-mono">
                <Badge tone="blue">{detail.analytics.meetings_count} Meetings</Badge>
                <Badge tone="violet">{detail.analytics.decisions_count} Decisions</Badge>
                <Badge tone="emerald">{detail.analytics.commitments_count} Commitments</Badge>
              </div>
            </div>

            {/* Projects */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Projects</h3>
              <div className="flex flex-wrap gap-2">
                {detail.projects.map((p) => (
                  <div key={p.id} className="px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-xs">
                    <span className="font-semibold text-white">{p.name}</span>
                  </div>
                ))}
              </div>
              <form onSubmit={handleCreateProject} className="flex gap-2 pt-1 max-w-md">
                <input
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="Add project to workspace..."
                  className="flex-1 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
                />
                <Button type="submit" size="sm" variant="secondary">Add Project</Button>
              </form>
            </div>

            {/* Team Members & Invitations */}
            <div className="space-y-3 pt-3 border-t border-white/10">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Team Members ({detail.members.length})
              </h3>
              <div className="space-y-2">
                {detail.members.map((m) => (
                  <div key={m.user_id} className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
                    <div>
                      <div className="font-semibold text-white">{m.full_name || m.email}</div>
                      <div className="text-slate-400">{m.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {m.role === "owner" ? (
                        <Badge tone="amber"><Shield className="w-3 h-3" /> Owner</Badge>
                      ) : (
                        <>
                          <select
                            value={m.role}
                            onChange={(e) => handleUpdateRole(m.user_id, e.target.value)}
                            className="px-2 py-1 rounded bg-[#0D1221] border border-white/10 text-xs text-white"
                          >
                            <option value="admin">admin</option>
                            <option value="member">member</option>
                            <option value="viewer">viewer</option>
                          </select>
                          <button onClick={() => handleRemoveMember(m.user_id)} className="text-rose-400 hover:text-rose-300">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {(detail.workspace.your_role === "owner" || detail.workspace.your_role === "admin") && (
                <form onSubmit={handleInvite} className="flex flex-wrap gap-2 pt-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="Invite teammate by email..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
                    />
                  </div>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
                    className="px-3 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-xs text-white"
                  >
                    <option value="member">Member</option>
                    <option value="admin">Admin</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <Button type="submit" size="sm">
                    <UserPlus className="w-3.5 h-3.5" /> Invite
                  </Button>
                </form>
              )}

              {detail.workspace.invitations.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <div className="text-[11px] text-slate-400 font-semibold">Pending / Recent Invitations:</div>
                  {detail.workspace.invitations.map((inv, idx) => (
                    <div key={idx} className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.06] text-[11px] flex justify-between">
                      <span>{inv.email} ({inv.role}) — Token: <code className="text-blue-300">{inv.token}</code></span>
                      <Badge tone={inv.status === "accepted" ? "emerald" : "amber"}>
                        {inv.status === "accepted" ? <CheckCircle2 className="w-3 h-3" /> : null} {inv.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
