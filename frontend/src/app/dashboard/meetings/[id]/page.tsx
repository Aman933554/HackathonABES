"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Bot,
  CheckCircle2,
  Copy,
  Edit2,
  Eye,
  FileText,
  GitBranch,
  HelpCircle,
  Mic,
  Monitor,
  Pause,
  Play,
  Printer,
  Radio,
  RefreshCw,
  Search,
  Send,
  Share2,
  Sparkles,
  Square,
  Target,
  Users,
  Volume2,
  Wifi,
} from "lucide-react";
import {
  API_BASE_URL,
  apiRequest,
  CommitmentItem,
  CopilotResponse,
  DecisionRecord,
  getStoredToken,
  Highlight,
  Meeting,
  Participant,
  RiskItem,
  TranscriptSegment,
  WS_BASE_URL,
} from "@/lib/api";
import { useToast } from "@/context/ToastContext";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";
import { EvidenceData, EvidenceModal } from "@/components/ui/EvidenceModal";
import { LiveRemotePeer, MeetRoomStage } from "@/components/meetings/MeetRoomStage";
import {
  InviteAndControlModal,
  RoomActivePeerItem,
  RoomJoinRequestItem,
} from "@/components/meetings/InviteAndControlModal";
import { estimatePitchHz, extractVoiceEmbeddingFromSpectrum } from "@/lib/useVoiceActivity";
import { formatTimestamp } from "@/lib/utils";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function LiveMeetingStudioPage() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interimSegment, setInterimSegment] = useState<TranscriptSegment | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [decisions, setDecisions] = useState<DecisionRecord[]>([]);
  const [commitments, setCommitments] = useState<CommitmentItem[]>([]);
  const [risks, setRisks] = useState<RiskItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Recording state
  const [captureMode, setCaptureMode] = useState<"microphone" | "browser_tab" | "mic_and_tab" | "demo">("microphone");
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [consentGranted, setConsentGranted] = useState(false);
  const [spokenLang, setSpokenLang] = useState("auto");
  const [summaryLang, setSummaryLang] = useState("en");
  const [meetRoomOpen, setMeetRoomOpen] = useState(false);
  const [showJoinBanner, setShowJoinBanner] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [remotePeers, setRemotePeers] = useState<LiveRemotePeer[]>([]);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [liveJoinUrl, setLiveJoinUrl] = useState<string | null>(null);
  const roomWsRef = useRef<WebSocket | null>(null);
  const hostPcsRef = useRef<Record<string, RTCPeerConnection>>({});

  const handleToggleMic = () => {
    setMicMuted((prev) => {
      const next = !prev;
      streamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  };

  // Phase 1: Real-Time Performance Intelligence Telemetry
  const [wsStatus, setWsStatus] = useState<"standby" | "connected" | "reconnecting">("standby");
  const [audioConnStatus, setAudioConnStatus] = useState<"idle" | "active" | "denied">("idle");
  const [sttProvider, setSttProvider] = useState("demo-simulation");
  const [sttIsDemo, setSttIsDemo] = useState(true);
  const [diarizationStatus, setDiarizationStatus] = useState("standby");
  const [audioQuality, setAudioQuality] = useState<"Good" | "Quiet" | "Clipping" | "Standby">("Standby");
  const [processingStatus, setProcessingStatus] = useState<"Idle" | "Streaming" | "Processing" | "Deduplicated">("Idle");
  const [latencyStats, setLatencyStats] = useState<{ lastMs: number; avgMs: number; p95Ms: number; under2s: boolean }>({
    lastMs: 0,
    avgMs: 0,
    p95Ms: 0,
    under2s: true,
  });
  const [bufferedChunks, setBufferedChunks] = useState(0);

  // Phase 6: AI Meeting Playback
  const [playbackTime, setPlaybackTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [speakerFilter, setSpeakerFilter] = useState<string>("all");
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // UI & Tabs
  const [transcriptSearch, setTranscriptSearch] = useState("");
  const [activeRightTab, setActiveRightTab] = useState<"copilot" | "insights" | "summary" | "followup">("summary");
  const [highlightCat, setHighlightCat] = useState<
    "Important Decision" | "Action Item" | "Question" | "Risk" | "General Highlight"
  >("Important Decision");
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [speakerNewName, setSpeakerNewName] = useState("");
  const [summarizing, setSummarizing] = useState(false);
  const [evidenceItem, setEvidenceItem] = useState<EvidenceData | null>(null);

  // Follow-up generator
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

  // Copilot state
  const [copilotInput, setCopilotInput] = useState("");
  const [copilotMessages, setCopilotMessages] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [copilotLoading, setCopilotLoading] = useState(false);

  // Share & Room Control modal
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [hostMicStream, setHostMicStream] = useState<MediaStream | null>(null);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [requireApproval, setRequireApproval] = useState(true);
  const [joinRequests, setJoinRequests] = useState<RoomJoinRequestItem[]>([]);
  const [roomActivePeers, setRoomActivePeers] = useState<RoomActivePeerItem[]>([]);
  const [speakerProfiles, setSpeakerProfiles] = useState<
    Array<{
      id: string;
      speaker_label: string;
      display_name: string;
      color: string;
      speaking_seconds: number;
      utterance_count: number;
      confidence: number;
      is_confirmed: boolean;
      identification_status?: string;
      last_active_at?: string | null;
    }>
  >([]);
  const [speakerPrompt, setSpeakerPrompt] = useState<{
    speaker_label: string;
    display_name: string;
    confidence: number;
    message: string;
  } | null>(null);
  const [speakerPromptName, setSpeakerPromptName] = useState("");
  const [speakerMergeTarget, setSpeakerMergeTarget] = useState("");

  // Manual quick utterance & active speaker
  const [manualSpeaker, setManualSpeaker] = useState("Speaker 1");
  const manualSpeakerRef = useRef("Speaker 1");
  const [manualText, setManualText] = useState("");

  useEffect(() => {
    manualSpeakerRef.current = manualSpeaker;
  }, [manualSpeaker]);

  // Refs
  const wsRef = useRef<WebSocket | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const pendingAudioBufferRef = useRef<ArrayBuffer[]>([]);
  const webmHeaderRef = useRef<ArrayBuffer | null>(null);
  const hasWsConnectedRef = useRef<boolean>(false);
  const wsHeartbeatRef = useRef<NodeJS.Timeout | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const speechRecRef = useRef<SpeechRecognitionLike | null>(null);
  const isRecordingRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);
  const utteranceFramesRef = useRef<number[][]>([]);
  const lastFrameSampleAtRef = useRef<number>(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const elapsedRef = useRef<number>(0);

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);
  const shouldReconnectRef = useRef<boolean>(false);
  const reconnectAttemptsRef = useRef<number>(0);
  const seenKeysRef = useRef<Set<string>>(new Set());
  const autostartDoneRef = useRef<boolean>(false);

  const targetJump = Number(searchParams.get("t") || -1);

  const loadMeetingData = useCallback(async () => {
    try {
      const detail = await apiRequest<{
        meeting: Meeting;
        participants: Participant[];
        segments: TranscriptSegment[];
        highlights: Highlight[];
      }>(`/api/meetings/${id}`);
      setMeeting(detail.meeting);
      setParticipants(detail.participants);
      setSegments(detail.segments);
      detail.segments.forEach((s) => seenKeysRef.current.add(`${s.speaker_label}:${s.text.trim().toLowerCase()}`));
      setHighlights(detail.highlights);
      setCaptureMode(detail.meeting.recording_source);
      setConsentGranted(detail.meeting.consent_acknowledged);
      setSpokenLang(detail.meeting.language || "auto");
      setSummaryLang(detail.meeting.summary_language || "en");

      if (detail.meeting.latency_stats_json?.avg_ms) {
        setLatencyStats({
          lastMs: detail.meeting.latency_stats_json.last_ms || 0,
          avgMs: detail.meeting.latency_stats_json.avg_ms || 0,
          p95Ms: detail.meeting.latency_stats_json.p95_ms || 0,
          under2s: detail.meeting.latency_stats_json.under_2s_target ?? true,
        });
      }

      const [decs, comms, rks] = await Promise.all([
        apiRequest<DecisionRecord[]>(`/api/meetings/${id}/decisions`),
        apiRequest<CommitmentItem[]>(`/api/meetings/${id}/commitments`),
        apiRequest<RiskItem[]>(`/api/meetings/${id}/risks`),
      ]);
      setDecisions(decs);
      setCommitments(comms);
      setRisks(rks);
      if (detail.meeting.summary_json) {
        setActiveRightTab("summary");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load meeting", "error");
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    loadMeetingData();
    return () => {
      shouldReconnectRef.current = false;
      stopAllStreams();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMeetingData]);

  useEffect(() => {
    if (!loading && meeting && searchParams.get("autostart") === "1" && !autostartDoneRef.current && !isRecording) {
      autostartDoneRef.current = true;
      handleStartRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, meeting]);

  useEffect(() => {
    elapsedRef.current = elapsedSeconds;
  }, [elapsedSeconds]);

  useEffect(() => {
    const tParam = searchParams.get("t");
    if (!loading && tParam && audioPlayerRef.current) {
      const targetSec = Number(tParam);
      if (!Number.isNaN(targetSec) && targetSec >= 0) {
        audioPlayerRef.current.currentTime = targetSec;
        setPlaybackTime(targetSec);
      }
    }
  }, [loading, searchParams]);

  const stopAllStreams = () => {
    shouldReconnectRef.current = false;
    if (wsHeartbeatRef.current) {
      clearInterval(wsHeartbeatRef.current);
      wsHeartbeatRef.current = null;
    }
    if (timerRef.current) clearInterval(timerRef.current);
    if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    try {
      audioCtxRef.current?.close();
    } catch {
      // ignore
    }
    audioCtxRef.current = null;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setWsStatus("standby");
    setAudioConnStatus("idle");
    setAudioQuality("Standby");
    setProcessingStatus("Idle");
  };

  const connectWebSocket = (): Promise<WebSocket> => {
    return new Promise((resolve, reject) => {
      const token = getStoredToken();
      if (!token) {
        reject(new Error("Missing authentication token"));
        return;
      }
      const ws = new WebSocket(`${WS_BASE_URL}/api/ws/meetings/${id}/transcription?token=${encodeURIComponent(token)}`);
      ws.onopen = () => {
        setWsStatus("connected");
        reconnectAttemptsRef.current = 0;
        wsRef.current = ws;

        // Re-send WebM EBML header on reconnect so a fresh Deepgram stream can decode cluster chunks
        if (hasWsConnectedRef.current && webmHeaderRef.current && ws.readyState === WebSocket.OPEN) {
          ws.send(webmHeaderRef.current);
        }
        hasWsConnectedRef.current = true;

        if (wsHeartbeatRef.current) clearInterval(wsHeartbeatRef.current);
        wsHeartbeatRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, 20000);

        // Flush any buffered audio frames collected during brief reconnect
        while (pendingAudioBufferRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
          const buf = pendingAudioBufferRef.current.shift();
          if (buf) {
            ws.send(JSON.stringify({ type: "audio_meta", client_sent_at: Date.now() }));
            ws.send(buf);
          }
        }
        setBufferedChunks(0);
        resolve(ws);
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "connected") {
            setSttProvider(msg.stt_provider);
            setSttIsDemo(Boolean(msg.is_demo_provider));
            setDiarizationStatus(msg.diarization_status || "active");
          } else if (msg.type === "duplicate_skipped") {
            setProcessingStatus("Deduplicated");
          } else if (msg.type === "speaker_detected") {
            setSpeakerPrompt({
              speaker_label: msg.speaker_label,
              display_name: msg.display_name,
              confidence: msg.confidence || 0.8,
              message: msg.message || `New Speaker Detected (${msg.display_name}). Who is speaking?`,
            });
            setSpeakerPromptName(msg.display_name || msg.speaker_label);
            loadSpeakers();
          } else if (msg.type === "reaction" && msg.emoji) {
        toast(`${msg.name || "Guest"} reacted ${msg.emoji}`, "info");
      } else if (msg.type === "hand_raise") {
        setRemotePeers((prev) =>
          prev.map((p) => (p.peer_id === msg.peer_id ? { ...p, hand_raised: Boolean(msg.raised) } : p))
        );
        if (msg.raised) toast(`${msg.name || "Guest"} raised their hand ✋`, "info");
      } else if (msg.type === "join_request_new" && msg.request) {
        toast(`${msg.request.display_name} is waiting for host approval!`, "info");
        loadRoomState();
      } else if (msg.type === "join_decision" || msg.type === "meeting_lock_changed") {
        loadRoomState();
      } else if (msg.type === "transcript" && msg.segment) {
            setProcessingStatus("Streaming");
            if (msg.telemetry) {
              const clientSent = msg.telemetry.client_sent_at;
              const measuredE2E = clientSent ? Math.max(1, Date.now() - clientSent) : msg.telemetry.last_ms;
              setLatencyStats({
                lastMs: measuredE2E,
                avgMs: msg.telemetry.avg_ms || measuredE2E,
                p95Ms: msg.telemetry.p95_ms || measuredE2E,
                under2s: (msg.telemetry.avg_ms || measuredE2E) < 2000,
              });
            }
            const seg: TranscriptSegment = msg.segment;
            if (seg.is_final) {
              const dedupeKey = `${seg.speaker_label}:${seg.text.trim().toLowerCase()}`;
              if (seenKeysRef.current.has(dedupeKey)) {
                setProcessingStatus("Deduplicated");
                return;
              }
              seenKeysRef.current.add(dedupeKey);
              setInterimSegment(null);
              setSegments((prev) => [...prev, seg]);
              setParticipants((prev) => {
                if (prev.some((p) => p.speaker_label === seg.speaker_label)) return prev;
                return [
                  ...prev,
                  {
                    id: seg.speaker_label,
                    meeting_id: id,
                    speaker_label: seg.speaker_label,
                    display_name: seg.speaker_name,
                    is_verified: false,
                    speaking_seconds: 3,
                  },
                ];
              });
            } else {
              setInterimSegment(seg);
            }
          } else if (msg.type === "provider_error") {
            toast(msg.detail, "error");
          } else if (msg.type === "demo_stream_complete") {
            toast("Guided demo stream finished! Generating AI Summary...", "success");
            handleStopRecording();
          }
        } catch {
          // ignore
        }
      };
      ws.onerror = () => {
        reject(new Error("WebSocket connection error"));
      };
      ws.onclose = () => {
        if (wsHeartbeatRef.current) {
          clearInterval(wsHeartbeatRef.current);
          wsHeartbeatRef.current = null;
        }
        if (shouldReconnectRef.current) {
          reconnectAttemptsRef.current += 1;
          setWsStatus("reconnecting");
          const delay = Math.min(5000, 800 * reconnectAttemptsRef.current);
          setTimeout(() => {
            if (shouldReconnectRef.current) {
              connectWebSocket().catch(() => {});
            }
          }, delay);
        } else {
          setWsStatus("standby");
        }
      };
    });
  };

  const drawWaveformAndQuality = (stream: MediaStream) => {
    const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioContextCtor();
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyserRef.current = analyser;
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const timeArray = new Uint8Array(analyser.fftSize);
    const render = () => {
      const canvas = canvasRef.current;
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      let peak = 0;
      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
        if (dataArray[i] > peak) peak = dataArray[i];
      }
      const avg = sum / dataArray.length;
      if (avg > 4) {
        const now = Date.now();
        if (now - lastFrameSampleAtRef.current > 80) {
          lastFrameSampleAtRef.current = now;
          analyser.getByteTimeDomainData(timeArray);
          const pitchHz = estimatePitchHz(timeArray, ctx.sampleRate || 48000);
          const vec = extractVoiceEmbeddingFromSpectrum(dataArray, 24, ctx.sampleRate || 48000, pitchHz);
          utteranceFramesRef.current.push(vec);
          if (utteranceFramesRef.current.length > 45) {
            utteranceFramesRef.current.shift();
          }
        }
      }
      if (peak > 245) setAudioQuality("Clipping");
      else if (avg < 4) setAudioQuality("Quiet");
      else setAudioQuality("Good");

      if (canvas) {
        const c2d = canvas.getContext("2d");
        if (c2d) {
          c2d.clearRect(0, 0, canvas.width, canvas.height);
          const bars = 48;
          const barW = canvas.width / bars;
          for (let i = 0; i < bars; i++) {
            const val = dataArray[Math.min(dataArray.length - 1, i * 2)];
            const h = (val / 255) * canvas.height;
            c2d.fillStyle = i % 2 === 0 ? "#3B82F6" : "#8B5CF6";
            c2d.fillRect(i * barW, canvas.height - h, Math.max(2, barW - 2), h);
          }
        }
      }
      animFrameRef.current = requestAnimationFrame(render);
    };
    render();
  };

  const startWebSpeechAssist = (ws: WebSocket) => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) return;

    try {
      const rec = new Rec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = meeting?.language === "hi" ? "hi-IN" : "en-IN";
      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript?.trim();
          if (!text) continue;
          const activeWs = wsRef.current || ws;
          if (activeWs.readyState === WebSocket.OPEN) {
            let voiceEmbedding: number[] | undefined;
            if (res.isFinal) {
              if (utteranceFramesRef.current.length === 0 && analyserRef.current) {
                const bins = new Uint8Array(analyserRef.current.frequencyBinCount);
                analyserRef.current.getByteFrequencyData(bins);
                utteranceFramesRef.current.push(
                  extractVoiceEmbeddingFromSpectrum(bins, 24, audioCtxRef.current?.sampleRate || 48000)
                );
              }
              if (utteranceFramesRef.current.length > 0) {
                const frames = utteranceFramesRef.current;
                const dims = frames[0].length;
                const avgVec = new Array<number>(dims).fill(0);
                for (const f of frames) {
                  for (let k = 0; k < dims; k++) avgVec[k] += f[k];
                }
                const norm = Math.sqrt(avgVec.reduce((acc, v) => acc + v * v, 0)) || 1;
                voiceEmbedding = avgVec.map((v) => Number((v / norm).toFixed(5)));
                utteranceFramesRef.current = [];
              }
            }
            activeWs.send(
              JSON.stringify({
                type: "transcript",
                speaker_label: manualSpeakerRef.current,
                text,
                is_final: res.isFinal,
                start_time_seconds: elapsedRef.current,
                client_sent_at: Date.now(),
                provider: "web-speech-assist",
                voice_embedding: voiceEmbedding,
              })
            );
          }
        }
      };
      rec.onerror = () => {};
      rec.onend = () => {
        if (isRecordingRef.current && !isPausedRef.current) {
          try {
            rec.start();
          } catch {
            // ignore restart race
          }
        }
      };
      rec.start();
      speechRecRef.current = rec;
    } catch {
      // ignore if unsupported
    }
  };

  const handleStartRecording = async (
    demoScenario?: "meeting1" | "meeting2",
    explicitConsent?: boolean,
    overrideSource?: "microphone" | "browser_tab" | "mic_and_tab" | "demo",
    overrideLang?: string
  ) => {
    if (!consentGranted && !explicitConsent) {
      toast("Please confirm the Recording Consent Notice first.", "error");
      return;
    }

    try {
      const sourceToUse = demoScenario ? "demo" : (overrideSource ?? captureMode);
      const langToUse = overrideLang ?? spokenLang;
      const backendSource = sourceToUse === "mic_and_tab" ? "browser_tab" : sourceToUse;
      await apiRequest(
        `/api/meetings/${id}/recording/start?recording_source=${backendSource}&language=${encodeURIComponent(langToUse)}&consent_acknowledged=true`,
        {
          method: "POST",
        }
      );

      recordedChunksRef.current = [];
      pendingAudioBufferRef.current = [];
      webmHeaderRef.current = null;
      hasWsConnectedRef.current = false;
      setBufferedChunks(0);
      shouldReconnectRef.current = true;
      const ws = await connectWebSocket();
      setProcessingStatus("Streaming");

      const sendOrBufferAudioChunk = (ab: ArrayBuffer) => {
        if (!webmHeaderRef.current) {
          webmHeaderRef.current = ab;
        }
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "audio_meta", client_sent_at: Date.now() }));
          wsRef.current.send(ab);
        } else {
          pendingAudioBufferRef.current.push(ab);
          if (pendingAudioBufferRef.current.length > 30) {
            pendingAudioBufferRef.current.shift();
          }
          setBufferedChunks(pendingAudioBufferRef.current.length);
        }
      };

      if (sourceToUse === "microphone") {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: remotePeers.length > 0,
              noiseSuppression: remotePeers.length > 0,
              autoGainControl: true,
            },
          });
        } catch {
          setAudioConnStatus("denied");
          toast("Microphone permission denied. Please allow microphone access in Chrome/Edge.", "error");
          ws.close();
          return;
        }
        setAudioConnStatus("active");
        streamRef.current = stream;
        setHostMicStream(stream);
        Object.values(hostPcsRef.current).forEach((pc) => {
          stream.getTracks().forEach((t) => {
            if (!pc.getSenders().some((s) => s.track === t)) {
              pc.addTrack(t, stream);
            }
          });
        });
        drawWaveformAndQuality(stream);
        const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : undefined });
        mr.ondataavailable = async (ev) => {
          if (ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
            if (!sttIsDemo) {
              const ab = await ev.data.arrayBuffer();
              sendOrBufferAudioChunk(ab);
            }
          }
        };
        mr.start(1500);
        mediaRecorderRef.current = mr;
        if (sttIsDemo) {
          startWebSpeechAssist(ws);
          toast("Mic active! Using Browser Web Speech Assist while STT API keys are unconfigured.", "info");
        }
      } else if (sourceToUse === "browser_tab") {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
            systemAudio: "include",
          } as DisplayMediaStreamOptions);
        } catch {
          setAudioConnStatus("denied");
          setIsRecording(false);
          setProcessingStatus("Idle");
          toast("Tab capture cancelled or denied. Select a Chrome/Edge tab and check 'Share tab audio'.", "error");
          ws.close();
          return;
        }
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) {
          setAudioConnStatus("denied");
          setIsRecording(false);
          setProcessingStatus("Idle");
          toast("No audio track shared! Re-share and check 'Also share tab audio'.", "error");
          stream.getTracks().forEach((t) => t.stop());
          ws.close();
          return;
        }
        setAudioConnStatus("active");
        stream.getVideoTracks().forEach((vt) => {
          vt.onended = () => {
            toast("Browser tab sharing ended.", "info");
            handleStopRecording();
          };
        });
        const audioOnlyStream = new MediaStream(audioTracks);
        streamRef.current = stream;
        drawWaveformAndQuality(audioOnlyStream);
        const mr = new MediaRecorder(audioOnlyStream, {
          mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
            ? "audio/webm;codecs=opus"
            : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : undefined,
        });
        mr.ondataavailable = async (ev) => {
          if (ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
            if (!sttIsDemo) {
              const ab = await ev.data.arrayBuffer();
              sendOrBufferAudioChunk(ab);
            }
          }
        };
        mr.start(1000);
        mediaRecorderRef.current = mr;
      } else if (sourceToUse === "mic_and_tab") {
        let micStream: MediaStream;
        let tabStream: MediaStream;
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch {
          setAudioConnStatus("denied");
          toast("Microphone permission denied. Allow microphone access in Chrome/Edge.", "error");
          ws.close();
          return;
        }
        try {
          tabStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
            systemAudio: "include",
          } as DisplayMediaStreamOptions);
        } catch {
          micStream.getTracks().forEach((t) => t.stop());
          setAudioConnStatus("denied");
          toast("Tab capture cancelled. Select a tab and check 'Share tab audio'.", "error");
          ws.close();
          return;
        }
        const tabAudioTracks = tabStream.getAudioTracks();
        if (tabAudioTracks.length === 0) {
          micStream.getTracks().forEach((t) => t.stop());
          tabStream.getTracks().forEach((t) => t.stop());
          setAudioConnStatus("denied");
          toast("No tab audio track shared! Re-share and check 'Share tab audio'.", "error");
          ws.close();
          return;
        }
        setAudioConnStatus("active");
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const mixCtx = new AudioCtx();
        await mixCtx.resume().catch(() => {});
        const dest = mixCtx.createMediaStreamDestination();
        mixCtx.createMediaStreamSource(micStream).connect(dest);
        mixCtx.createMediaStreamSource(new MediaStream(tabAudioTracks)).connect(dest);
        const mixedStream = dest.stream;

        streamRef.current = new MediaStream([
          ...mixedStream.getAudioTracks(),
          ...tabStream.getVideoTracks(),
        ]);
        setHostMicStream(micStream);
        tabStream.getVideoTracks().forEach((vt) => {
          vt.onended = () => {
            micStream.getTracks().forEach((t) => t.stop());
            mixCtx.close().catch(() => {});
            toast("Browser tab sharing ended.", "info");
            handleStopRecording();
          };
        });
        drawWaveformAndQuality(mixedStream);
        const mr = new MediaRecorder(mixedStream, {
          mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
            ? "audio/webm;codecs=opus"
            : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : undefined,
        });
        mr.ondataavailable = async (ev) => {
          if (ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
            if (!sttIsDemo) {
              const ab = await ev.data.arrayBuffer();
              sendOrBufferAudioChunk(ab);
            }
          }
        };
        mr.start(1000);
        mediaRecorderRef.current = mr;
        if (sttIsDemo) {
          startWebSpeechAssist(ws);
          toast("Mic + Tab mixed audio active!", "info");
        }
      } else {
        setAudioConnStatus("active");
        setAudioQuality("Good");
        ws.send(JSON.stringify({ type: "run_demo_stream", scenario: demoScenario || "meeting1" }));
      }

      setIsRecording(true);
      setIsPaused(false);
      timerRef.current = setInterval(() => {
        setElapsedSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start recording", "error");
    }
  };

  const handlePauseResume = () => {
    if (!isRecording) return;
    if (isPaused) {
      mediaRecorderRef.current?.resume();
      timerRef.current = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
      setIsPaused(false);
      setProcessingStatus("Streaming");
    } else {
      mediaRecorderRef.current?.pause();
      if (timerRef.current) clearInterval(timerRef.current);
      setIsPaused(true);
      setProcessingStatus("Idle");
    }
  };

  const uploadRecordedAudioIfAny = async () => {
    if (recordedChunksRef.current.length === 0) return;
    const blob = new Blob(recordedChunksRef.current, { type: "audio/webm" });
    const form = new FormData();
    form.append("file", blob, `${id}.webm`);
    const token = getStoredToken();
    await fetch(`${API_BASE_URL}/api/meetings/${id}/audio`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    }).catch(() => {});
  };

  const handleStopRecording = async () => {
    setProcessingStatus("Processing");
    stopAllStreams();
    setIsRecording(false);
    setIsPaused(false);
    try {
      await uploadRecordedAudioIfAny();
      await apiRequest(`/api/meetings/${id}/recording/stop?duration_seconds=${elapsedRef.current}`, {
        method: "POST",
      });
      await handleGenerateSummary();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Stop failed", "error");
    }
  };

  const handleGenerateSummary = async () => {
    setSummarizing(true);
    try {
      await apiRequest(`/api/meetings/${id}/generate-summary?summary_language=${summaryLang}`, {
        method: "POST",
      });
      toast("AI Meeting Summary & Evidence-Grounded Intelligence extracted!", "success");
      await loadMeetingData();
      setActiveRightTab("summary");
      if (!shareUrl) {
        try {
          const shareRes = await apiRequest<{ share_url: string }>(`/api/meetings/${id}/share`, {
            method: "POST",
            body: JSON.stringify({ include_transcript: true, expires_in_hours: 168 }),
          });
          setShareUrl(shareRes.share_url);
        } catch {
          // non-fatal if share creation fails
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Summary failed — recording & transcript preserved for retry.", "error");
      await loadMeetingData();
    } finally {
      setSummarizing(false);
      setProcessingStatus("Idle");
    }
  };

  const handleGenerateFollowup = async () => {
    setFollowupLoading(true);
    try {
      const res = await apiRequest<{ content: string }>(`/api/meetings/${id}/generate-followup`, {
        method: "POST",
        body: JSON.stringify({ followup_type: followupType, tone: "executive" }),
      });
      setFollowupContent(res.content);
      setFollowupSubject(`Follow-Up & Action Items — ${meeting?.title || "Meeting"}`);
      setFollowupApproved(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Follow-up generation failed", "error");
    } finally {
      setFollowupLoading(false);
    }
  };

  const handleSendFollowupEmail = async () => {
    const recipients = followupRecipients
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      toast("Enter at least one recipient email address.", "error");
      return;
    }
    if (!followupApproved) {
      toast("Explicit approval is required before sending.", "error");
      return;
    }
    setFollowupSending(true);
    try {
      await apiRequest(`/api/meetings/${id}/followup/send`, {
        method: "POST",
        body: JSON.stringify({
          recipients,
          subject: followupSubject.trim() || `Follow-Up — ${meeting?.title || "Meeting"}`,
          body: followupContent,
          user_approved: followupApproved,
        }),
      });
      toast(`Follow-up email sent to ${recipients.join(", ")}`, "success");
      setFollowupApproved(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to send follow-up email", "error");
    } finally {
      setFollowupSending(false);
    }
  };

  const handleSuggestHighlights = async () => {
    setSuggestingHighlights(true);
    try {
      const res = await apiRequest<{ suggestions: typeof suggestedHighlights }>(
        `/api/meetings/${id}/highlights/suggest`,
        { method: "POST" }
      );
      setSuggestedHighlights(res.suggestions || []);
      if ((res.suggestions || []).length === 0) {
        toast("Generate an AI Summary first to get smart highlight suggestions.", "info");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not suggest highlights", "error");
    } finally {
      setSuggestingHighlights(false);
    }
  };

  const handleSaveSuggestedHighlight = async (item: (typeof suggestedHighlights)[number]) => {
    try {
      const created = await apiRequest<Highlight>(`/api/meetings/${id}/highlights`, {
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
      setSuggestedHighlights((prev) =>
        prev.filter((s) => s.transcript_segment !== item.transcript_segment)
      );
      toast(`Saved ${item.category} highlight`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save highlight", "error");
    }
  };

  const handleRenameSpeaker = async (speakerLabel: string) => {
    if (!speakerNewName.trim()) return;
    try {
      await apiRequest(`/api/meetings/${id}/speakers`, {
        method: "PATCH",
        body: JSON.stringify({ speaker_label: speakerLabel, display_name: speakerNewName.trim() }),
      });
      setEditingSpeaker(null);
      toast("Speaker renamed across transcript", "success");
      loadMeetingData();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Rename failed", "error");
    }
  };

  const handleAddHighlight = async (seg: TranscriptSegment) => {
    try {
      const created = await apiRequest<Highlight>(`/api/meetings/${id}/highlights`, {
        method: "POST",
        body: JSON.stringify({
          speaker: seg.speaker_name,
          transcript_segment: seg.text,
          category: highlightCat,
          timestamp_seconds: seg.start_time_seconds,
        }),
      });
      setHighlights((prev) => [...prev, created]);
      toast(`Bookmarked as ${highlightCat}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save highlight", "error");
    }
  };

  const handleSendManualLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    const text = manualText.trim();
    setManualText("");
    const ts = elapsedSeconds || segments.length * 10 + 5;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: "transcript",
          speaker_label: manualSpeaker,
          text,
          is_final: true,
          start_time_seconds: ts,
          client_sent_at: Date.now(),
          provider: "live-studio-input",
        })
      );
    } else {
      const seg = await apiRequest<TranscriptSegment>(`/api/meetings/${id}/segments`, {
        method: "POST",
        body: JSON.stringify({
          speaker_label: manualSpeaker,
          text,
          start_time_seconds: ts,
          end_time_seconds: ts + 4,
          provider: "live-studio-input",
        }),
      });
      setSegments((prev) => [...prev, seg]);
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
        body: JSON.stringify({ message: q, meeting_id: id }),
      });
      setCopilotMessages((prev) => [...prev, { role: "assistant", text: res.answer }]);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Copilot failed", "error");
    } finally {
      setCopilotLoading(false);
    }
  };

  const handleCreateShare = async () => {
    setSharing(true);
    try {
      const res = await apiRequest<{ share_url: string }>(`/api/meetings/${id}/share`, {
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

  const handleDownloadTxt = async () => {
    try {
      const res = await apiRequest<{ filename: string; content: string }>(`/api/meetings/${id}/export?format=txt`);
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

  const connectHostRoom = (joinToken: string) => {
    if (roomWsRef.current && roomWsRef.current.readyState === WebSocket.OPEN) return;
    const rws = new WebSocket(`${WS_BASE_URL}/api/ws/meet/${joinToken}/room?name=Host&role=host`);
    roomWsRef.current = rws;

    const getOrCreatePc = (peerId: string, peerName: string, peerRole: string) => {
      if (hostPcsRef.current[peerId]) return hostPcsRef.current[peerId];
      const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
      hostPcsRef.current[peerId] = pc;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => pc.addTrack(t, streamRef.current!));
      }
      pc.onicecandidate = (ev) => {
        if (ev.candidate && rws.readyState === WebSocket.OPEN) {
          rws.send(JSON.stringify({ type: "ice-candidate", target_peer_id: peerId, candidate: ev.candidate }));
        }
      };
      pc.ontrack = (ev) => {
        const s = ev.streams[0];
        setRemotePeers((prev) =>
          prev.some((p) => p.peer_id === peerId)
            ? prev.map((p) => (p.peer_id === peerId ? { ...p, stream: s } : p))
            : [...prev, { peer_id: peerId, name: peerName, role: peerRole, stream: s }]
        );
      };
      return pc;
    };

    rws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "room_joined") {
        setRemotePeers(msg.peers || []);
      } else if (msg.type === "peer_joined" && msg.peer) {
        toast(`${msg.peer.name} joined the meeting room!`, "info");
        setRemotePeers((prev) =>
          prev.some((p) => p.peer_id === msg.peer.peer_id) ? prev : [...prev, msg.peer]
        );
      } else if (msg.type === "peer_left") {
        hostPcsRef.current[msg.peer_id]?.close();
        delete hostPcsRef.current[msg.peer_id];
        setRemotePeers((prev) => prev.filter((p) => p.peer_id !== msg.peer_id));
      } else if (msg.type === "offer") {
        const pc = getOrCreatePc(msg.from_peer_id, msg.from_name || "Guest", "guest");
        await pc.setRemoteDescription(new RTCSessionDescription(msg.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        rws.send(JSON.stringify({ type: "answer", target_peer_id: msg.from_peer_id, answer }));
      } else if (msg.type === "answer") {
        const pc = hostPcsRef.current[msg.from_peer_id];
        if (pc) await pc.setRemoteDescription(new RTCSessionDescription(msg.answer));
      } else if (msg.type === "ice-candidate" && msg.candidate) {
        const pc = hostPcsRef.current[msg.from_peer_id];
        if (pc) await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      } else if (msg.type === "reaction" && msg.emoji) {
        toast(`${msg.name || "Guest"} reacted ${msg.emoji}`, "info");
      } else if (msg.type === "hand_raise") {
        setRemotePeers((prev) =>
          prev.map((p) => (p.peer_id === msg.peer_id ? { ...p, hand_raised: Boolean(msg.raised) } : p))
        );
        if (msg.raised) toast(`${msg.name || "Guest"} raised their hand ✋`, "info");
      } else if (msg.type === "join_request_new" && msg.request) {
        toast(`${msg.request.display_name} is waiting for host approval!`, "info");
        loadRoomState();
      } else if (msg.type === "join_decision" || msg.type === "meeting_lock_changed") {
        loadRoomState();
      } else if (msg.type === "transcript" && msg.segment) {
        const seg: TranscriptSegment = msg.segment;
        if (seg.is_final) {
          const key = `${seg.speaker_label}:${seg.text.trim().toLowerCase()}`;
          if (!seenKeysRef.current.has(key)) {
            seenKeysRef.current.add(key);
            setSegments((prev) => [...prev, seg]);
          }
        } else {
          setInterimSegment(seg);
        }
      }
    };
  };

  const loadRoomState = useCallback(async () => {
    try {
      const st = await apiRequest<{
        is_locked: boolean;
        require_approval: boolean;
        active_peers: RoomActivePeerItem[];
        join_requests: RoomJoinRequestItem[];
      }>(`/api/meetings/${id}/room-state`);
      setIsLocked(st.is_locked);
      setRequireApproval(st.require_approval);
      setRoomActivePeers(st.active_peers || []);
      setJoinRequests(st.join_requests || []);
    } catch {
      // ignore if unready
    }
  }, [id]);

  const loadSpeakers = useCallback(async () => {
    try {
      const list = await apiRequest<typeof speakerProfiles>(`/api/meetings/${id}/speakers`);
      setSpeakerProfiles(list || []);
    } catch {
      // ignore
    }
  }, [id]);

  useEffect(() => {
    loadRoomState();
    loadSpeakers();
    apiRequest<{ join_token: string; join_url: string }>(`/api/meetings/${id}/invite-link`, {
      method: "POST",
    })
      .then((res) => {
        const finalUrl =
          typeof window !== "undefined" ? `${window.location.origin}/meet/${res.join_token}` : res.join_url;
        setLiveJoinUrl(finalUrl);
        connectHostRoom(res.join_token);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleConfirmSpeakerPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!speakerPrompt) return;
    const chosen = speakerPromptName.trim() || speakerPrompt.display_name;
    try {
      await apiRequest(`/api/meetings/${id}/speakers/confirm`, {
        method: "POST",
        body: JSON.stringify({
          speaker_label: speakerPrompt.speaker_label,
          display_name: chosen,
          confirm: true,
          merge_into_label: speakerMergeTarget || null,
        }),
      });
      setManualSpeaker(speakerMergeTarget || speakerPrompt.speaker_label);
      setSpeakerPrompt(null);
      setSpeakerPromptName("");
      setSpeakerMergeTarget("");
      toast(`Confirmed speaker as ${chosen}`, "success");
      loadMeetingData();
      loadSpeakers();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not confirm speaker", "error");
    }
  };

  const handleIdentifyVoiceSample = async () => {
    const stream = streamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      toast("Start microphone recording first to sample a voice.", "error");
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      const embedding = extractVoiceEmbeddingFromSpectrum(bins, 32);
      ctx.close().catch(() => {});

      const res = await apiRequest<{
        status: string;
        confidence: number;
        needs_confirmation: boolean;
        message: string;
        speaker_profile: { speaker_label: string; display_name: string };
      }>(`/api/meetings/${id}/speakers/identify`, {
        method: "POST",
        body: JSON.stringify({ embedding, sample_seconds: 2.0, consent_granted: true }),
      });

      setManualSpeaker(res.speaker_profile.speaker_label);
      loadSpeakers();
      if (res.needs_confirmation) {
        setSpeakerPrompt({
          speaker_label: res.speaker_profile.speaker_label,
          display_name: res.speaker_profile.display_name,
          confidence: res.confidence,
          message: res.message,
        });
        setSpeakerPromptName(res.speaker_profile.display_name);
      } else {
        toast(res.message, "info");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Voice identification failed", "error");
    }
  };

  const handleCopyInviteLink = async () => {
    try {
      const res = await apiRequest<{ join_token: string; join_url: string }>(`/api/meetings/${id}/invite-link`, {
        method: "POST",
      });
      const finalJoinUrl =
        typeof window !== "undefined" ? `${window.location.origin}/meet/${res.join_token}` : res.join_url;
      setLiveJoinUrl(finalJoinUrl);
      connectHostRoom(res.join_token);
      await loadRoomState();
      setInviteModalOpen(true);
      await navigator.clipboard.writeText(finalJoinUrl).catch(() => {});
      setInviteCopied(true);
      toast("Invite link copied! Manage QR, WhatsApp, Email & Waiting Room in modal.", "success");
      setTimeout(() => setInviteCopied(false), 3000);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not generate invite link", "error");
    }
  };

  const seekAudioAndScroll = (ts: number) => {
    const el = document.getElementById(`seg-${Math.floor(ts)}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (audioPlayerRef.current) {
      audioPlayerRef.current.currentTime = ts;
      audioPlayerRef.current.play().catch(() => {});
    }
  };

  const changeSpeed = (spd: number) => {
    setPlaybackSpeed(spd);
    if (audioPlayerRef.current) {
      audioPlayerRef.current.playbackRate = spd;
    }
  };

  if (loading || !meeting) {
    return <Skeleton className="h-[600px]" />;
  }

  const token = getStoredToken();
  const audioSrc = `${API_BASE_URL}/api/meetings/${id}/audio${token ? `?token=${encodeURIComponent(token)}` : ""}`;

  const filteredSegments = segments.filter(
    (s) =>
      (speakerFilter === "all" || s.speaker_name === speakerFilter) &&
      (!transcriptSearch.trim() ||
        s.text.toLowerCase().includes(transcriptSearch.toLowerCase()) ||
        s.speaker_name.toLowerCase().includes(transcriptSearch.toLowerCase()))
  );

  const summary = meeting.summary_json;
  const uniqueSpeakers = Array.from(new Set(segments.map((s) => s.speaker_name)));

  return (
    <div className="space-y-4">
      {/* Top Studio Header */}
      <div className="glass-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold text-white truncate">{meeting.title}</h1>
            <Badge tone={isRecording ? "rose" : meeting.status === "completed" ? "emerald" : "blue"}>
              {isRecording ? (isPaused ? "Paused" : `Live • ${formatTimestamp(elapsedSeconds)}`) : meeting.status}
            </Badge>
            <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${wsStatus === "connected" ? "bg-emerald-400" : wsStatus === "reconnecting" ? "bg-amber-400 animate-pulse" : "bg-slate-500"}`} />
              {isRecording ? (wsStatus === "connected" ? `Connected (${latencyStats.lastMs}ms)` : "Reconnecting...") : `Ready (${sttProvider})`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isRecording ? (
            <Button
              size="sm"
              onClick={() => {
                if (!consentGranted) setConsentGranted(true);
                handleStartRecording(undefined, true);
              }}
            >
              <Play className="w-3.5 h-3.5" /> Start
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={handleStopRecording}>
              <Square className="w-3.5 h-3.5" /> Stop ({formatTimestamp(elapsedSeconds)})
            </Button>
          )}
          <Button
            size="sm"
            variant={meetRoomOpen ? "secondary" : "outline"}
            onClick={() => setMeetRoomOpen((v) => !v)}
          >
            <Monitor className="w-3.5 h-3.5" /> {meetRoomOpen ? "Hide Room" : "Meet Room"}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setShowJoinBanner((v) => !v);
              handleCopyInviteLink();
            }}
          >
            <Users className="w-3.5 h-3.5" />
            {inviteCopied ? "Copied!" : "Invite"}
            {joinRequests.filter((r) => r.status === "pending").length > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                {joinRequests.filter((r) => r.status === "pending").length}
              </span>
            )}
          </Button>
          <select
            value={summaryLang}
            onChange={(e) => setSummaryLang(e.target.value)}
            className="px-2 py-1.5 rounded-lg bg-[#0D1221] border border-white/10 text-xs text-slate-200"
            title="Summary Language"
          >
            <option value="en">English (EN)</option>
            <option value="hi">Hindi (HI)</option>
            <option value="hinglish">Hinglish</option>
            <option value="es">Spanish (ES)</option>
            <option value="fr">French (FR)</option>
            <option value="de">German (DE)</option>
            <option value="pt">Portuguese (PT)</option>
            <option value="ja">Japanese (JA)</option>
            <option value="ko">Korean (KO)</option>
            <option value="zh">Chinese (ZH)</option>
            <option value="ar">Arabic (AR)</option>
            <option value="bn">Bengali (BN)</option>
            <option value="ta">Tamil (TA)</option>
            <option value="te">Telugu (TE)</option>
            <option value="mr">Marathi (MR)</option>
            <option value="ur">Urdu (UR)</option>
          </select>
          <Button size="sm" variant="secondary" onClick={handleGenerateSummary} loading={summarizing}>
            <RefreshCw className="w-3.5 h-3.5" /> {summary ? "Regenerate" : "Summarize"}
          </Button>
          <Button size="sm" variant="outline" onClick={handleCreateShare} loading={sharing}>
            <Share2 className="w-3.5 h-3.5" /> Share
          </Button>
          <div className="relative">
            <Button size="sm" variant="outline" onClick={() => setExportMenuOpen((v) => !v)}>
              <Printer className="w-3.5 h-3.5" /> Export ▾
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
      </div>

      {/* Quick Meeting at a Glance Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 no-print">
        <div className="glass-card px-3.5 py-2.5 flex items-center justify-between border-l-2 border-l-blue-500">
          <span className="text-[11px] text-slate-400">Duration</span>
          <span className="text-sm font-bold font-mono text-blue-300">
            {formatTimestamp(isRecording ? elapsedSeconds : meeting.duration_seconds || elapsedSeconds)}
          </span>
        </div>
        <div className="glass-card px-3.5 py-2.5 flex items-center justify-between border-l-2 border-l-violet-500">
          <span className="text-[11px] text-slate-400">Speakers</span>
          <span className="text-sm font-bold text-violet-300">{uniqueSpeakers.length || participants.length || 0}</span>
        </div>
        <div className="glass-card px-3.5 py-2.5 flex items-center justify-between border-l-2 border-l-emerald-500">
          <span className="text-[11px] text-slate-400">Decisions</span>
          <span className="text-sm font-bold text-emerald-300">{decisions.length}</span>
        </div>
        <div className="glass-card px-3.5 py-2.5 flex items-center justify-between border-l-2 border-l-amber-500">
          <span className="text-[11px] text-slate-400">Action Items</span>
          <span className="text-sm font-bold text-amber-300">{commitments.length}</span>
        </div>
      </div>

      {/* Google Meet-Style Video, Screen Share & Participant Stage */}
      {meetRoomOpen && (
        <MeetRoomStage
          meetingTitle={meeting.title}
          isRecording={isRecording}
          isPaused={isPaused}
          elapsedSeconds={elapsedSeconds}
          micMuted={micMuted}
          onToggleMic={handleToggleMic}
          onStartMeeting={() => {
            if (!consentGranted) setConsentGranted(true);
            handleStartRecording(undefined, true);
          }}
          onStopMeeting={handleStopRecording}
          onCopyInviteLink={handleCopyInviteLink}
          inviteCopied={inviteCopied}
          remotePeers={remotePeers}
          hostMicStream={hostMicStream}
          participants={participants}
          latestSegment={segments.length > 0 ? segments[segments.length - 1] : null}
          interimSegment={interimSegment}
          decisionsCount={decisions.length}
          commitmentsCount={commitments.length}
          risksCount={risks.length}
          hasSummary={Boolean(summary)}
        />
      )}

      {showJoinBanner && liveJoinUrl && (
        <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-between gap-3 text-xs no-print">
          <span className="text-blue-200 truncate">
            Guest Join Link: <strong className="font-mono">{liveJoinUrl}</strong>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                navigator.clipboard.writeText(liveJoinUrl);
                toast("Join link copied!", "success");
              }}
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowJoinBanner(false)}>
              ×
            </Button>
          </div>
        </div>
      )}

      {shareUrl && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs no-print">
          <span className="text-emerald-200 truncate">
            Public Read-Only Link: <strong className="font-mono">{shareUrl}</strong>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                navigator.clipboard.writeText(shareUrl);
                toast("Share link copied!", "success");
              }}
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </Button>
            <Button size="sm" variant="danger" onClick={handleRevokeShare}>
              Revoke
            </Button>
          </div>
        </div>
      )}

      {!isRecording && meeting.status === "recording" && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200 no-print">
          <span>
            Previous recording session was interrupted (e.g. page refresh). Saved transcript segments ({segments.length}) are preserved — click <strong>Start</strong> to resume or <strong>Summarize</strong> to finish.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              onClick={() => {
                if (!consentGranted) setConsentGranted(true);
                handleStartRecording(undefined, true);
              }}
            >
              <Play className="w-3.5 h-3.5" /> Resume
            </Button>
            <Button size="sm" variant="secondary" onClick={handleGenerateSummary} loading={summarizing}>
              Summarize
            </Button>
          </div>
        </div>
      )}

      {meeting.summary_error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-200">
          <span>{meeting.summary_error}</span>
          <Button size="sm" variant="danger" onClick={handleGenerateSummary} loading={summarizing}>
            Retry AI Summary
          </Button>
        </div>
      )}

      {/* Synchronized AI Meeting Playback Bar (shown after recording / when audio exists) */}
      {!isRecording && (Boolean(meeting.audio_url) || meeting.status === "completed") && (
      <Card className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3 flex-1">
          <Volume2 className="w-4 h-4 text-blue-400 shrink-0" />
          <audio
            ref={audioPlayerRef}
            controls
            src={audioSrc}
            onTimeUpdate={(e) => setPlaybackTime(e.currentTarget.currentTime)}
            className="w-full h-9"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-slate-400 mr-1">Speed:</span>
          {[0.75, 1, 1.25, 1.5, 2].map((spd) => (
            <button
              key={spd}
              onClick={() => changeSpeed(spd)}
              className={`px-2 py-1 rounded-lg text-[11px] font-mono border ${
                playbackSpeed === spd
                  ? "bg-blue-600/25 border-blue-500 text-white"
                  : "bg-white/[0.03] border-white/10 text-slate-400"
              }`}
            >
              {spd}x
            </button>
          ))}
        </div>
      </Card>
      )}

      {/* New Speaker Detected / Confirmation Prompt */}
      {speakerPrompt && (
        <form
          onSubmit={handleConfirmSpeakerPrompt}
          className="glass-card p-3.5 border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print"
        >
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-amber-300">
              {speakerPrompt.message} (Confidence: {Math.round(speakerPrompt.confidence * 100)}% • Unverified acoustic match)
            </p>
            <p className="text-[11px] text-slate-300">
              Enter or confirm the speaker&apos;s name for this meeting:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {speakerProfiles.length > 1 && (
              <select
                value={speakerMergeTarget}
                onChange={(e) => {
                  setSpeakerMergeTarget(e.target.value);
                  const found = speakerProfiles.find((s) => s.speaker_label === e.target.value);
                  if (found) setSpeakerPromptName(found.display_name);
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#0D1221] border border-white/15 text-xs text-slate-200"
              >
                <option value="">New speaker ({speakerPrompt.speaker_label})</option>
                {speakerProfiles
                  .filter((s) => s.speaker_label !== speakerPrompt.speaker_label)
                  .map((s) => (
                    <option key={s.speaker_label} value={s.speaker_label}>
                      Merge into {s.display_name} ({s.speaker_label})
                    </option>
                  ))}
              </select>
            )}
            <input
              value={speakerPromptName}
              onChange={(e) => setSpeakerPromptName(e.target.value)}
              placeholder="Who is speaking?"
              className="px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-xs text-white"
            />
            <Button type="submit" size="sm">Confirm</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setSpeakerPrompt(null)}>
              Dismiss
            </Button>
          </div>
        </form>
      )}

      {/* 3-Panel Live Meeting Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANEL */}
        <Card className="lg:col-span-3 space-y-5 no-print">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Capture Controls
              </span>
              <span className="font-mono text-lg font-bold text-blue-400">
                {formatTimestamp(elapsedSeconds)}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[
                { id: "microphone", label: "Mic", icon: Mic },
                { id: "browser_tab", label: "Tab", icon: Monitor },
                { id: "mic_and_tab", label: "Mic+Tab", icon: Radio },
                { id: "demo", label: "Demo", icon: Sparkles },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    onClick={async () => {
                      const nextMode = m.id as typeof captureMode;
                      setCaptureMode(nextMode);
                      if (isRecording && nextMode !== captureMode) {
                        stopAllStreams();
                        setIsRecording(false);
                        setProcessingStatus("Processing");
                        await handleStartRecording(undefined, true, nextMode);
                      }
                    }}
                    className={`py-2 px-1 rounded-lg border text-[11px] font-medium flex flex-col items-center gap-1 ${
                      captureMode === m.id
                        ? "bg-blue-600/20 border-blue-500 text-white"
                        : "bg-white/[0.03] border-white/10 text-slate-400 hover:border-white/25"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {m.label}
                  </button>
                );
              })}
            </div>

            {captureMode === "microphone" && (
              <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/20 p-2 rounded-lg space-y-1.5">
                <p>
                  Mic mode captures your voice only. To capture YouTube/podcast or system audio, switch to <strong>Tab</strong> or <strong>Mic+Tab</strong>.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    setCaptureMode("browser_tab");
                    if (isRecording) {
                      stopAllStreams();
                      setIsRecording(false);
                      setProcessingStatus("Processing");
                    }
                    await handleStartRecording(undefined, true, "browser_tab");
                  }}
                  className="w-full py-1.5 px-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors"
                >
                  Capture YouTube / Tab Audio Now
                </button>
              </div>
            )}

            {(captureMode === "browser_tab" || captureMode === "mic_and_tab") && (
              <p className="text-[11px] text-blue-300 bg-blue-500/10 border border-blue-500/20 p-2 rounded-lg">
                In Chrome/Edge: pick the YouTube <strong>Tab</strong> (check <strong>&ldquo;Share tab audio&rdquo;</strong>), or pick <strong>Entire Screen</strong> (check <strong>&ldquo;Share system audio&rdquo;</strong>) for background apps.
              </p>
            )}

            <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={consentGranted}
                onChange={(e) => setConsentGranted(e.target.checked)}
                className="mt-0.5 accent-blue-500"
              />
              <span>Explicit recording consent acknowledged</span>
            </label>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">Spoken Language (Capture)</label>
              <select
                value={spokenLang}
                onChange={async (e) => {
                  const nextLang = e.target.value;
                  setSpokenLang(nextLang);
                  if (isRecording) {
                    stopAllStreams();
                    setIsRecording(false);
                    setProcessingStatus("Processing");
                    await handleStartRecording(undefined, true, captureMode, nextLang);
                  }
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D1221] border border-white/10 text-xs text-slate-200"
              >
                <option value="auto">Auto-Detect (Any Language: EN / HI / More)</option>
                <option value="en">English (EN)</option>
                <option value="hi">Hindi (HI)</option>
                <option value="hinglish">Hinglish (HI + EN)</option>
                <option value="es">Spanish (ES)</option>
                <option value="fr">French (FR)</option>
                <option value="de">German (DE)</option>
                <option value="pt">Portuguese (PT)</option>
                <option value="ja">Japanese (JA)</option>
                <option value="ko">Korean (KO)</option>
                <option value="zh">Chinese (ZH)</option>
                <option value="ar">Arabic (AR)</option>
                <option value="bn">Bengali (BN)</option>
                <option value="ta">Tamil (TA)</option>
                <option value="te">Telugu (TE)</option>
                <option value="mr">Marathi (MR)</option>
              </select>
            </div>

            {!isRecording ? (
              <Button
                className="w-full"
                onClick={() => {
                  if (!consentGranted) setConsentGranted(true);
                  handleStartRecording(undefined, true);
                }}
              >
                <Play className="w-4 h-4" />
                {captureMode === "demo" ? "Start Demo Transcription" : "Start Live Recording"}
              </Button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={handlePauseResume}>
                  {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  {isPaused ? "Resume" : "Pause"}
                </Button>
                <Button variant="danger" onClick={handleStopRecording}>
                  <Square className="w-4 h-4" /> Stop
                </Button>
              </div>
            )}

            <div className="p-2 rounded-xl bg-black/30 border border-white/[0.06]">
              <canvas ref={canvasRef} width={240} height={48} className="w-full h-12 rounded" />
              <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
                <span>Quality: {audioQuality}</span>
                <span>{isRecording ? "Capturing" : "Idle"}</span>
              </div>
            </div>

            {captureMode === "microphone" && (
              <div className="space-y-1.5 pt-1">
                <span className="text-[11px] font-medium text-slate-300">Speaking as (1-Mic Switcher):</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {["Speaker 1", "Speaker 2", "Speaker 3"].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setManualSpeaker(sp)}
                      className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium transition-all ${
                        manualSpeaker === sp
                          ? "bg-violet-600/25 border-violet-500 text-white"
                          : "bg-white/[0.03] border-white/10 text-slate-400 hover:text-white"
                      }`}
                    >
                      {sp}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Participants & Speaker Management */}
          <div className="space-y-2.5 pt-3 border-t border-white/[0.08]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-violet-400" /> Speakers ({speakerProfiles.length || participants.length})
              </span>
              <button
                type="button"
                onClick={handleIdentifyVoiceSample}
                className="text-[10px] text-blue-400 hover:underline font-medium"
                title="Detect speaker from live voice sample"
              >
                Detect Voice
              </button>
            </div>

            {speakerProfiles.length === 0 && participants.length === 0 ? (
              <p className="text-xs text-slate-500">Speakers appear automatically as speech is transcribed.</p>
            ) : (
              <div className="space-y-2">
                {(speakerProfiles.length > 0
                  ? speakerProfiles
                  : participants.map((p) => ({
                      id: p.id,
                      speaker_label: p.speaker_label,
                      display_name: p.display_name,
                      color: "#3B82F6",
                      speaking_seconds: p.speaking_seconds,
                      utterance_count: 1,
                      confidence: 0.9,
                      is_confirmed: p.is_verified,
                      identification_status: p.is_verified ? "confirmed" : "temporary_unconfirmed",
                      last_active_at: null,
                    }))
                ).map((sp) => {
                  const activeNowLabel =
                    (interimSegment?.speaker_label ||
                      (segments.length > 0 ? segments[segments.length - 1].speaker_label : "")) === sp.speaker_label;
                  const statusLabel =
                    sp.identification_status === "stream_identified"
                      ? "Stream-ID"
                      : sp.is_confirmed
                      ? "Confirmed"
                      : sp.identification_status === "voice_matched"
                      ? "Voice Match"
                      : "Unconfirmed";
                  return (
                  <div
                    key={sp.speaker_label}
                    className={`p-2 rounded-lg border text-xs transition-all ${
                      isRecording && activeNowLabel
                        ? "bg-emerald-500/10 border-emerald-400/50 shadow-[0_0_16px_rgba(16,185,129,0.2)]"
                        : "bg-white/[0.03] border-white/[0.06]"
                    }`}
                  >
                    {editingSpeaker === sp.speaker_label ? (
                      <div className="flex gap-1.5">
                        <input
                          value={speakerNewName}
                          onChange={(e) => setSpeakerNewName(e.target.value)}
                          className="flex-1 px-2 py-1 rounded bg-white/10 text-white text-xs"
                          placeholder="Enter name"
                        />
                        <Button size="sm" onClick={() => handleRenameSpeaker(sp.speaker_label)}>Save</Button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                            style={{ backgroundColor: sp.color || "#3B82F6" }}
                          >
                            {sp.display_name[0]?.toUpperCase() || "S"}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-white truncate flex items-center gap-1.5">
                              <span>{sp.display_name}</span>
                              {isRecording && activeNowLabel && (
                                <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-semibold animate-pulse">
                                  Speaking
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {sp.speaker_label} • {sp.speaking_seconds}s • {sp.utterance_count}x • {statusLabel} ({Math.round((sp.confidence || 0.9) * 100)}%)
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            setEditingSpeaker(sp.speaker_label);
                            setSpeakerNewName(sp.display_name);
                          }}
                          className="text-slate-400 hover:text-blue-400 shrink-0"
                          title="Rename or confirm speaker"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        {/* CENTER PANEL: Synchronized Transcript + Speaker Filter + Highlights */}
        <Card className="lg:col-span-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-white">Transcript &amp; Audio Sync</h2>
              <Badge tone={uniqueSpeakers.length > 1 ? "emerald" : "blue"}>
                {uniqueSpeakers.length || speakerProfiles.length || 0}{" "}
                {(uniqueSpeakers.length || speakerProfiles.length) === 1 ? "Speaker" : "Speakers"} Detected
              </Badge>
            </div>
            <select
              value={highlightCat}
              onChange={(e) => setHighlightCat(e.target.value as typeof highlightCat)}
              className="px-2 py-1 rounded-lg bg-[#0D1221] border border-white/10 text-[11px] text-slate-300"
            >
              <option value="Important Decision">Important Decision</option>
              <option value="Action Item">Action Item</option>
              <option value="Question">Question</option>
              <option value="Risk">Risk</option>
              <option value="General Highlight">General Highlight</option>
            </select>
          </div>

          {/* Speaker Filter Pills */}
          {uniqueSpeakers.length > 0 && (
            <div className="flex flex-wrap gap-1.5 no-print">
              <button
                onClick={() => setSpeakerFilter("all")}
                className={`px-2.5 py-1 rounded-full text-[11px] border ${
                  speakerFilter === "all" ? "bg-blue-600/25 border-blue-500 text-white" : "bg-white/[0.03] border-white/10 text-slate-400"
                }`}
              >
                All Speakers
              </button>
              {uniqueSpeakers.map((sp) => (
                <button
                  key={sp}
                  onClick={() => setSpeakerFilter(sp)}
                  className={`px-2.5 py-1 rounded-full text-[11px] border ${
                    speakerFilter === sp ? "bg-blue-600/25 border-blue-500 text-white" : "bg-white/[0.03] border-white/10 text-slate-400"
                  }`}
                >
                  {sp}
                </button>
              ))}
            </div>
          )}

          <div className="relative no-print">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={transcriptSearch}
              onChange={(e) => setTranscriptSearch(e.target.value)}
              placeholder="Search transcript by keyword or speaker..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
            />
          </div>

          <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
            {filteredSegments.length === 0 && !interimSegment && (
              <p className="text-xs text-slate-500 py-10 text-center">
                No transcript segments yet. Start recording, run Demo Stream, or enter a spoken line below.
              </p>
            )}

            {filteredSegments.map((seg) => {
              const urlJump = targetJump >= 0 && Math.abs(seg.start_time_seconds - targetJump) < 4;
              const isPlayingHere = playbackTime > 0 && playbackTime >= seg.start_time_seconds && playbackTime <= seg.end_time_seconds + 2;
              const spIdx = Math.max(0, uniqueSpeakers.indexOf(seg.speaker_name)) % 4;
              const speakerStyles = [
                { badge: "bg-blue-500/20 text-blue-300 border-blue-500/30", border: "border-l-blue-500" },
                { badge: "bg-violet-500/20 text-violet-300 border-violet-500/30", border: "border-l-violet-500" },
                { badge: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30", border: "border-l-emerald-500" },
                { badge: "bg-amber-500/20 text-amber-300 border-amber-500/30", border: "border-l-amber-500" },
              ][spIdx];
              return (
                <div
                  key={seg.id}
                  id={`seg-${Math.floor(seg.start_time_seconds)}`}
                  onClick={() => seekAudioAndScroll(seg.start_time_seconds)}
                  className={`group p-3 rounded-xl border border-l-2 ${speakerStyles.border} cursor-pointer transition-colors ${
                    urlJump || isPlayingHere
                      ? "bg-blue-500/15 border-blue-400/50"
                      : "bg-white/[0.03] border-white/[0.06] hover:border-white/15"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${speakerStyles.badge}`}>
                        {seg.speaker_name}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {formatTimestamp(seg.start_time_seconds)}
                      </span>
                      {seg.is_demo && <Badge tone="amber">Demo</Badge>}
                    </div>
                    <button
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleAddHighlight(seg);
                      }}
                      className="opacity-70 group-hover:opacity-100 text-slate-400 hover:text-amber-400 flex items-center gap-1 text-[11px]"
                      title={`Bookmark as ${highlightCat}`}
                    >
                      <Bookmark className="w-3.5 h-3.5" /> Bookmark
                    </button>
                  </div>
                  <p className="text-sm text-slate-200 mt-1.5 leading-relaxed">{seg.text}</p>
                </div>
              );
            })}

            {interimSegment && (
              <div className="p-3 rounded-xl bg-blue-500/10 border border-dashed border-blue-500/40 text-xs">
                <span className="text-blue-300 font-semibold">{interimSegment.speaker_name} (Partial): </span>
                <span className="text-slate-300 italic">{interimSegment.text}</span>
              </div>
            )}
          </div>

          <form onSubmit={handleSendManualLine} className="flex gap-2 pt-2 border-t border-white/[0.08] no-print">
            <select
              value={manualSpeaker}
              onChange={(e) => setManualSpeaker(e.target.value)}
              className="px-2 py-2 rounded-xl bg-[#0D1221] border border-white/10 text-xs text-slate-200"
            >
              <option value="Speaker 1">Speaker 1</option>
              <option value="Speaker 2">Speaker 2</option>
              <option value="Speaker 3">Speaker 3</option>
            </select>
            <input
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Add live spoken statement (e.g. 'I will finish QA by Friday')..."
              className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
            />
            <Button type="submit" size="sm">
              <Send className="w-3.5 h-3.5" />
            </Button>
          </form>

          <div className="pt-3 border-t border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <Bookmark className="w-3.5 h-3.5" /> Smart Highlights ({highlights.length})
              </h3>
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

            {suggestedHighlights.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto p-2 rounded-xl bg-blue-500/5 border border-blue-500/20">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-300">
                  AI-Suggested Highlights (Click + Save)
                </p>
                {suggestedHighlights.map((s, idx) => (
                  <div
                    key={`${s.timestamp_seconds}-${idx}`}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/[0.03] border border-white/10 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => seekAudioAndScroll(s.timestamp_seconds)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-blue-300 font-semibold">{s.category}</span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {formatTimestamp(s.timestamp_seconds)}
                        </span>
                      </div>
                      <p className="text-slate-300 truncate">{s.transcript_segment}</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveSuggestedHighlight(s)}
                      className="px-2 py-1 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-200 text-[10px] font-semibold shrink-0"
                    >
                      + Save
                    </button>
                  </div>
                ))}
              </div>
            )}

            {highlights.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {highlights.map((h) => (
                  <button
                    key={h.id}
                    onClick={() => seekAudioAndScroll(h.timestamp_seconds)}
                    className="w-full text-left p-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/20 text-xs"
                  >
                    <div className="flex justify-between">
                      <span className="font-semibold text-amber-300">{h.category}</span>
                      <span className="font-mono text-slate-400">{formatTimestamp(h.timestamp_seconds)}</span>
                    </div>
                    <p className="text-slate-200 truncate mt-0.5">{h.transcript_segment}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* RIGHT PANEL: Insights + Evidence Viewer, Summary, Follow-Ups, Copilot */}
        <Card className="lg:col-span-4 space-y-4">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-white/[0.04] border border-white/[0.08] no-print">
            {[
              { id: "summary", label: "Summary" },
              { id: "insights", label: "Actions" },
              { id: "followup", label: "Follow-Up" },
              { id: "copilot", label: "Copilot" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveRightTab(tab.id as typeof activeRightTab)}
                className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                  activeRightTab === tab.id ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeRightTab === "insights" && (
            <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-violet-300 flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5" /> Extracted Decisions ({decisions.length})
                </h3>
                {decisions.length === 0 && <p className="text-xs text-slate-500">Stop recording or generate summary to extract decisions.</p>}
                {decisions.map((d) => (
                  <div key={d.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-white">{d.title}</span>
                      <div className="flex gap-1">
                        {d.is_ambiguous && <Badge tone="rose">Ambiguous</Badge>}
                        <Badge tone={d.status === "Approved" ? "emerald" : "amber"}>{d.status}</Badge>
                      </div>
                    </div>
                    <p className="text-blue-300 font-medium">{d.decision_value}</p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-slate-400">
                        Confidence: {Math.round((d.confidence ?? 0.9) * 100)}%
                      </span>
                      <button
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
                ))}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5" /> Detected Commitments ({commitments.length})
                </h3>
                {commitments.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold text-white">{c.owner_name}</span>
                      <Badge tone={c.status === "Completed" ? "emerald" : "amber"}>{c.status}</Badge>
                    </div>
                    <p className="text-slate-300">{c.task_description}</p>
                    <div className="flex items-center justify-between pt-1 text-[11px]">
                      <span className="text-slate-500">Due: {c.deadline_label}</span>
                      <button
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
                ))}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" /> Risks & Blockers ({risks.length})
                </h3>
                {risks.map((r) => (
                  <div key={r.id} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold text-white">{r.title}</span>
                      <Badge tone={r.risk_level === "High" ? "rose" : "amber"}>{r.risk_level}</Badge>
                    </div>
                    <p className="text-slate-300">{r.explanation}</p>
                    <div className="flex items-center justify-between pt-1 text-[11px]">
                      <span className="text-[10px] text-amber-300">
                        {r.is_ai_prediction ? "AI-Predicted Risk" : "Confirmed Risk"}
                      </span>
                      <button
                        onClick={() =>
                          setEvidenceItem({
                            title: r.title,
                            entityType: "Risk",
                            meetingId: meeting.id,
                            meetingTitle: meeting.title,
                            segmentId: r.transcript_segment_id,
                            speakerId: r.speaker_id,
                            timestampSeconds: r.timestamp_seconds,
                            excerpt: r.evidence_excerpt,
                            confidence: r.confidence,
                          })
                        }
                        className="text-blue-400 hover:underline flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> Evidence
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeRightTab === "summary" && (
            <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1 text-xs">
              {!summary ? (
                <div className="text-center py-8 space-y-3">
                  <Sparkles className="w-6 h-6 text-blue-400 mx-auto" />
                  <p className="text-slate-400">No AI summary generated yet for this meeting.</p>
                  <Button size="sm" onClick={handleGenerateSummary} loading={summarizing}>
                    Generate 10-Section AI Summary
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {summary.is_demo_ai && <Badge tone="amber">Generated by Demo Local Intelligence</Badge>}
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">1. Executive Summary</h4>
                    <p className="text-slate-200 leading-relaxed">{summary.executive_summary}</p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">2. Meeting Overview</h4>
                    <p className="text-slate-300">{summary.meeting_overview}</p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">3. Key Discussion Points</h4>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {summary.key_discussion_points.map((pt, i) => <li key={i}>{pt}</li>)}
                    </ul>
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">4. Important Decisions</h4>
                    {summary.important_decisions.map((d, i) => (
                      <div key={i} className="p-2 rounded bg-white/[0.03] mb-1">
                        <strong>{d.title}</strong> ({d.status}): {d.decision_value}
                      </div>
                    ))}
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">5. Action Items & 6. Responsibilities</h4>
                    {summary.action_items.map((a, i) => (
                      <div key={i} className="p-2 rounded bg-white/[0.03] mb-1">
                        {a.title} — <strong>{a.assigned_to}</strong> ({a.deadline})
                      </div>
                    ))}
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">7. Deadlines</h4>
                    {summary.deadlines.map((dl, i) => (
                      <div key={i} className="text-slate-300">• {dl.item}: {dl.deadline} ({dl.owner})</div>
                    ))}
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">8. Unresolved Questions</h4>
                    {summary.unresolved_questions.map((q, i) => (
                      <div key={i} className="text-amber-200 flex items-start gap-1.5">
                        <HelpCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {q.question}
                      </div>
                    ))}
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">9. Risks & Blockers</h4>
                    {summary.risks_and_blockers.map((r, i) => (
                      <div key={i} className="text-rose-200">• [{r.risk_level}] {r.title}: {r.suggested_mitigation}</div>
                    ))}
                  </div>
                  <div>
                    <h4 className="font-semibold text-blue-300 mb-1">10. Recommended Next Steps</h4>
                    <ul className="list-disc pl-4 space-y-1 text-emerald-200">
                      {summary.recommended_next_steps.map((ns, i) => (
                        <li key={i} className="flex items-start gap-1"><CheckCircle2 className="w-3 h-3 mt-0.5 shrink-0" /><span>{ns}</span></li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeRightTab === "followup" && (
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
                    rows={12}
                    className="w-full p-3 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                  {followupType === "email" && (
                    <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                      <input
                        type="text"
                        value={followupRecipients}
                        onChange={(e) => setFollowupRecipients(e.target.value)}
                        placeholder="Recipients (comma-separated, e.g. alice@co.com)"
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
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      navigator.clipboard.writeText(followupContent);
                      toast("Copied follow-up draft!", "success");
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Draft
                  </Button>
                </div>
              ) : (
                <p className="text-slate-400 py-8 text-center">
                  Select a follow-up format and click Generate to create an evidence-backed communication draft.
                </p>
              )}
            </div>
          )}

          {activeRightTab === "copilot" && (
            <div className="flex flex-col h-[500px]">
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {copilotMessages.length === 0 && (
                  <p className="text-xs text-slate-400">
                    Ask anything about this meeting&apos;s transcript, decisions, or commitments.
                  </p>
                )}
                {copilotMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl text-xs whitespace-pre-wrap ${
                      m.role === "user"
                        ? "bg-blue-600/20 border border-blue-500/30 text-white ml-6"
                        : "bg-white/[0.04] border border-white/10 text-slate-200 mr-4"
                    }`}
                  >
                    {m.text}
                  </div>
                ))}
              </div>
              <form onSubmit={handleCopilotAsk} className="flex gap-2 pt-3 border-t border-white/[0.08]">
                <input
                  value={copilotInput}
                  onChange={(e) => setCopilotInput(e.target.value)}
                  placeholder="Ask Copilot about this meeting..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white"
                />
                <Button type="submit" size="sm" loading={copilotLoading}>
                  <Bot className="w-3.5 h-3.5" />
                </Button>
              </form>
            </div>
          )}
        </Card>
      </div>

      <EvidenceModal evidence={evidenceItem} onClose={() => setEvidenceItem(null)} />
      <InviteAndControlModal
        open={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        meetingId={id}
        meetingTitle={meeting.title}
        joinUrl={liveJoinUrl}
        isLocked={isLocked}
        requireApproval={requireApproval}
        joinRequests={joinRequests}
        activePeers={roomActivePeers}
        onRefreshState={loadRoomState}
      />
    </div>
  );
}
