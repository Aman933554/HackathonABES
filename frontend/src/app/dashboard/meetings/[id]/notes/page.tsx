"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Mic, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/primitives";
import { MeetingNotesWorkspace } from "@/components/meetings/MeetingNotesWorkspace";

export default function MeetingNotesPage() {
  const { id } = useParams<{ id: string }>();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#0B1020] border border-white/[0.08] no-print">
        <div className="flex items-center gap-3">
          <Link
            href={`/dashboard/meetings/${id}`}
            className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-300 hover:text-white transition-colors"
            title="Back to Live Studio"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <h1 className="text-base font-bold text-white">Smart Notes &amp; AI Intelligence</h1>
            </div>
            <p className="text-[11px] text-slate-400">
              Detailed notes, decisions, action items, highlights, follow-ups, sharing &amp; Ask AI
            </p>
          </div>
        </div>

        <Link href={`/dashboard/meetings/${id}`}>
          <Button size="sm" variant="secondary">
            <Mic className="w-3.5 h-3.5" /> Open Live Studio
          </Button>
        </Link>
      </div>

      <MeetingNotesWorkspace meetingId={id} />
    </div>
  );
}
