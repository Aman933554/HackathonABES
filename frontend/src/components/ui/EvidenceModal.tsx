"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, ExternalLink, FileText, ShieldCheck, X } from "lucide-react";
import { Badge, Button } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";

export interface EvidenceData {
  title: string;
  entityType: "Decision" | "Commitment" | "Risk" | "Question" | "Action Item";
  meetingId: string;
  meetingTitle?: string;
  segmentId?: string | null;
  speaker?: string;
  speakerId?: string | null;
  timestampSeconds: number;
  excerpt: string;
  confidence?: number;
  isAmbiguous?: boolean;
}

export function EvidenceModal({
  evidence,
  onClose,
}: {
  evidence: EvidenceData | null;
  onClose: () => void;
}) {
  if (!evidence) return null;
  const confPct = Math.round((evidence.confidence ?? 0.9) * 100);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="glass-panel max-w-lg w-full p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="blue">{evidence.entityType} Evidence</Badge>
              <Badge tone={confPct >= 80 ? "emerald" : confPct >= 65 ? "amber" : "rose"}>
                AI Confidence: {confPct}%
              </Badge>
              {evidence.isAmbiguous && (
                <Badge tone="rose">
                  <AlertTriangle className="w-3 h-3" /> Ambiguous Statement
                </Badge>
              )}
            </div>
            <h3 className="text-base font-bold text-white mt-2">{evidence.title}</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 rounded-xl bg-black/40 border border-white/10 space-y-2 text-xs">
          <div className="flex items-center gap-2 text-blue-300 font-semibold">
            <FileText className="w-3.5 h-3.5" /> Original Transcript Excerpt
          </div>
          <p className="text-sm text-slate-100 italic leading-relaxed">
            &ldquo;{evidence.excerpt || "No transcript excerpt linked."}&rdquo;
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs bg-white/[0.03] p-3 rounded-xl border border-white/[0.06]">
          <div>
            <span className="text-slate-400">Source Meeting:</span>
            <div className="text-white font-medium truncate">{evidence.meetingTitle || evidence.meetingId}</div>
          </div>
          <div>
            <span className="text-slate-400">Timestamp:</span>
            <div className="text-blue-300 font-mono">{formatTimestamp(evidence.timestampSeconds)}</div>
          </div>
          <div>
            <span className="text-slate-400">Speaker / ID:</span>
            <div className="text-white font-medium">
              {evidence.speaker || "Unknown"} {evidence.speakerId ? `(${evidence.speakerId})` : ""}
            </div>
          </div>
          <div>
            <span className="text-slate-400">Segment ID:</span>
            <div className="text-slate-300 font-mono truncate">{evidence.segmentId || "Auto-matched"}</div>
          </div>
        </div>

        {evidence.isAmbiguous && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>
              Ambiguity safeguard active: Uncertain wording was detected in this statement, so it cannot be
              auto-approved without explicit human confirmation.
            </span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Link href={`/dashboard/meetings/${evidence.meetingId}?t=${Math.floor(evidence.timestampSeconds)}`} onClick={onClose}>
            <Button>
              Jump to Transcript & Audio <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
