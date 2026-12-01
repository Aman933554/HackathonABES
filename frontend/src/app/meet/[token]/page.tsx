"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  Brain,
  Captions,
  Check,
  CheckCircle2,
  Copy,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { API_BASE_URL, WS_BASE_URL } from "@/lib/api";
import { useVoiceActivity } from "@/lib/useVoiceActivity";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";

interface RoomPeer {
  peer_id: string;
  name: string;
  role: string;
  hand_raised?: boolean;
  stream?: MediaStream;
}

interface RoomChatMessage {
  id: string;
  peer_id: string;
  name: string;
  role: string;
  text: string;
  timestamp_seconds: number;
}

interface FloatingReaction {
  id: string;
  name: string;
  emoji: string;
}

interface RoomSegment {
  id: string;
  speaker_name: string;
  text: string;
  start_time_seconds: number;
  is_final: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

function RemoteVideoTile({ peer }: { peer: RoomPeer }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { isSpeaking, level } = useVoiceActivity(peer.stream, true);

  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream;
      videoRef.current.play().catch(() => {});
    }
    if (audioRef.current && peer.stream && peer.stream.getAudioTracks().length > 0) {
      audioRef.current.srcObject = peer.stream;
      audioRef.current.play().catch(() => {});
    }
  }, [peer.stream]);

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-[#0D1324] border min-h-[200px] flex flex-col items-center justify-center transition-all ${
        isSpeaking
          ? "border-emerald-400 shadow-[0_0_28px_rgba(16,185,129,0.35)] ring-1 ring-emerald-400/50"
          : "border-white/10"
      }`}
    >
      {peer.stream && peer.stream.getVideoTracks().length > 0 ? (
        <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover max-h-[250px]" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div
            className={`w-16 h-16 rounded-full bg-gradient-to-br from-violet-500/40 to-blue-500/40 border flex items-center justify-center text-xl font-bold text-white transition-transform ${
              isSpeaking ? "scale-105 border-emerald-300" : "border-white/15"
            }`}
          >
            {peer.name[0]?.toUpperCase() || "P"}
          </div>
          <span className="text-xs text-slate-400">
            {isSpeaking ? "Speaking..." : "Audio / Connected"}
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
        {peer.name} {peer.role === "host" ? "(Host)" : ""}
      </span>
      {isSpeaking && (
        <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-semibold flex items-center gap-1">
          <span className="flex items-end gap-0.5 h-3">
            <span className="w-0.5 bg-emerald-400 rounded-full animate-pulse" style={{ height: `${Math.max(30, level)}%` }} />
            <span className="w-0.5 bg-emerald-300 rounded-full animate-pulse" style={{ height: `${Math.max(55, Math.min(100, level + 20))}%` }} />
            <span className="w-0.5 bg-emerald-400 rounded-full animate-pulse" style={{ height: `${Math.max(25, level)}%` }} />
          </span>
          Voice Active
        </span>
      )}
      {peer.hand_raised && (
        <span className="absolute top-2.5 right-2.5 px-2 py-1 rounded-full bg-amber-500/90 text-slate-950 text-[11px] font-semibold flex items-center gap-1 shadow-lg">
          ✋ Hand Raised
        </span>
      )}
    </div>
  );
}

export default function GuestMeetRoomPage() {
  const { token } = useParams<{ token: string }>();

  const [meetingInfo, setMeetingInfo] = useState<{
    meeting_id: string;
    title: string;
    description: string;
    template_type: string;
    status: string;
    is_locked?: boolean;
    require_approval?: boolean;
    decisions_count?: number;
    commitments_count?: number;
    risks_count?: number;
    recent_decisions?: Array<{ id: string; title: string; status: string; speaker: string }>;
    recent_commitments?: Array<{ id: string; task_description: string; owner_name: string; deadline_label: string }>;
    recent_segments: RoomSegment[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Lobby & waiting room state
  const [guestName, setGuestName] = useState("");
  const [joined, setJoined] = useState(false);
  const [joinStatus, setJoinStatus] = useState<"idle" | "waiting" | "approved" | "rejected" | "locked" | "kicked">("idle");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Room state
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [segments, setSegments] = useState<RoomSegment[]>([]);
  const [interim, setInterim] = useState<RoomSegment | null>(null);
  const [manualLine, setManualLine] = useState("");
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [rightTab, setRightTab] = useState<"transcript" | "chat" | "catchup">("transcript");
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [elapsed, setElapsed] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Record<string, RTCPeerConnection>>({});
  const speechRef = useRef<{ stop: () => void } | null>(null);
  const elapsedRef = useRef(0);

  useEffect(() => {
    elapsedRef.current = elapsed;
  }, [elapsed]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/meet/${token}`)
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d.detail || "Invalid or expired invite link.");
        }
        return r.json();
      })
      .then((data) => {
        setMeetingInfo(data);
        setSegments(data.recent_segments || []);
      })
      .catch((err) => setErrorMsg(err.message));

    return () => {
      leaveRoom();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const leaveRoom = () => {
    try {
      speechRef.current?.stop();
    } catch {
      // ignore
    }
    Object.values(pcsRef.current).forEach((pc) => pc.close());
    pcsRef.current = {};
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    wsRef.current?.close();
    wsRef.current = null;
    setJoined(false);
  };

  const createPeerConnection = (targetPeerId: string, targetName: string, targetRole: string, ws: WebSocket) => {
    if (pcsRef.current[targetPeerId]) return pcsRef.current[targetPeerId];
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcsRef.current[targetPeerId] = pc;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: "ice-candidate",
            target_peer_id: targetPeerId,
            candidate: ev.candidate,
          })
        );
      }
    };

    pc.ontrack = (ev) => {
      const remoteStream = ev.streams[0];
      setPeers((prev) => {
        const exists = prev.some((p) => p.peer_id === targetPeerId);
        if (exists) {
          return prev.map((p) => (p.peer_id === targetPeerId ? { ...p, stream: remoteStream } : p));
        }
        return [...prev, { peer_id: targetPeerId, name: targetName, role: targetRole, stream: remoteStream }];
      });
    };

    return pc;
  };

  const connectToRoom = async (cleanName: string, reqId: string) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: camOn,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current && camOn) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
    } catch {
      // Allow joining even without hardware mic/cam
    }

    const ws = new WebSocket(
      `${WS_BASE_URL}/api/ws/meet/${token}/room?name=${encodeURIComponent(cleanName)}&role=guest&request_id=${encodeURIComponent(reqId)}`
    );
    wsRef.current = ws;

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "error") {
        setErrorMsg(msg.detail || "Unable to join meeting.");
        return;
      } else if (msg.type === "force_mute") {
        localStreamRef.current?.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
        setMicMuted(true);
        setNoticeBanner(msg.detail || "The host muted your microphone.");
        setTimeout(() => setNoticeBanner(null), 5000);
        return;
      } else if (msg.type === "kicked") {
        localStreamRef.current?.getTracks().forEach((t) => t.stop());
        Object.values(pcsRef.current).forEach((pc) => pc.close());
        ws.close();
        setJoined(false);
        setJoinStatus("kicked");
        return;
      }
      if (msg.type === "room_joined") {
        setJoined(true);
        const existing: Array<{ peer_id: string; name: string; role: string }> = msg.peers || [];
        setPeers(existing);
        for (const p of existing) {
          const pc = createPeerConnection(p.peer_id, p.name, p.role, ws);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          ws.send(JSON.stringify({ type: "offer", target_peer_id: p.peer_id, offer }));
        }
      } else if (msg.type === "peer_joined" && msg.peer) {
        setPeers((prev) =>
          prev.some((p) => p.peer_id === msg.peer.peer_id) ? prev : [...prev, msg.peer]
        );
      } else if (msg.type === "peer_left") {
        pcsRef.current[msg.peer_id]?.close();
        delete pcsRef.current[msg.peer_id];
        setPeers((prev) => prev.filter((p) => p.peer_id !== msg.peer_id));
      } else if (msg.type === "offer") {
        const pc = createPeerConnection(msg.from_peer_id, msg.from_name || "Participant", "host", ws);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        ws.send(JSON.stringify({ type: "answer", target_peer_id: msg.from_peer_id, answer }));
      } else if (msg.type === "answer") {
        const pc = pcsRef.current[msg.from_peer_id];
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
        }
      } else if (msg.type === "ice-candidate" && msg.candidate) {
        const pc = pcsRef.current[msg.from_peer_id];
        if (pc) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      } else if (msg.type === "transcript" && msg.segment) {
        const seg: RoomSegment = msg.segment;
        if (seg.is_final) {
          setInterim(null);
          setSegments((prev) => [...prev, seg]);
        } else {
          setInterim(seg);
        }
      } else if (msg.type === "reaction" && msg.emoji) {
        const rid = `${Date.now()}-${Math.random()}`;
        setReactions((prev) => [...prev.slice(-6), { id: rid, name: msg.name || "Guest", emoji: msg.emoji }]);
        setTimeout(() => {
          setReactions((prev) => prev.filter((r) => r.id !== rid));
        }, 2800);
      } else if (msg.type === "hand_raise") {
        setPeers((prev) =>
          prev.map((p) => (p.peer_id === msg.peer_id ? { ...p, hand_raised: Boolean(msg.raised) } : p))
        );
      } else if (msg.type === "chat") {
        setChatMessages((prev) => [
          ...prev,
          {
            id: msg.id || `${Date.now()}`,
            peer_id: msg.peer_id || "",
            name: msg.name || "Participant",
            role: msg.role || "guest",
            text: msg.text || "",
            timestamp_seconds: msg.timestamp_seconds || 0,
          },
        ]);
      }
    };

    // Start Web Speech API if supported
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        onend?: (() => void) | null;
        onerror?: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        onend?: (() => void) | null;
        onerror?: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (Rec) {
      try {
        const rec = new Rec();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-IN";
        rec.onresult = (ev) => {
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const res = ev.results[i];
            const txt = res[0]?.transcript?.trim();
            if (txt && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: "transcript",
                  text: txt,
                  is_final: res.isFinal,
                  start_time_seconds: elapsedRef.current,
                })
              );
            }
          }
        };
        rec.onerror = () => {};
        rec.onend = () => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              rec.start();
            } catch {
              // ignore restart race
            }
          }
        };
        rec.start();
        speechRef.current = rec;
      } catch {
        // ignore
      }
    }

    const interval = setInterval(() => setElapsed((s) => s + 1), 1000);
    ws.onclose = () => clearInterval(interval);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = guestName.trim();
    if (!cleanName) return;

    try {
      const res = await fetch(`${API_BASE_URL}/api/meet/${token}/request-join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: cleanName }),
      });
      if (res.status === 403) {
        setJoinStatus("locked");
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErrorMsg(body.detail || "Unable to request entry.");
        return;
      }
      const data: { request_id: string; status: string } = await res.json();
      setRequestId(data.request_id);
      if (data.status === "approved") {
        setJoinStatus("approved");
        await connectToRoom(cleanName, data.request_id);
      } else {
        setJoinStatus("waiting");
      }
    } catch {
      setErrorMsg("Network error connecting to meeting server.");
    }
  };

  useEffect(() => {
    if (joinStatus !== "waiting" || !requestId) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/meet/${token}/request-status/${requestId}`);
        if (!res.ok) return;
        const data: { status: string; is_locked?: boolean } = await res.json();
        if (data.status === "approved") {
          clearInterval(timer);
          setJoinStatus("approved");
          await connectToRoom(guestName.trim(), requestId);
        } else if (data.status === "rejected" || data.status === "kicked") {
          clearInterval(timer);
          setJoinStatus("rejected");
        }
      } catch {
        // retry on next tick
      }
    }, 2000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinStatus, requestId, token]);

  const toggleMic = () => {
    setMicMuted((prev) => {
      const next = !prev;
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  };

  const toggleCam = async () => {
    if (camOn) {
      localStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      setCamOn(false);
    } else {
      try {
        const vs = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        const vTrack = vs.getVideoTracks()[0];
        if (vTrack) {
          if (!localStreamRef.current) localStreamRef.current = new MediaStream();
          localStreamRef.current.addTrack(vTrack);
          Object.values(pcsRef.current).forEach((pc) => pc.addTrack(vTrack, localStreamRef.current!));
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
            localVideoRef.current.play().catch(() => {});
          }
          setCamOn(true);
        }
      } catch {
        // ignore
      }
    }
  };

  const sendManualTranscript = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualLine.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: "transcript",
        text: manualLine.trim(),
        is_final: true,
        start_time_seconds: elapsed,
        provider: "guest-text",
      })
    );
    setManualLine("");
  };

  const sendReaction = (emoji: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({ type: "reaction", emoji }));
  };

  const toggleHandRaise = () => {
    const next = !handRaised;
    setHandRaised(next);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "hand_raise", raised: next }));
    }
  };

  const sendChatMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: "chat",
        text: chatInput.trim(),
        timestamp_seconds: elapsed,
      })
    );
    setChatInput("");
  };

  const copyInviteLink = async () => {
    await navigator.clipboard.writeText(window.location.href).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  if (errorMsg) {
    return (
      <div className="min-h-screen bg-[#070A12] text-slate-100 flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-6 text-center space-y-3">
          <Brain className="w-8 h-8 text-rose-400 mx-auto" />
          <h1 className="text-lg font-bold text-white">Invite Link Unavailable</h1>
          <p className="text-sm text-slate-400">{errorMsg}</p>
        </Card>
      </div>
    );
  }

  if (!meetingInfo) {
    return (
      <div className="min-h-screen bg-[#070A12] text-slate-400 flex items-center justify-center text-sm">
        Loading VINXA AI Meeting Room...
      </div>
    );
  }

  if (!joined) {
    return (
      <div className="min-h-screen bg-[#070A12] bg-vinxa-radial bg-grid-modern text-slate-100 flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-7 space-y-5 border-blue-500/30">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div>
              <span className="font-bold text-white">VINXA AI</span>
              <span className="ml-1.5 text-xs text-blue-400">Live Meet</span>
            </div>
          </div>

          <div>
            <Badge tone="violet">{meetingInfo.template_type}</Badge>
            <h1 className="text-xl font-bold text-white mt-2">{meetingInfo.title}</h1>
            <p className="text-xs text-slate-400 mt-1">
              Join this AI-powered meeting room. Your speech is transcribed live and attributed to your name.
            </p>
          </div>

          {meetingInfo.is_locked || joinStatus === "locked" ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-center space-y-2">
              <p className="text-sm font-semibold text-rose-300">Meeting Locked</p>
              <p className="text-xs text-slate-300">
                This meeting has been locked by the host. New participants cannot enter right now.
              </p>
            </div>
          ) : joinStatus === "waiting" ? (
            <div className="p-5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-center space-y-3">
              <div className="w-8 h-8 border-2 border-blue-400/30 border-t-blue-400 rounded-full animate-spin mx-auto" />
              <p className="text-sm font-semibold text-white">Waiting for host approval...</p>
              <p className="text-xs text-slate-400">
                You will enter the meeting automatically once the host admits you.
              </p>
            </div>
          ) : joinStatus === "rejected" ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-center space-y-2">
              <p className="text-sm font-semibold text-rose-300">Your request was rejected</p>
              <p className="text-xs text-slate-400">
                The meeting host declined your request to join this session.
              </p>
            </div>
          ) : joinStatus === "kicked" ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-center space-y-2">
              <p className="text-sm font-semibold text-rose-300">Removed from meeting</p>
              <p className="text-xs text-slate-400">
                You were removed from this meeting by the host.
              </p>
            </div>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className="text-xs text-slate-300">Your Name *</label>
              <input
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="e.g. Rahul Verma"
                className="mt-1 w-full px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={camOn}
                onChange={(e) => setCamOn(e.target.checked)}
                className="accent-blue-500"
              />
              Turn on camera on join
            </label>

            <Button type="submit" className="w-full" size="lg">
              <Video className="w-4 h-4" /> {meetingInfo.require_approval === false ? "Join Meeting Now" : "Request to Join Meeting"}
            </Button>
          </form>
          )}
        </Card>
      </div>
    );
  }

  const captionSeg = interim || (segments.length > 0 ? segments[segments.length - 1] : null);

  return (
    <div className="min-h-screen bg-[#070A12] bg-vinxa-radial bg-grid-modern text-slate-100 p-4 sm:p-6 space-y-4">
      <div className="max-w-7xl mx-auto space-y-4">
        {noticeBanner && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-amber-200 text-center font-medium">
            {noticeBanner}
          </div>
        )}
        {/* Header */}
        <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-600/20">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white">{meetingInfo.title}</h1>
              <p className="text-xs text-slate-400">Connected as {guestName} • Live AI Memory Active</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-slate-300">
            <Badge tone="emerald">LIVE</Badge>
            <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10">
              <Users className="w-3.5 h-3.5 text-blue-400" /> {peers.length + 1} in room
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/10">
              {formatTimestamp(elapsed)}
            </span>
            <button
              onClick={copyInviteLink}
              className="px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 text-blue-200 font-sans font-medium flex items-center gap-1.5 transition-colors"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? "Link Copied!" : "Copy Invite Link"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Video Grid */}
          <div className="lg:col-span-8 glass-card p-4 space-y-4 relative overflow-hidden">
            {/* Floating Reactions */}
            {reactions.length > 0 && (
              <div className="pointer-events-none absolute bottom-20 left-5 z-20 flex flex-col gap-1.5">
                {reactions.map((r) => (
                  <div
                    key={r.id}
                    className="px-3 py-1 rounded-full bg-black/75 border border-white/15 text-xs text-white flex items-center gap-1.5 shadow-xl animate-bounce"
                  >
                    <span className="text-base">{r.emoji}</span>
                    <span className="text-slate-300">{r.name}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Self Tile */}
              <div className="relative rounded-2xl overflow-hidden bg-[#0D1324] border border-emerald-500/40 min-h-[210px] flex flex-col items-center justify-center">
                {camOn ? (
                  <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover max-h-[260px] scale-x-[-1]" />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center text-white font-bold text-xl shadow-lg shadow-blue-600/30">
                    {guestName[0]?.toUpperCase()}
                  </div>
                )}
                <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/70 text-[11px] text-white flex items-center gap-1.5">
                  {micMuted ? <MicOff className="w-3 h-3 text-rose-400" /> : <Mic className="w-3 h-3 text-emerald-400" />}
                  {guestName} (You)
                </span>
                {handRaised && (
                  <span className="absolute top-2.5 right-2.5 px-2 py-1 rounded-full bg-amber-500/90 text-slate-950 text-[11px] font-semibold">
                    ✋ Hand Raised
                  </span>
                )}
              </div>

              {peers.map((p) => (
                <RemoteVideoTile key={p.peer_id} peer={p} />
              ))}
            </div>

            {captionsOn && captionSeg && (
              <div className="px-4 py-2.5 rounded-xl bg-black/80 border border-white/15 text-center text-xs sm:text-sm">
                <span className="font-semibold text-blue-300 mr-2">{captionSeg.speaker_name}:</span>
                <span className="text-slate-100">{captionSeg.text}</span>
              </div>
            )}

            {/* Controls & Reactions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 bg-white/[0.04] border border-white/10 rounded-full px-2.5 py-1">
                {["👍", "👏", "🔥", "❤️", "🎉"].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => sendReaction(em)}
                    className="w-7 h-7 rounded-full hover:bg-white/10 text-sm transition-transform hover:scale-125"
                    title={`React ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={toggleMic}
                  className={`p-3 rounded-full border transition-colors ${
                    micMuted ? "bg-rose-600 border-rose-400/40 text-white" : "bg-white/[0.08] border-white/15 text-white hover:bg-white/[0.14]"
                  }`}
                  title="Mute / Unmute"
                >
                  {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  onClick={toggleCam}
                  className={`p-3 rounded-full border transition-colors ${
                    camOn ? "bg-blue-600 border-blue-400/40 text-white" : "bg-white/[0.08] border-white/15 text-slate-300 hover:bg-white/[0.14]"
                  }`}
                  title="Toggle Camera"
                >
                  {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                </button>
                <button
                  onClick={toggleHandRaise}
                  className={`p-3 rounded-full border transition-colors ${
                    handRaised ? "bg-amber-500 border-amber-300 text-slate-950" : "bg-white/[0.08] border-white/15 text-slate-300 hover:bg-white/[0.14]"
                  }`}
                  title="Raise / Lower Hand"
                >
                  <Hand className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setCaptionsOn((v) => !v)}
                  className={`p-3 rounded-full border transition-colors ${
                    captionsOn ? "bg-violet-600/80 border-violet-400/40 text-white" : "bg-white/[0.08] border-white/15 text-slate-300 hover:bg-white/[0.14]"
                  }`}
                  title="Toggle Captions"
                >
                  <Captions className="w-4 h-4" />
                </button>
                <button
                  onClick={leaveRoom}
                  className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <PhoneOff className="w-4 h-4" /> Leave
                </button>
              </div>
            </div>
          </div>

          {/* Right Panel: Transcript / Chat / AI Catch-Up */}
          <Card className="lg:col-span-4 flex flex-col h-[520px] p-4 space-y-3">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
              <button
                onClick={() => setRightTab("transcript")}
                className={`py-1.5 rounded-lg font-medium flex items-center justify-center gap-1 transition-colors ${
                  rightTab === "transcript" ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" /> Transcript
              </button>
              <button
                onClick={() => setRightTab("chat")}
                className={`py-1.5 rounded-lg font-medium flex items-center justify-center gap-1 transition-colors ${
                  rightTab === "chat" ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" /> Chat {chatMessages.length > 0 && `(${chatMessages.length})`}
              </button>
              <button
                onClick={() => setRightTab("catchup")}
                className={`py-1.5 rounded-lg font-medium flex items-center justify-center gap-1 transition-colors ${
                  rightTab === "catchup" ? "bg-violet-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                <Target className="w-3.5 h-3.5" /> AI Catch-Up
              </button>
            </div>

            {rightTab === "transcript" && (
              <>
                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {segments.length === 0 && (
                    <div className="text-center text-xs text-slate-500 py-10">
                      Speak into your mic or send a live note below — transcripts appear here in real time.
                    </div>
                  )}
                  {segments.map((s) => (
                    <div key={s.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-blue-300">{s.speaker_name}</span>
                        <span className="font-mono text-[10px] text-slate-500">{formatTimestamp(s.start_time_seconds)}</span>
                      </div>
                      <p className="text-slate-200">{s.text}</p>
                    </div>
                  ))}
                  {interim && (
                    <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-xs italic text-slate-300">
                      <strong className="text-blue-300">{interim.speaker_name}:</strong> {interim.text}
                    </div>
                  )}
                </div>

                <form onSubmit={sendManualTranscript} className="flex gap-2">
                  <input
                    value={manualLine}
                    onChange={(e) => setManualLine(e.target.value)}
                    placeholder="Speak or send a live note..."
                    className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                  <Button size="sm" type="submit">
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                </form>
              </>
            )}

            {rightTab === "chat" && (
              <>
                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {chatMessages.length === 0 && (
                    <div className="text-center text-xs text-slate-500 py-10">
                      No chat messages yet. Say hello to everyone in the meeting!
                    </div>
                  )}
                  {chatMessages.map((c) => (
                    <div key={c.id} className="p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-emerald-300">
                          {c.name} {c.role === "host" ? "(Host)" : ""}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">{formatTimestamp(c.timestamp_seconds)}</span>
                      </div>
                      <p className="text-slate-200">{c.text}</p>
                    </div>
                  ))}
                </div>

                <form onSubmit={sendChatMessage} className="flex gap-2">
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Send a chat message..."
                    className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white focus:outline-none focus:border-blue-500"
                  />
                  <Button size="sm" type="submit">
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                </form>
              </>
            )}

            {rightTab === "catchup" && (
              <div className="flex-1 overflow-y-auto space-y-3 pr-1 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-xl bg-violet-500/10 border border-violet-500/25 text-center">
                    <div className="text-base font-bold text-violet-300">{meetingInfo.decisions_count ?? 0}</div>
                    <div className="text-[10px] text-slate-400">Decisions</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-center">
                    <div className="text-base font-bold text-emerald-300">{meetingInfo.commitments_count ?? 0}</div>
                    <div className="text-[10px] text-slate-400">Promises</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-center">
                    <div className="text-base font-bold text-rose-300">{meetingInfo.risks_count ?? 0}</div>
                    <div className="text-[10px] text-slate-400">Risks</div>
                  </div>
                </div>

                {meetingInfo.recent_decisions && meetingInfo.recent_decisions.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-violet-400" /> Key Decisions So Far
                    </div>
                    {meetingInfo.recent_decisions.map((d) => (
                      <div key={d.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                        <div className="font-medium text-white">{d.title}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {d.status} • {d.speaker}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {meetingInfo.recent_commitments && meetingInfo.recent_commitments.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5 text-emerald-400" /> Action Promises
                    </div>
                    {meetingInfo.recent_commitments.map((c) => (
                      <div key={c.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07]">
                        <div className="text-slate-200">{c.task_description}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Owner: {c.owner_name} • Due: {c.deadline_label || "TBD"}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {(!meetingInfo.recent_decisions?.length && !meetingInfo.recent_commitments?.length) && (
                  <div className="text-center text-slate-500 py-8">
                    AI Catch-Up tracks Decisions, Promises, and Risks automatically as the meeting progresses.
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
