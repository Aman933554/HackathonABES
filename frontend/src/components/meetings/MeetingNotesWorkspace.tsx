"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bookmark,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  GitBranch,
  Globe,
  HelpCircle,
  Plug,
  Printer,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Target,
} from "lucide-react";
import {
  apiRequest,
  CommitmentItem,
  CopilotResponse,
  DecisionRecord,
  Highlight,
  Meeting,
  TranscriptSegment,
} from "@/lib/api";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/context/ToastContext";
import { EvidenceData, EvidenceModal } from "@/components/ui/EvidenceModal";
import { formatTimestamp } from "@/lib/utils";

interface MeetingNotesWorkspaceProps {
  meetingId: string;
}

export function MeetingNotesWorkspace({ meetingId }: MeetingNotesWorkspaceProps) {
  const { toast } = useToast();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [commitments, setCommitments] = useState<CommitmentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [bottomTab, setBottomTab] = useState<"notes" | "decisions" | "actions" | "highlights" | "followup">("notes");
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [summaryLang, setSummaryLang] = useState("en");
  const [summarizing, setSummarizing] = useState(false);
  const [evidenceItem, setEvidenceItem] = useState<EvidenceData | null>(null);

  // Follow-up state
  const [followupType, setFollowupType] = useState<"email" | "minutes" | "client_summary" | "project_update" | "team_notification">("email");
  const [followupContent, setFollowupContent] = useState("");
  const [followupLoading, setFollowupLoading] = useState(false);
  const [followupRecipients, setFollowupRecipients] = useState("");
  const [followupSubject, setFollowupSubject] = useState("");
  const [followupApproved, setFollowupApproved] = useState(false);
  const [followupSending, setFollowupSending] = useState(false);

  // AI Highlight suggestions
  const [suggestedHighlights, setSuggestedHighlights] = useState<
    Array<{
      speaker: string;
      transcript_segment: string;
      category: "Important Decision" | "Action Item" | "Question" | "Risk" | "General Highlight";
      timestamp_seconds: number;
      note: string;
    }>
  >([]);
  const [suggestingHighlights, setSuggestingHighlights] = useState(false);

  // Share state
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  // Copilot state
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotInput, setCopilotInput] = useState("");
  const [copilotMessages, setCopilotMessages] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [copilotLoading, setCopilotLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const detail = await apiRequest<{
        meeting: Meeting;
        segments: TranscriptSegment[];
        highlights: Highlight[];
      }>(`/api/meetings/${meetingId}`);
      setMeeting(detail.meeting);
      setSegments(detail.segments || []);
      setHighlights(detail.highlights || []);
      setSummaryLang(detail.meeting.summary_language || "en");

      const [decs, comms] = await Promise.all([
        apiRequest<DecisionRecord[]>(`/api/meetings/${meetingId}/decisions`),
        apiRequest<CommitmentItem[]>(`/api/meetings/${meetingId}/commitments`),
      ]);
      setDecisions(decs || []);
      setCommitments(comms || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load meeting notes", "error");
    } finally {
      setLoading(false);
    }
  }, [meetingId, toast]);

  useEffect(() => {
    if (meetingId) loadData();
  }, [meetingId, loadData]);

  const summary = meeting?.summary_json;

  const handleGenerateSummary = async () => {
    setSummarizing(true);
    try {
      await apiRequest(`/api/meetings/${meetingId}/summarize`, {
        method: "POST",
        body: JSON.stringify({
          summary_language: summaryLang,
          template_type: meeting?.template_type || "Team Meeting",
        }),
      });
      toast("AI notes & summary regenerated!", "success");
      await loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to summarize meeting", "error");
    } finally {
      setSummarizing(false);
    }
  };

  const handleCopyNotes = () => {
    const lines: string[] = [
      `# ${meeting?.title || "Meeting Notes"}`,
      "",
      summary?.executive_summary ? `Summary:\n${summary.executive_summary}\n` : "",
      decisions.length
        ? `Decisions:\n${decisions.map((d) => `- ${d.title}: ${d.decision_value} (${d.status})`).join("\n")}\n`
        : "",
      commitments.length
        ? `Action Items:\n${commitments.map((c) => `- [${c.status}] ${c.owner_name}: ${c.task_description} (Due: ${c.deadline_label})`).join("\n")}\n`
        : "",
      segments.length
        ? `Transcript:\n${segments.map((s) => `[${formatTimestamp(s.start_time_seconds)}] ${s.speaker_name}: ${s.text}`).join("\n")}`
        : "",
    ].filter(Boolean);
    navigator.clipboard.writeText(lines.join("\n"));
    toast("Full meeting notes copied!", "success");
  };

  const handleDownloadTxt = async () => {
    try {
      const res = await apiRequest<{ filename: string; content: string }>(`/api/meetings/${meetingId}/export?format=txt`);
      const blob = new Blob([res.content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = (res.filename || "meeting_transcript").replace(/\.md$/, ".txt");
      a.click();
      URL.revokeObjectURL(url);
      toast("Transcript TXT downloaded!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Export failed", "error");
    }
  };

  const handleDownloadActionsCsv = () => {
    const rows = [
      ["Owner", "Task", "Deadline", "Status"],
      ...commitments.map((c) => [c.owner_name, c.task_description, c.deadline_label, c.status]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(meeting?.title || "meeting").slice(0, 30).replace(/\s+/g, "_")}_actions.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast("Action items CSV downloaded!", "success");
  };

  const handleSuggestHighlights = async () => {
    setSuggestingHighlights(true);
    try {
      const res = await apiRequest<{
        suggestions: Array<{
          speaker: string;
          transcript_segment: string;
          category: "Important Decision" | "Action Item" | "Question" | "Risk" | "General Highlight";
          timestamp_seconds: number;
          note: string;
        }>;
      }>(`/api/meetings/${meetingId}/suggest-highlights`, { method: "POST" });
      setSuggestedHighlights(res.suggestions || []);
      if ((res.suggestions || []).length === 0) {
        toast("No new highlight suggestions found yet.", "info");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to suggest highlights", "error");
    } finally {
      setSuggestingHighlights(false);
    }
  };

  const handleSaveSuggestedHighlight = async (item: (typeof suggestedHighlights)[number]) => {
    try {
      const created = await apiRequest<Highlight>(`/api/meetings/${meetingId}/highlights`, {
        method: "POST",
        body: JSON.stringify({
          speaker: item.speaker,
          transcript_segment: item.transcript_segment,
          category: item.category,
          timestamp_seconds: item.timestamp_seconds,
          note: item.note,
        }),
      });
      setHighlights((prev) => [...prev, created]);
      setSuggestedHighlights((prev) => prev.filter((s) => s.transcript_segment !== item.transcript_segment));
      toast(`Saved ${item.category} highlight`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save highlight", "error");
    }
  };

  const handleGenerateFollowup = async () => {
    setFollowupLoading(true);
    setFollowupApproved(false);
    try {
      const res = await apiRequest<{ content: string }>(`/api/meetings/${meetingId}/followup`, {
        method: "POST",
        body: JSON.stringify({ output_type: followupType }),
      });
      setFollowupContent(res.content);
      if (!followupSubject && meeting) {
        setFollowupSubject(`Follow-Up: ${meeting.title}`);
      }
      toast("Follow-up generated!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Follow-up generation failed", "error");
    } finally {
      setFollowupLoading(false);
    }
  };

  const handleSendFollowupEmail = async () => {
    if (!followupApproved) {
      toast("Please check the explicit approval box before sending.", "error");
      return;
    }
    const recipients = followupRecipients
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      toast("Enter at least one recipient email address.", "error");
      return;
    }
    setFollowupSending(true);
    try {
      const res = await apiRequest<{ status: string; recipients: string[]; message: string }>(
        `/api/meetings/${meetingId}/followup/send`,
        {
          method: "POST",
          body: JSON.stringify({
            recipients,
            subject: followupSubject || `Follow-Up: ${meeting?.title || "Meeting"}`,
            body: followupContent,
            approved: true,
          }),
        }
      );
      toast(res.message || `Email sent to ${res.recipients.join(", ")}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to send email", "error");
    } finally {
      setFollowupSending(false);
    }
  };

  const handleCreateShare = async () => {
    setSharing(true);
    try {
      const res = await apiRequest<{ share_url: string }>(`/api/meetings/${meetingId}/share`, {
        method: "POST",
        body: JSON.stringify({ include_transcript: true, expires_in_hours: 168 }),
      });
      setShareUrl(res.share_url);
      toast("Public read-only share link created!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Share failed", "error");
    } finally {
      setSharing(false);
    }
  };

  const handleRevokeShare = async () => {
    if (!shareUrl) return;
    const token = shareUrl.split("/share/").pop()?.split("?")[0];
    if (!token) return;
    try {
      await apiRequest(`/api/shared/${token}`, { method: "DELETE" });
      setShareUrl(null);
      toast("Share link revoked!", "info");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to revoke share link", "error");
    }
  };

  const handleCopilotAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!copilotInput.trim()) return;
    const q = copilotInput.trim();
    setCopilotInput("");
    setCopilotMessages((prev) => [...prev, { role: "user", text: q }]);
    setCopilotLoading(true);
    try {
      const res = await apiRequest<CopilotResponse>("/api/copilot/chat", {
        method: "POST",
        body: JSON.stringify({ message: q, meeting_id: meetingId }),
      });
      setCopilotMessages((prev) => [...prev, { role: "assistant", text: res.answer }]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Copilot failed", "error");
    } finally {
      setCopilotLoading(false);
    }
  };

  if (loading || !meeting) {
    return <Skeleton className="h-[460px]" />;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (8 cols): Tabbed Notes, Decisions, Action Items, Highlights, Follow-Up */}
        <div className="lg:col-span-8 space-y-4">
          <Card className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "notes", label: "Notes", icon: FileText },
                  { id: "decisions", label: `Decisions (${decisions.length})`, icon: GitBranch },
                  { id: "actions", label: `Action Items (${commitments.length})`, icon: CheckCircle2 },
                  { id: "highlights", label: `Highlights (${highlights.length})`, icon: Bookmark },
                  { id: "followup", label: "Follow-Up", icon: Send },
                ].map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBottomTab(tab.id as typeof bottomTab)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-all border ${
                        bottomTab === tab.id
                          ? "bg-blue-600 text-white border-blue-500 shadow-sm shadow-blue-600/30"
                          : "bg-white/[0.03] border-white/10 text-slate-300 hover:text-white hover:border-white/20"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Button size="sm" variant="secondary" onClick={() => setExportMenuOpen((v) => !v)}>
                  <FileText className="w-3.5 h-3.5" /> Download ▾
                </Button>
                {exportMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-44 rounded-xl bg-[#0D1221] border border-white/15 shadow-2xl p-1.5 z-40 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleCopyNotes();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-white/[0.08] flex items-center gap-2"
                    >
                      <Copy className="w-3.5 h-3.5 text-blue-400" /> Copy Full Notes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleDownloadTxt();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-white/[0.08] flex items-center gap-2"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-400" /> Transcript (.TXT)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleDownloadActionsCsv();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-white/[0.08] flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" /> Action Items (.CSV)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        window.print();
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-200 hover:bg-white/[0.08] flex items-center gap-2"
                    >
                      <Printer className="w-3.5 h-3.5 text-violet-400" /> Print / Save PDF
                    </button>
                  </div>
                )}
              </div>
            </div>

            {bottomTab === "notes" && (
              <div className="space-y-3 text-xs">
                {!summary ? (
                  <div className="py-6 text-center space-y-2.5">
                    <p className="text-slate-400">
                      Record a meeting or click <strong>Generate Detailed Notes</strong> to create smart notes, decisions, and action items.
                    </p>
                    <Button size="sm" onClick={handleGenerateSummary} loading={summarizing}>
                      <Sparkles className="w-3.5 h-3.5" /> Generate Detailed Notes
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                        <FileText className="w-4 h-4 text-blue-400" /> Detailed Notes
                      </h3>
                      {summary.is_demo_ai && <Badge tone="amber">Local Fallback Summary</Badge>}
                    </div>
                    <ul className="space-y-1.5 text-slate-200 list-disc pl-5">
                      {(summary.key_discussion_points.length > 0
                        ? summary.key_discussion_points
                        : [summary.executive_summary]
                      ).map((pt, i) => (
                        <li key={i} className="leading-relaxed">
                          {pt}
                        </li>
                      ))}
                    </ul>
                    {summary.unresolved_questions.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.06] space-y-1">
                        <div className="text-[11px] font-semibold text-amber-300">Open Questions</div>
                        {summary.unresolved_questions.map((q, i) => (
                          <div key={i} className="text-amber-200/90 flex items-start gap-1.5">
                            <HelpCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {q.question}
                          </div>
                        ))}
                      </div>
                    )}
                    {summary.recommended_next_steps.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.06] space-y-1">
                        <div className="text-[11px] font-semibold text-emerald-300">Next Steps</div>
                        {summary.recommended_next_steps.map((ns, i) => (
                          <div key={i} className="text-emerald-200/90 flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {ns}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {bottomTab === "decisions" && (
              <div className="space-y-2.5 text-xs">
                {decisions.length === 0 ? (
                  <p className="text-slate-400 py-4 text-center">No decisions extracted yet. Click Regenerate Summary to extract decisions.</p>
                ) : (
                  decisions.map((d) => (
                    <div key={d.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-white">{d.title}</span>
                        <div className="flex gap-1">
                          {d.is_ambiguous && <Badge tone="rose">Ambiguous</Badge>}
                          <Badge tone={d.status === "Approved" ? "emerald" : "amber"}>{d.status}</Badge>
                        </div>
                      </div>
                      <p className="text-blue-300 font-medium">{d.decision_value}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] text-slate-400">Confidence: {Math.round((d.confidence ?? 0.9) * 100)}%</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceItem({
                              title: `${d.title}: ${d.decision_value}`,
                              entityType: "Decision",
                              meetingId: meeting.id,
                              meetingTitle: meeting.title,
                              segmentId: d.transcript_segment_id,
                              speaker: d.speaker,
                              speakerId: d.speaker_id,
                              timestampSeconds: d.timestamp_seconds,
                              excerpt: d.evidence_excerpt,
                              confidence: d.confidence,
                              isAmbiguous: d.is_ambiguous,
                            })
                          }
                          className="text-blue-400 hover:underline flex items-center gap-1 text-[11px]"
                        >
                          <Eye className="w-3 h-3" /> Evidence
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {bottomTab === "actions" && (
              <div className="space-y-2.5 text-xs">
                {commitments.length === 0 ? (
                  <p className="text-slate-400 py-4 text-center">No action items extracted yet. Click Regenerate Summary to extract tasks.</p>
                ) : (
                  commitments.map((c) => (
                    <div key={c.id} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-1">
                      <div className="flex justify-between">
                        <span className="font-semibold text-white">{c.owner_name}</span>
                        <Badge tone={c.status === "Completed" ? "emerald" : "amber"}>{c.status}</Badge>
                      </div>
                      <p className="text-slate-300">{c.task_description}</p>
                      <div className="flex items-center justify-between pt-1 text-[11px]">
                        <span className="text-slate-500">Due: {c.deadline_label}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceItem({
                              title: `Commitment by ${c.owner_name}`,
                              entityType: "Commitment",
                              meetingId: meeting.id,
                              meetingTitle: meeting.title,
                              segmentId: c.transcript_segment_id,
                              speaker: c.owner_name,
                              speakerId: c.speaker_id,
                              timestampSeconds: c.timestamp_seconds,
                              excerpt: c.evidence_excerpt,
                              confidence: c.confidence,
                            })
                          }
                          className="text-blue-400 hover:underline flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" /> Evidence
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {bottomTab === "highlights" && (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-amber-300 font-semibold">Saved &amp; AI Highlights</span>
                  <button
                    type="button"
                    onClick={handleSuggestHighlights}
                    disabled={suggestingHighlights}
                    className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 disabled:opacity-50"
                  >
                    <Sparkles className="w-3 h-3" />
                    {suggestingHighlights ? "Suggesting..." : "Suggest AI Highlights"}
                  </button>
                </div>
                {suggestedHighlights.map((s, idx) => (
                  <div key={`${s.timestamp_seconds}-${idx}`} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20">
                    <div className="flex-1 text-left min-w-0">
                      <span className="text-blue-300 font-semibold mr-2">{s.category}</span>
                      <span className="font-mono text-[10px] text-slate-400">{formatTimestamp(s.timestamp_seconds)}</span>
                      <p className="text-slate-200 truncate mt-0.5">{s.transcript_segment}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveSuggestedHighlight(s)}
                      className="px-2 py-1 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-200 text-[10px] font-semibold shrink-0"
                    >
                      + Save
                    </button>
                  </div>
                ))}
                {highlights.length === 0 && suggestedHighlights.length === 0 && (
                  <p className="text-slate-400 py-4 text-center">No highlights yet. Click Suggest AI Highlights or bookmark lines in Live Studio.</p>
                )}
                {highlights.map((h) => (
                  <div key={h.id} className="w-full text-left p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
                    <div className="flex justify-between">
                      <span className="font-semibold text-amber-300">{h.category}</span>
                      <span className="font-mono text-slate-400">{formatTimestamp(h.timestamp_seconds)}</span>
                    </div>
                    <p className="text-slate-200 mt-0.5">{h.transcript_segment}</p>
                  </div>
                ))}
              </div>
            )}

            {bottomTab === "followup" && (
              <div className="space-y-3 text-xs">
                <div className="flex items-center gap-2">
                  <select
                    value={followupType}
                    onChange={(e) => setFollowupType(e.target.value as typeof followupType)}
                    className="flex-1 px-2.5 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-xs text-white"
                  >
                    <option value="email">Follow-Up Email</option>
                    <option value="minutes">Meeting Minutes</option>
                    <option value="client_summary">Client Summary</option>
                    <option value="project_update">Project Update</option>
                    <option value="team_notification">Team Notification (Slack)</option>
                  </select>
                  <Button size="sm" onClick={handleGenerateFollowup} loading={followupLoading}>
                    <FileText className="w-3.5 h-3.5" /> Generate
                  </Button>
                </div>
                {followupContent ? (
                  <div className="space-y-2.5">
                    <textarea
                      value={followupContent}
                      onChange={(e) => setFollowupContent(e.target.value)}
                      rows={8}
                      className="w-full p-3 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-200 font-mono"
                    />
                    {followupType === "email" && (
                      <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                        <input
                          type="text"
                          value={followupRecipients}
                          onChange={(e) => setFollowupRecipients(e.target.value)}
                          placeholder="Recipients (comma-separated)"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={followupSubject}
                          onChange={(e) => setFollowupSubject(e.target.value)}
                          placeholder="Email subject"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 text-xs text-white"
                        />
                        <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={followupApproved}
                            onChange={(e) => setFollowupApproved(e.target.checked)}
                            className="mt-0.5 accent-blue-500"
                          />
                          <span>I have reviewed this draft and explicitly approve sending it via email.</span>
                        </label>
                        <Button
                          size="sm"
                          className="w-full"
                          loading={followupSending}
                          disabled={!followupApproved}
                          onClick={handleSendFollowupEmail}
                        >
                          <Send className="w-3.5 h-3.5" /> Send Approved Email
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-slate-400 py-4 text-center">Click Generate to draft a follow-up email or minutes.</p>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* RIGHT COLUMN (4 cols): Meeting Summary + Share Your Notes + Advanced Features */}
        <div className="lg:col-span-4 space-y-4">
          {/* Card 1: Meeting Summary + 3 KPIs */}
          <Card className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-violet-400" /> Meeting Summary
              </h2>
              <div className="flex items-center gap-1.5 no-print">
                <select
                  value={summaryLang}
                  onChange={(e) => setSummaryLang(e.target.value)}
                  className="px-2 py-1 rounded-lg bg-[#0D1221] border border-white/10 text-[11px] text-slate-200"
                  title="Summary Language"
                >
                  <option value="en">EN</option>
                  <option value="hi">HI</option>
                  <option value="hinglish">Hinglish</option>
                  <option value="es">ES</option>
                  <option value="fr">FR</option>
                  <option value="de">DE</option>
                </select>
                <Button size="sm" variant="secondary" onClick={handleCopyNotes} title="Copy summary & notes">
                  <Copy className="w-3 h-3" /> Copy
                </Button>
              </div>
            </div>

            {!summary ? (
              <div className="py-4 text-center space-y-3">
                <p className="text-xs text-slate-400">
                  No AI summary generated yet. Click below to generate notes and summary.
                </p>
                <Button size="sm" className="w-full" onClick={handleGenerateSummary} loading={summarizing}>
                  <Sparkles className="w-3.5 h-3.5" /> Generate AI Summary
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-200 leading-relaxed">{summary.executive_summary}</p>
                <Button size="sm" variant="secondary" className="w-full no-print" onClick={handleGenerateSummary} loading={summarizing}>
                  <RefreshCw className="w-3.5 h-3.5" /> Regenerate Summary
                </Button>
              </div>
            )}

            {/* 3-Column Mini KPIs */}
            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={() => setBottomTab("decisions")}
                className="p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] text-left transition-colors"
              >
                <div className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center mb-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
                <div className="text-base font-bold text-white leading-none">{decisions.length}</div>
                <div className="text-[11px] text-slate-400 mt-1">Decision</div>
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("actions")}
                className="p-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/[0.06] text-left transition-colors"
              >
                <div className="w-6 h-6 rounded-full bg-blue-500/20 text-blue-300 flex items-center justify-center mb-1.5">
                  <Target className="w-3.5 h-3.5" />
                </div>
                <div className="text-base font-bold text-white leading-none">{commitments.length}</div>
                <div className="text-[11px] text-slate-400 mt-1">Action Items</div>
              </button>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-left">
                <div className="w-6 h-6 rounded-full bg-violet-500/20 text-violet-300 flex items-center justify-center mb-1.5 font-mono text-[10px] font-bold">
                  ⏱
                </div>
                <div className="text-base font-bold text-white leading-none">
                  {Math.max(1, Math.round((meeting.duration_seconds || 0) / 60))} min
                </div>
                <div className="text-[11px] text-slate-400 mt-1">Duration</div>
              </div>
            </div>
          </Card>

          {/* Card 2: Share Your Notes */}
          <Card className="p-4 sm:p-5 space-y-3 no-print">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Share2 className="w-4 h-4 text-violet-400" /> Share Your Notes
              </h2>
              {shareUrl && (
                <button type="button" onClick={handleRevokeShare} className="text-[11px] text-rose-400 hover:underline">
                  Revoke
                </button>
              )}
            </div>
            {shareUrl ? (
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={shareUrl}
                  className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-300 font-mono truncate"
                />
                <Button
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(shareUrl);
                    toast("Share link copied!", "success");
                  }}
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Link
                </Button>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-300"
                  title="Open shared notes"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ) : (
              <Button size="sm" variant="secondary" className="w-full" onClick={handleCreateShare} loading={sharing}>
                <Share2 className="w-3.5 h-3.5" /> Create Read-Only Share Link
              </Button>
            )}
          </Card>

          {/* Card 3: Advanced Features 2x2 Grid */}
          <Card className="p-4 sm:p-5 space-y-3 no-print">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" /> Advanced Features
              </h2>
              <Link href="/dashboard/analytics" className="text-[11px] text-blue-400 hover:underline">
                See All →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setCopilotOpen((v) => !v)}
                className={`p-3 rounded-xl border text-left transition-all ${
                  copilotOpen ? "bg-blue-600/20 border-blue-500/50" : "bg-white/[0.03] border-white/10 hover:border-white/20"
                }`}
              >
                <Bot className="w-4 h-4 text-blue-400 mb-1.5" />
                <div className="text-xs font-semibold text-white">Ask AI</div>
                <div className="text-[10px] text-slate-400 mt-0.5">Ask anything about this meeting</div>
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("highlights")}
                className="p-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-white/20 text-left transition-all"
              >
                <Bookmark className="w-4 h-4 text-amber-400 mb-1.5" />
                <div className="text-xs font-semibold text-white">Highlights</div>
                <div className="text-[10px] text-slate-400 mt-0.5">Mark important moments</div>
              </button>
              <Link
                href="/dashboard/integrations"
                className="p-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-white/20 text-left transition-all"
              >
                <Plug className="w-4 h-4 text-emerald-400 mb-1.5" />
                <div className="text-xs font-semibold text-white">Integrations</div>
                <div className="text-[10px] text-slate-400 mt-0.5">Sync with Jira, Azure &amp; more</div>
              </Link>
              <button
                type="button"
                onClick={() => {
                  const next = summaryLang === "en" ? "hi" : summaryLang === "hi" ? "hinglish" : "en";
                  setSummaryLang(next);
                  toast(`Summary language set to ${next.toUpperCase()}`, "info");
                }}
                className="p-3 rounded-xl bg-white/[0.03] border border-white/10 hover:border-white/20 text-left transition-all"
              >
                <Globe className="w-4 h-4 text-violet-400 mb-1.5" />
                <div className="text-xs font-semibold text-white">Multi-Language</div>
                <div className="text-[10px] text-slate-400 mt-0.5">Hindi, English &amp; 14+ more</div>
              </button>
            </div>

            {copilotOpen && (
              <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {copilotMessages.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Ask anything about this meeting&apos;s transcript, decisions, or tasks.</p>
                  ) : (
                    copilotMessages.map((m, i) => (
                      <div
                        key={i}
                        className={`p-2.5 rounded-xl text-xs ${
                          m.role === "user" ? "bg-blue-600/20 border border-blue-500/30 ml-4" : "bg-white/[0.04] mr-4"
                        }`}
                      >
                        <div className="whitespace-pre-wrap leading-relaxed text-slate-200">{m.text}</div>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={handleCopilotAsk} className="flex gap-2">
                  <input
                    value={copilotInput}
                    onChange={(e) => setCopilotInput(e.target.value)}
                    placeholder="Ask AI about this meeting..."
                    className="flex-1 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
                  />
                  <Button type="submit" size="sm" loading={copilotLoading}>
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                </form>
              </div>
            )}
          </Card>
        </div>
      </div>

      <EvidenceModal evidence={evidenceItem} onClose={() => setEvidenceItem(null)} />
    </div>
  );
}
