"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FileText, Mic, Plus } from "lucide-react";
import { apiRequest, Meeting } from "@/lib/api";
import { Button, Card, Skeleton } from "@/components/ui/primitives";
import { MeetingNotesWorkspace } from "@/components/meetings/MeetingNotesWorkspace";

export default function DashboardNotesPage() {
  const searchParams = useSearchParams();
  const initialId = searchParams.get("meetingId") || "";

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialId);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<Meeting[]>("/api/meetings")
      .then((list) => {
        setMeetings(list || []);
        if (!initialId && list && list.length > 0) {
          setSelectedId(list[0].id);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [initialId]);

  if (loading) {
    return <Skeleton className="h-[500px]" />;
  }

  if (meetings.length === 0) {
    return (
      <Card className="p-8 text-center space-y-3">
        <FileText className="w-8 h-8 text-indigo-400 mx-auto" />
        <h2 className="text-base font-bold text-white">No Meetings Yet</h2>
        <p className="text-xs text-slate-400">
          Start a live meeting or run a demo to generate smart notes, decisions, and action items.
        </p>
        <Link href="/dashboard/meetings?new=1">
          <Button size="sm">
            <Plus className="w-3.5 h-3.5" /> New Meeting
          </Button>
        </Link>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[#0B1020] border border-white/[0.08] no-print">
        <div className="flex items-center gap-2.5">
          <FileText className="w-4 h-4 text-blue-400" />
          <h1 className="text-base font-bold text-white">Smart Notes &amp; Summaries</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-[#070B16] border border-white/10 text-xs text-white max-w-xs"
          >
            {meetings.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title} ({m.status})
              </option>
            ))}
          </select>

          {selectedId && (
            <Link href={`/dashboard/meetings/${selectedId}`}>
              <Button size="sm" variant="secondary">
                <Mic className="w-3.5 h-3.5" /> Open Live Studio
              </Button>
            </Link>
          )}
        </div>
      </div>

      {selectedId && <MeetingNotesWorkspace meetingId={selectedId} />}
    </div>
  );
}
