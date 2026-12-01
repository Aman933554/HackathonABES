"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Captions,
  Check,
  CheckCircle2,
  GitBranch,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Sparkles,
  Target,
  UserPlus,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { Participant, TranscriptSegment } from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";
import { useVoiceActivity } from "@/lib/useVoiceActivity";

export interface LiveRemotePeer {
  peer_id: string;
  name: string;
  role: string;
  hand_raised?: boolean;
  stream?: MediaStream;
}

interface MeetRoomStageProps {
  meetingTitle: string;
  isRecording: boolean;
  isPaused: boolean;
  elapsedSeconds: number;
  micMuted: boolean;
  onToggleMic: () => void;
  onStartMeeting: () => void;
  onStopMeeting: () => void;
  onCopyInviteLink?: () => void;
  inviteCopied?: boolean;
  remotePeers?: LiveRemotePeer[];
  hostMicStream?: MediaStream | null;
  participants: Participant[];
  latestSegment: TranscriptSegment | null;
  interimSegment: TranscriptSegment | null;
  decisionsCount?: number;
  commitmentsCount?: number;
  risksCount?: number;
  hasSummary?: boolean;
}

function RemotePeerTile({ peer }: { peer: LiveRemotePeer }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { isSpeaking, level } = useVoiceActivity(peer.stream, true);

  useEffect(() => {
    if (ref.current && peer.stream) {
      ref.current.srcObject = peer.stream;
      ref.current.play().catch(() => {});
    }
    if (audioRef.current && peer.stream && peer.stream.getAudioTracks().length > 0) {
      audioRef.current.srcObject = peer.stream;
      audioRef.current.play().catch(() => {});
    }
  }, [peer.stream]);

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-[#0D1324] border min-h-[190px] flex flex-col items-center justify-center transition-all ${
        isSpeaking
          ? "border-emerald-400 shadow-[0_0_28px_rgba(16,185,129,0.35)] ring-1 ring-emerald-400/50"
          : "border-emerald-500/30"
      }`}
    >
      {peer.stream && peer.stream.getVideoTracks().length > 0 ? (
        <video ref={ref} autoPlay muted playsInline className="w-full h-full object-cover max-h-[220px]" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div
            className={`w-16 h-16 rounded-full bg-gradient-to-br from-emerald-500/40 to-blue-500/40 border flex items-center justify-center text-white font-bold text-xl transition-transform ${
              isSpeaking ? "scale-105 border-emerald-300" : "border-emerald-400/40"
            }`}
          >
            {peer.name[0]?.toUpperCase() || "G"}
          </div>
          <span className="text-[11px] text-emerald-300">
            {isSpeaking ? "Speaking..." : "Live Guest Connected"}
          </span>
        </div>
      )}
      <audio ref={audioRef} autoPlay playsInline className="hidden" />
      <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur text-[11px] text-white border border-white/10 flex items-center gap-1.5">
        <span
          className={`w-2 h-2 rounded-full ${
            isSpeaking ? "bg-emerald-400 animate-pulse" : "bg-slate-400"
          }`}
        />
        {peer.name} (Guest)
      </span>
      {isSpeaking && (
        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-semibold flex items-center gap-1">
          <span className="flex items-end gap-0.5 h-3">
            <span className="w-0.5 bg-emerald-400 rounded-full animate-pulse" style={{ height: `${Math.max(30, level)}%` }} />
            <span className="w-0.5 bg-emerald-300 rounded-full animate-pulse" style={{ height: `${Math.max(50, Math.min(100, level + 20))}%` }} />
            <span className="w-0.5 bg-emerald-400 rounded-full animate-pulse" style={{ height: `${Math.max(25, level)}%` }} />
          </span>
          Voice Active
        </span>
      )}
      {peer.hand_raised && (
        <span className="absolute top-2.5 right-2.5 px-2 py-1 rounded-full bg-amber-500/90 text-slate-950 text-[11px] font-semibold shadow-lg">
          ✋ Hand Raised
        </span>
      )}
    </div>
  );
}

function detectLiveCue(text: string): { label: string; tone: string } | null {
  const low = (text || "").toLowerCase();
  if (/\b(maybe|might|not sure|tentative|possibly)\b/.test(low)) {
    return { label: "Ambiguous — Won't Auto-Approve", tone: "bg-amber-500/20 text-amber-300 border-amber-500/30" };
  }
  if (/\b(approve|decided|decision|deadline|budget|finalized|lock)\b/.test(low)) {
    return { label: "Decision Signal", tone: "bg-violet-500/20 text-violet-300 border-violet-500/30" };
  }
  if (/\b(i will|i'll|we will|promise|deliver|send by|complete by)\b/.test(low)) {
    return { label: "Commitment Signal", tone: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30" };
  }
  if (/\b(risk|blocker|delay|issue|concern|fail)\b/.test(low)) {
    return { label: "Risk Signal", tone: "bg-rose-500/20 text-rose-300 border-rose-500/30" };
  }
  return null;
}

export function MeetRoomStage({
  meetingTitle,
  isRecording,
  isPaused,
  elapsedSeconds,
  micMuted,
  onToggleMic,
  onStartMeeting,
  onStopMeeting,
  onCopyInviteLink,
  inviteCopied = false,
  remotePeers = [],
  hostMicStream = null,
  participants,
  latestSegment,
  interimSegment,
  decisionsCount = 0,
  commitmentsCount = 0,
  risksCount = 0,
  hasSummary = false,
}: MeetRoomStageProps) {
  const { toast } = useToast();
  const [camOn, setCamOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);

  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const { isSpeaking: hostSpeaking, level: hostVoiceLevel } = useVoiceActivity(hostMicStream, isRecording && !micMuted);

  const stopCamera = () => {
    camStreamRef.current?.getTracks().forEach((t) => t.stop());
    camStreamRef.current = null;
    if (camVideoRef.current) camVideoRef.current.srcObject = null;
    setCamOn(false);
  };

  const stopScreen = () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    setScreenOn(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
      stopScreen();
    };
  }, []);

  const toggleCamera = async () => {
    if (camOn) {
      stopCamera();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      camStreamRef.current = stream;
      setCamOn(true);
      setTimeout(() => {
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream;
          camVideoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      toast("Camera unavailable or permission denied in browser.", "error");
    }
  };

  const toggleScreenShare = async () => {
    if (screenOn) {
      stopScreen();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = stream;
      setScreenOn(true);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        stopScreen();
      });
      setTimeout(() => {
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = stream;
          screenVideoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      toast("Screen sharing cancelled or not supported.", "info");
    }
  };

  const activeSpeaker = (interimSegment || latestSegment)?.speaker_name || "";
  const captionSeg = interimSegment || latestSegment;
  const liveCue = captionSeg ? detectLiveCue(captionSeg.text) : null;

  // 4-step guided meeting sequence
  const activeStage = hasSummary ? 4 : isRecording ? 2 : latestSegment ? 3 : 1;
  const stages = [
    { num: 1, label: "Room Ready" },
    { num: 2, label: "Live Capture" },
    { num: 3, label: "AI Memory" },
    { num: 4, label: "Follow-Up Ready" },
  ];

  const displayParticipants =
    participants.length > 0
      ? participants.slice(0, 5)
      : [
          {
            id: "demo-p1",
            meeting_id: "",
            speaker_label: "Speaker 1",
            display_name: "AI Notetaker (VINXA)",
            is_verified: true,
            speaking_seconds: 0,
          },
        ];

  return (
    <div className="glass-card overflow-hidden border-blue-500/20 no-print">
      {/* Stage Top Strip */}
      <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#0B101E]/85 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isRecording && !isPaused ? "bg-rose-500 animate-pulse" : "bg-emerald-400"
            }`}
          />
          <span className="text-xs font-semibold text-white truncate">{meetingTitle}</span>
          <Badge tone={isRecording ? "rose" : "blue"}>
            {isRecording ? (isPaused ? "PAUSED" : "LIVE MEET") : "READY"}
          </Badge>
        </div>

        {/* Live AI Memory Pulse Counters (Beyond Google Meet) */}
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/25 text-violet-300">
            <GitBranch className="w-3 h-3" /> {decisionsCount} Decisions
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-emerald-300">
            <Target className="w-3 h-3" /> {commitmentsCount} Promises
          </span>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/25 text-rose-300">
            <AlertTriangle className="w-3 h-3" /> {risksCount} Risks
          </span>
          <span className="flex items-center gap-1 text-slate-400 font-mono">
            <Users className="w-3.5 h-3.5 text-blue-400" /> {displayParticipants.length + 1}
          </span>
          <span className="text-white font-semibold font-mono">{formatTimestamp(elapsedSeconds)}</span>
        </div>
      </div>

      {/* 4-Stage Guided Style Sequence Bar */}
      <div className="px-4 py-2 border-b border-white/[0.06] bg-white/[0.015] flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {stages.map((st, idx) => {
            const done = activeStage > st.num;
            const current = activeStage === st.num;
            return (
              <React.Fragment key={st.num}>
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-all ${
                    current
                      ? "bg-blue-600/20 border-blue-500/40 text-blue-200 font-semibold"
                      : done
                      ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                      : "bg-white/[0.02] border-white/[0.06] text-slate-500"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <span className="w-4 h-4 rounded-full bg-white/10 text-[10px] flex items-center justify-center font-mono">
                      {st.num}
                    </span>
                  )}
                  <span>{st.label}</span>
                </div>
                {idx < stages.length - 1 && <span className="text-slate-600">→</span>}
              </React.Fragment>
            );
          })}
        </div>
        <span className="text-[10px] text-slate-400 hidden sm:inline">
          Autonomous Memory • Contradiction Radar • PromiseGuard Active
        </span>
      </div>

      {/* Main Video / Participant Grid */}
      <div className="relative bg-[#060911] p-4 min-h-[280px] flex flex-col justify-between gap-4">
        {screenOn ? (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 items-stretch">
            <div className="lg:col-span-3 relative rounded-2xl overflow-hidden bg-black border border-blue-500/30 aspect-video max-h-[340px] w-full flex items-center justify-center">
              <video ref={screenVideoRef} autoPlay muted playsInline className="w-full h-full object-contain" />
              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/70 text-[11px] text-blue-300 border border-blue-500/30">
                You are presenting your screen
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5">
              {/* Self Tile */}
              <div className="relative rounded-xl overflow-hidden bg-[#0D1324] border border-white/10 h-32 flex items-center justify-center">
                {camOn ? (
                  <video ref={camVideoRef} autoPlay muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center text-white font-bold text-lg">
                    Y
                  </div>
                )}
                <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/65 text-[11px] text-white flex items-center gap-1">
                  {micMuted ? <MicOff className="w-3 h-3 text-rose-400" /> : <Mic className="w-3 h-3 text-emerald-400" />}
                  You
                </span>
              </div>
              {displayParticipants.slice(0, 2).map((p) => {
                const speaking = activeSpeaker === p.display_name && isRecording;
                return (
                  <div
                    key={p.id}
                    className={`relative rounded-xl bg-[#0D1324] border h-32 flex flex-col items-center justify-center gap-1.5 transition-all ${
                      speaking ? "border-blue-400 shadow-[0_0_24px_rgba(59,130,246,0.3)]" : "border-white/10"
                    }`}
                  >
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-500/40 to-blue-500/40 border border-white/15 flex items-center justify-center text-sm font-bold text-white">
                      {p.display_name[0]?.toUpperCase() || "S"}
                    </div>
                    <span className="text-xs text-slate-200 font-medium px-2 truncate max-w-full">{p.display_name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* Local User Tile */}
            <div
              className={`relative rounded-2xl overflow-hidden bg-[#0D1324] border min-h-[190px] flex flex-col items-center justify-center transition-all ${
                hostSpeaking
                  ? "border-cyan-400 shadow-[0_0_28px_rgba(34,211,238,0.3)] ring-1 ring-cyan-400/50"
                  : isRecording && !micMuted
                  ? "border-emerald-500/50 shadow-[0_0_24px_rgba(16,185,129,0.18)]"
                  : "border-white/10"
              }`}
            >
              {hostSpeaking && (
                <span className="absolute top-2.5 left-2.5 z-10 px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-semibold flex items-center gap-1">
                  <span className="flex items-end gap-0.5 h-3">
                    <span className="w-0.5 bg-cyan-400 rounded-full animate-pulse" style={{ height: `${Math.max(30, hostVoiceLevel)}%` }} />
                    <span className="w-0.5 bg-cyan-300 rounded-full animate-pulse" style={{ height: `${Math.max(55, Math.min(100, hostVoiceLevel + 20))}%` }} />
                    <span className="w-0.5 bg-cyan-400 rounded-full animate-pulse" style={{ height: `${Math.max(25, hostVoiceLevel)}%` }} />
                  </span>
                  Speaking
                </span>
              )}
              {camOn ? (
                <video ref={camVideoRef} autoPlay muted playsInline className="w-full h-full object-cover max-h-[220px] scale-x-[-1]" />
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center text-white font-bold text-xl shadow-lg shadow-blue-600/30">
                    You
                  </div>
                  <span className="text-xs text-slate-400">Camera Off</span>
                </div>
              )}
              <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between">
                <span className="px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur text-[11px] text-white flex items-center gap-1.5 border border-white/10">
                  {micMuted ? <MicOff className="w-3 h-3 text-rose-400" /> : <Mic className="w-3 h-3 text-emerald-400" />}
                  You (Host)
                </span>
                {camOn && (
                  <span className="px-2 py-0.5 rounded bg-blue-600/80 text-[10px] text-white">HD</span>
                )}
              </div>
            </div>

            {/* Live Remote WebRTC Guests */}
            {remotePeers.map((rp) => (
              <RemotePeerTile key={rp.peer_id} peer={rp} />
            ))}

            {/* Participant / AI Tiles */}
            {displayParticipants.map((p) => {
              const speaking = activeSpeaker === p.display_name && isRecording;
              return (
                <div
                  key={p.id}
                  className={`relative rounded-2xl bg-[#0D1324] border min-h-[190px] flex flex-col items-center justify-center gap-2.5 transition-all ${
                    speaking
                      ? "border-blue-400 shadow-[0_0_30px_rgba(59,130,246,0.28)]"
                      : "border-white/10"
                  }`}
                >
                  <div
                    className={`w-16 h-16 rounded-full flex items-center justify-center text-lg font-bold text-white border ${
                      p.display_name.includes("VINXA")
                        ? "bg-gradient-to-br from-cyan-500/30 to-blue-600/40 border-blue-400/40"
                        : "bg-gradient-to-br from-violet-500/30 to-fuchsia-600/30 border-violet-400/30"
                    }`}
                  >
                    {p.display_name.includes("VINXA") ? <Sparkles className="w-6 h-6 text-blue-300" /> : p.display_name[0]?.toUpperCase()}
                  </div>
                  <div className="text-center px-3">
                    <p className="text-sm font-medium text-white truncate">{p.display_name}</p>
                    <p className="text-[11px] text-slate-400">
                      {speaking ? "Speaking..." : p.speaker_label}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Live Google Meet-style Captions Overlay + Real-Time AI Cue */}
        {captionsOn && captionSeg && (
          <div className="mx-auto max-w-2xl w-full px-4 py-2 rounded-xl bg-black/80 backdrop-blur-md border border-white/15 text-center shadow-xl space-y-1">
            <div>
              <span className="text-xs font-semibold text-blue-300 mr-2">{captionSeg.speaker_name}:</span>
              <span className="text-xs sm:text-sm text-slate-100">{captionSeg.text}</span>
            </div>
            {liveCue && (
              <div className="flex justify-center">
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${liveCue.tone}`}>
                  <Sparkles className="w-2.5 h-2.5" /> AI Detected: {liveCue.label}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Google Meet Bottom Floating Control Bar */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            onClick={onToggleMic}
            className={`p-3 rounded-full border transition-all ${
              micMuted
                ? "bg-rose-600 hover:bg-rose-500 border-rose-400/40 text-white"
                : "bg-white/[0.08] hover:bg-white/[0.15] border-white/15 text-white"
            }`}
            title={micMuted ? "Unmute Microphone" : "Mute Microphone"}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <button
            onClick={toggleCamera}
            className={`p-3 rounded-full border transition-all ${
              !camOn
                ? "bg-white/[0.08] hover:bg-white/[0.15] border-white/15 text-slate-300"
                : "bg-blue-600 hover:bg-blue-500 border-blue-400/40 text-white"
            }`}
            title={camOn ? "Turn Off Camera" : "Turn On Camera"}
          >
            {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
          </button>

          <button
            onClick={toggleScreenShare}
            className={`p-3 rounded-full border transition-all ${
              screenOn
                ? "bg-blue-600 hover:bg-blue-500 border-blue-400/40 text-white"
                : "bg-white/[0.08] hover:bg-white/[0.15] border-white/15 text-slate-300"
            }`}
            title={screenOn ? "Stop Presenting" : "Present Screen"}
          >
            {screenOn ? <MonitorOff className="w-4 h-4" /> : <MonitorUp className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setCaptionsOn((v) => !v)}
            className={`p-3 rounded-full border transition-all ${
              captionsOn
                ? "bg-violet-600/80 hover:bg-violet-500 border-violet-400/40 text-white"
                : "bg-white/[0.08] hover:bg-white/[0.15] border-white/15 text-slate-300"
            }`}
            title={captionsOn ? "Hide Live Captions" : "Show Live Captions"}
          >
            <Captions className="w-4 h-4" />
          </button>

          {onCopyInviteLink && (
            <button
              onClick={onCopyInviteLink}
              className="px-4 py-2.5 rounded-full bg-blue-600/25 hover:bg-blue-600/40 border border-blue-400/40 text-blue-200 text-xs font-semibold flex items-center gap-1.5 transition-all"
              title="Copy Live Join Link for Other People"
            >
              {inviteCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <UserPlus className="w-3.5 h-3.5" />}
              {inviteCopied ? "Invite Copied!" : "Invite People"}
            </button>
          )}

          {!isRecording ? (
            <button
              onClick={onStartMeeting}
              className="px-5 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-emerald-600/25 transition-all"
            >
              <Video className="w-4 h-4" /> Join & Start Meeting
            </button>
          ) : (
            <button
              onClick={onStopMeeting}
              className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2 shadow-lg shadow-rose-600/30 transition-all"
              title="End Meeting & Extract AI Summary"
            >
              <PhoneOff className="w-4 h-4" /> End Meeting
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
