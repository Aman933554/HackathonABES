"use client";

import React, { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  Brain,
  Captions,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Sparkles,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { API_BASE_URL, WS_BASE_URL } from "@/lib/api";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { formatTimestamp } from "@/lib/utils";

interface RoomPeer {
  peer_id: string;
  name: string;
  role: string;
  stream?: MediaStream;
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
  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream;
      videoRef.current.play().catch(() => {});
    }
  }, [peer.stream]);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#0D1324] border border-white/10 min-h-[200px] flex flex-col items-center justify-center">
      {peer.stream && peer.stream.getVideoTracks().length > 0 ? (
        <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover max-h-[250px]" />
      ) : (
        <div className="flex flex-col items-center gap-2">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-violet-500/40 to-blue-500/40 border border-white/15 flex items-center justify-center text-xl font-bold text-white">
            {peer.name[0]?.toUpperCase() || "P"}
          </div>
          <span className="text-xs text-slate-400">Audio / Connected</span>
        </div>
      )}
      {peer.stream && peer.stream.getVideoTracks().length === 0 && (
        <audio ref={videoRef as unknown as React.RefObject<HTMLAudioElement>} autoPlay />
      )}
      <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur text-[11px] text-white border border-white/10">
        {peer.name} {peer.role === "host" ? "(Host)" : ""}
      </span>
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
    recent_segments: RoomSegment[];
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Lobby state
  const [guestName, setGuestName] = useState("");
  const [joined, setJoined] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);

  // Room state
  const [peers, setPeers] = useState<RoomPeer[]>([]);
  const [segments, setSegments] = useState<RoomSegment[]>([]);
  const [interim, setInterim] = useState<RoomSegment | null>(null);
  const [manualLine, setManualLine] = useState("");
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
    fetch(`${API_BASE_URL}/api/meetings/invite/${token}`)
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

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = guestName.trim();
    if (!cleanName) return;

    // Acquire mic/camera gracefully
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
      `${WS_BASE_URL}/api/ws/meet/${token}/room?name=${encodeURIComponent(cleanName)}&role=guest`
    );
    wsRef.current = ws;

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);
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
      }
    };

    // Start Web Speech API if supported
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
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
        rec.start();
        speechRef.current = rec;
      } catch {
        // ignore
      }
    }

    const interval = setInterval(() => setElapsed((s) => s + 1), 1000);
    ws.onclose = () => clearInterval(interval);
  };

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
              <Video className="w-4 h-4" /> Join Meeting Now
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  const captionSeg = interim || (segments.length > 0 ? segments[segments.length - 1] : null);

  return (
    <div className="min-h-screen bg-[#070A12] text-slate-100 p-4 sm:p-6 space-y-4">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Header */}
        <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Brain className="w-5 h-5 text-blue-400" />
            <div>
              <h1 className="text-base font-bold text-white">{meetingInfo.title}</h1>
              <p className="text-xs text-slate-400">Connected as {guestName} • Live AI Memory Active</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono text-slate-300">
            <Badge tone="emerald">CONNECTED</Badge>
            <span className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-blue-400" /> {peers.length + 1} in room
            </span>
            <span>{formatTimestamp(elapsed)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Video Grid */}
          <div className="lg:col-span-8 glass-card p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Self Tile */}
              <div className="relative rounded-2xl overflow-hidden bg-[#0D1324] border border-emerald-500/40 min-h-[200px] flex flex-col items-center justify-center">
                {camOn ? (
                  <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover max-h-[250px] scale-x-[-1]" />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center text-white font-bold text-xl">
                    {guestName[0]?.toUpperCase()}
                  </div>
                )}
                <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/70 text-[11px] text-white flex items-center gap-1.5">
                  {micMuted ? <MicOff className="w-3 h-3 text-rose-400" /> : <Mic className="w-3 h-3 text-emerald-400" />}
                  {guestName} (You)
                </span>
              </div>

              {peers.map((p) => (
                <RemoteVideoTile key={p.peer_id} peer={p} />
              ))}
            </div>

            {captionsOn && captionSeg && (
              <div className="px-4 py-2 rounded-xl bg-black/80 border border-white/15 text-center text-xs sm:text-sm">
                <span className="font-semibold text-blue-300 mr-2">{captionSeg.speaker_name}:</span>
                <span className="text-slate-100">{captionSeg.text}</span>
              </div>
            )}

            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                onClick={toggleMic}
                className={`p-3 rounded-full border ${
                  micMuted ? "bg-rose-600 border-rose-400/40 text-white" : "bg-white/[0.08] border-white/15 text-white"
                }`}
                title="Mute / Unmute"
              >
                {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                onClick={toggleCam}
                className={`p-3 rounded-full border ${
                  camOn ? "bg-blue-600 border-blue-400/40 text-white" : "bg-white/[0.08] border-white/15 text-slate-300"
                }`}
                title="Toggle Camera"
              >
                {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setCaptionsOn((v) => !v)}
                className={`p-3 rounded-full border ${
                  captionsOn ? "bg-violet-600/80 border-violet-400/40 text-white" : "bg-white/[0.08] border-white/15 text-slate-300"
                }`}
                title="Toggle Captions"
              >
                <Captions className="w-4 h-4" />
              </button>
              <button
                onClick={leaveRoom}
                className="px-5 py-2.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-2"
              >
                <PhoneOff className="w-4 h-4" /> Leave Meeting
              </button>
            </div>
          </div>

          {/* Shared Live Transcript */}
          <Card className="lg:col-span-4 flex flex-col h-[500px] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-blue-400" /> Shared Live Transcript
              </span>
              <span className="text-[11px] text-slate-400">{segments.length} lines</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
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
                className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
              />
              <Button size="sm" type="submit">
                <Send className="w-3.5 h-3.5" />
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}
