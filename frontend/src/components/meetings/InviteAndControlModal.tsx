"use client";

import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  Lock,
  Mail,
  MessageCircle,
  MicOff,
  ShieldCheck,
  Unlock,
  UserCheck,
  UserMinus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { apiRequest } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button } from "@/components/ui/primitives";

export interface RoomJoinRequestItem {
  id: string;
  peer_id: string;
  display_name: string;
  email?: string | null;
  status: string;
  created_at?: string;
}

export interface RoomActivePeerItem {
  peer_id: string;
  name: string;
  role: string;
  hand_raised?: boolean;
}

interface InviteAndControlModalProps {
  open: boolean;
  onClose: () => void;
  meetingId: string;
  meetingTitle: string;
  joinUrl: string | null;
  isLocked: boolean;
  requireApproval: boolean;
  joinRequests: RoomJoinRequestItem[];
  activePeers: RoomActivePeerItem[];
  onRefreshState: () => void;
}

export function InviteAndControlModal({
  open,
  onClose,
  meetingId,
  meetingTitle,
  joinUrl,
  isLocked,
  requireApproval,
  joinRequests,
  activePeers,
  onRefreshState,
}: InviteAndControlModalProps) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [emailNote, setEmailNote] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);

  if (!open) return null;

  const pendingRequests = joinRequests.filter((r) => r.status === "pending");
  const guestPeers = activePeers.filter((p) => p.role !== "host");

  const handleCopy = async () => {
    if (!joinUrl) return;
    await navigator.clipboard.writeText(joinUrl).catch(() => {});
    setCopied(true);
    toast("Invitation link copied!", "success");
    setTimeout(() => setCopied(false), 2500);
  };

  const handleWhatsAppShare = () => {
    if (!joinUrl) return;
    const text = `Join my live meeting "${meetingTitle}" on VINXA AI:\n${joinUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const handleSendInviteEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const recipients = emailInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      toast("Enter at least one email address.", "error");
      return;
    }
    setSendingEmail(true);
    try {
      await apiRequest(`/api/meetings/${meetingId}/invite-email`, {
        method: "POST",
        body: JSON.stringify({ recipients, message: emailNote.trim() }),
      });
      toast(`Invitation emailed to ${recipients.join(", ")}`, "success");
      setEmailInput("");
      setEmailNote("");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to send email invitation", "error");
    } finally {
      setSendingEmail(false);
    }
  };

  const handleLockToggle = async (nextLocked: boolean, nextApproval: boolean) => {
    setTogglingLock(true);
    try {
      await apiRequest(`/api/meetings/${meetingId}/lock`, {
        method: "PATCH",
        body: JSON.stringify({ is_locked: nextLocked, require_approval: nextApproval }),
      });
      toast(nextLocked ? "Meeting locked" : "Meeting unlocked", "info");
      onRefreshState();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update room lock", "error");
    } finally {
      setTogglingLock(false);
    }
  };

  const handleRequestDecision = async (reqId: string, action: "approve" | "reject") => {
    try {
      await apiRequest(`/api/meetings/${meetingId}/join-requests/${reqId}/decision`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      toast(action === "approve" ? "Participant approved!" : "Request rejected.", "info");
      onRefreshState();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Action failed", "error");
    }
  };

  const handleModeratePeer = async (peerId: string, action: "mute" | "kick") => {
    try {
      await apiRequest(`/api/meetings/${meetingId}/peers/${peerId}/moderate`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      toast(action === "mute" ? "Mute signal sent to participant." : "Participant removed.", "info");
      onRefreshState();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Moderation failed", "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="glass-panel max-w-2xl w-full p-6 space-y-5 my-8">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-blue-400" />
              Invite &amp; Room Security
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Meeting ID: <span className="font-mono text-slate-200">{meetingId.slice(0, 12)}</span> •{" "}
              {activePeers.length} connected
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Shareable Link + QR Code + WhatsApp */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          <div className="md:col-span-2 space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-300">Shareable Meeting Link</label>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={joinUrl || "Generating link..."}
                  className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-blue-300 font-mono"
                />
                <Button size="sm" onClick={handleCopy} disabled={!joinUrl}>
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={handleWhatsAppShare}
                disabled={!joinUrl}
                className="border-emerald-500/30 text-emerald-300"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Share on WhatsApp
              </Button>
              <Button
                size="sm"
                variant={isLocked ? "danger" : "secondary"}
                loading={togglingLock}
                onClick={() => handleLockToggle(!isLocked, requireApproval)}
              >
                {isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                {isLocked ? "Unlock Meeting" : "Lock Meeting"}
              </Button>
              <Button
                size="sm"
                variant={requireApproval ? "primary" : "outline"}
                loading={togglingLock}
                onClick={() => handleLockToggle(isLocked, !requireApproval)}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {requireApproval ? "Approval: ON" : "Approval: OFF"}
              </Button>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-white text-slate-900">
            {joinUrl ? (
              <QRCodeSVG value={joinUrl} size={112} level="M" />
            ) : (
              <div className="w-28 h-28 flex items-center justify-center text-xs">Loading QR</div>
            )}
            <span className="text-[10px] font-semibold mt-1.5 text-slate-700">Scan to Join</span>
          </div>
        </div>

        {/* Email Invitation */}
        <form onSubmit={handleSendInviteEmail} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-blue-400" /> Invite via Email
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="teammate@gmail.com, lead@company.com"
              className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-white"
            />
            <Button type="submit" size="sm" loading={sendingEmail}>
              Send Invite
            </Button>
          </div>
          <input
            type="text"
            value={emailNote}
            onChange={(e) => setEmailNote(e.target.value)}
            placeholder="Optional note (e.g. Agenda: Q4 Sprint)"
            className="w-full px-3 py-1.5 rounded-lg bg-black/30 border border-white/10 text-[11px] text-slate-300"
          />
        </form>

        {/* Pending Join Requests + Active Participants */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-300">
                Waiting Room ({pendingRequests.length})
              </span>
              {pendingRequests.length > 0 && <Badge tone="amber">Action Needed</Badge>}
            </div>
            <div className="max-h-40 overflow-y-auto space-y-2">
              {pendingRequests.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No pending join requests.</p>
              ) : (
                pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{req.display_name}</p>
                      {req.email && <p className="text-[10px] text-slate-400 truncate">{req.email}</p>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRequestDecision(req.id, "approve")}
                        className="p-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300"
                        title="Approve"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRequestDecision(req.id, "reject")}
                        className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-300"
                        title="Reject"
                      >
                        <UserX className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-300">
              Active Guests ({guestPeers.length})
            </span>
            <div className="max-h-40 overflow-y-auto space-y-2">
              {guestPeers.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No guests connected yet.</p>
              ) : (
                guestPeers.map((p) => (
                  <div
                    key={p.peer_id}
                    className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-white truncate">{p.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleModeratePeer(p.peer_id, "mute")}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-amber-500/25 text-slate-200 hover:text-amber-300"
                        title="Mute participant"
                      >
                        <MicOff className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModeratePeer(p.peer_id, "kick")}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/25 text-slate-200 hover:text-rose-300"
                        title="Remove participant"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
