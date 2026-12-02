"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Bookmark,
  Bot,
  CheckCircle2,
  Copy,
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  GitBranch,
  Globe,
  HelpCircle,
  Info,
  MessageSquare,
  Mic,
  Monitor,
  Pause,
  Play,
  Plug,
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
  Zap,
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
  const [bottomTab, setBottomTab] = useState<"notes" | "decisions" | "actions" | "highlights" | "followup">("notes");
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [meetingTemplate, setMeetingTemplate] = useState("General Meeting");
  const [inputLevel, setInputLevel] = useState(0);
  const [autoScroll, setAutoScroll] = useState(true);
  const [transcriptLangFilter, setTranscriptLangFilter] = useState<"all" | "hi" | "en" | "other">("all");
  const lastLevelUpdateRef = useRef<number>(0);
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
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);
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
      setTitleDraft(detail.meeting.title || "");
      setMeetingTemplate(detail.meeting.template_type || "General Meeting");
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
    if (isRecording && autoScroll && transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
  }, [isRecording, autoScroll, segments.length, interimSegment?.text]);

  useEffect(() => {
    if (loading || isRecording) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    c2d.clearRect(0, 0, canvas.width, canvas.height);
    const bars = 46;
    const gap = 6;
    const barW = Math.max(6, (canvas.width - gap * (bars - 1)) / bars);
    const centerY = canvas.height / 2;
    const grad = c2d.createLinearGradient(0, 0, canvas.width, 0);
    grad.addColorStop(0, "#38BDF8");
    grad.addColorStop(0.55, "#3B82F6");
    grad.addColorStop(1, "#6366F1");
    c2d.fillStyle = grad;
    for (let i = 0; i < bars; i++) {
      const h = 4;
      const x = i * (barW + gap);
      const y = centerY - h / 2;
      c2d.beginPath();
      if (typeof c2d.roundRect === "function") {
        c2d.roundRect(x, y, barW, h, barW / 2);
      } else {
        c2d.rect(x, y, barW, h);
      }
      c2d.fill();
    }
  }, [loading, isRecording]);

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
    setInputLevel(0);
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

      const nowLevel = Date.now();
      if (nowLevel - lastLevelUpdateRef.current > 90) {
        lastLevelUpdateRef.current = nowLevel;
        setInputLevel(Math.min(100, Math.round((peak / 255) * 108)));
      }

      if (canvas) {
        const c2d = canvas.getContext("2d");
        if (c2d) {
          c2d.clearRect(0, 0, canvas.width, canvas.height);
          const bars = 46;
          const gap = 6;
          const barW = Math.max(6, (canvas.width - gap * (bars - 1)) / bars);
          const centerY = canvas.height / 2;
          const grad = c2d.createLinearGradient(0, 0, canvas.width, 0);
          grad.addColorStop(0, "#38BDF8");
          grad.addColorStop(0.55, "#3B82F6");
          grad.addColorStop(1, "#6366F1");
          c2d.fillStyle = grad;
          for (let i = 0; i < bars; i++) {
            const val = dataArray[Math.min(dataArray.length - 1, i * 3)];
            const h = Math.max(4, (val / 255) * (canvas.height - 10));
            const x = i * (barW + gap);
            const y = centerY - h / 2;
            c2d.beginPath();
            if (typeof c2d.roundRect === "function") {
              c2d.roundRect(x, y, barW, h, barW / 2);
            } else {
              c2d.rect(x, y, barW, h);
            }
            c2d.fill();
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
        mr.start(250);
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
        mr.start(250);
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
        mr.start(250);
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

  const handleUpdateMeetingField = async (patch: {
    title?: string;
    template_type?: string;
    language?: string;
    summary_language?: string;
  }) => {
    try {
      const updated = await apiRequest<Meeting>(`/api/meetings/${id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setMeeting(updated);
      if (patch.title !== undefined) setTitleDraft(updated.title);
      if (patch.template_type !== undefined) setMeetingTemplate(updated.template_type || "General Meeting");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update meeting settings", "error");
    }
  };

  const handleHighlightMoment = async () => {
    if (segments.length > 0) {
      await handleAddHighlight(segments[segments.length - 1]);
    } else {
      toast("Speak or record a segment first to highlight a moment.", "info");
    }
  };

  if (loading || !meeting) {
    return <Skeleton className="h-[600px]" />;
  }

  const token = getStoredToken();
  const audioSrc = `${API_BASE_URL}/api/meetings/${id}/audio${token ? `?token=${encodeURIComponent(token)}` : ""}`;

  const filteredSegments = segments.filter((s) => {
    const matchesSpeaker = speakerFilter === "all" || s.speaker_name === speakerFilter;
    const matchesSearch =
      !transcriptSearch.trim() ||
      s.text.toLowerCase().includes(transcriptSearch.toLowerCase()) ||
      s.speaker_name.toLowerCase().includes(transcriptSearch.toLowerCase());
    const segLang = (s.language || spokenLang || "en").toLowerCase();
    const matchesLang =
      transcriptLangFilter === "all" ||
      (transcriptLangFilter === "hi" && (segLang.startsWith("hi") || segLang === "hinglish")) ||
      (transcriptLangFilter === "en" && segLang.startsWith("en")) ||
      (transcriptLangFilter === "other" && !segLang.startsWith("hi") && !segLang.startsWith("en") && segLang !== "hinglish");
    return matchesSpeaker && matchesSearch && matchesLang;
  });

  const summary = meeting.summary_json;
  const uniqueSpeakers = Array.from(new Set(segments.map((s) => s.speaker_name)));
  const spokenLangLabels: Record<string, string> = {
    auto: "Auto-Detect (EN / HI / More)",
    en: "English",
    hi: "Hindi",
    hinglish: "Hinglish (HI + EN)",
    es: "Spanish",
    fr: "French",
    de: "German",
    pt: "Portuguese",
    ja: "Japanese",
    ko: "Korean",
    zh: "Chinese",
    ar: "Arabic",
    bn: "Bengali",
    ta: "Tamil",
    te: "Telugu",
    mr: "Marathi",
  };
  const sourceLabel =
    captureMode === "browser_tab"
      ? "Browser Tab"
      : captureMode === "mic_and_tab"
      ? "Mic + Browser Tab"
      : captureMode === "demo"
      ? "Demo Simulation"
      : "Microphone";

  return (
    <div className="space-y-4">
      {/* Top Active Recording / Status Banner */}
      {isRecording ? (
        <div className={`px-4 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs no-print ${
          isPaused
            ? "bg-amber-950/50 border-amber-500/40 text-amber-200"
            : "bg-rose-950/45 border-rose-500/40 text-rose-200"
        }`}>
          <div className="flex items-center gap-2.5 font-medium">
            <span className={`w-2 h-2 rounded-full ${isPaused ? "bg-amber-400" : "bg-rose-500 animate-pulse"}`} />
            <span>
              {isPaused
                ? "Recording is paused. Resume anytime to continue capturing audio."
                : captureMode === "browser_tab"
                ? "Recording is active. Audio from the shared browser tab is being captured. You can pause or stop at any time."
                : captureMode === "mic_and_tab"
                ? "Recording is active. Audio from your microphone and shared browser tab is being captured. You can pause or stop at any time."
                : captureMode === "demo"
                ? "Demo simulation is active. Streaming sample multi-speaker conversation."
                : "Recording is active. Audio from your microphone is being captured. You can pause or stop at any time."}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMeetRoomOpen((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-white flex items-center gap-1"
            >
              <Monitor className="w-3 h-3" /> {meetRoomOpen ? "Hide Room" : "Meet Room"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowJoinBanner((v) => !v);
                handleCopyInviteLink();
              }}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-white flex items-center gap-1"
            >
              <Users className="w-3 h-3" /> {inviteCopied ? "Copied!" : "Invite"}
            </button>
          </div>
        </div>
      ) : (
        <div className="px-4 py-2.5 rounded-xl border border-indigo-500/25 bg-[#0D1326] flex flex-wrap items-center justify-between gap-2 text-xs no-print">
          <div className="flex items-center gap-2.5 text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>
              Ready to record • Choose <strong className="text-white">Microphone</strong>, <strong className="text-white">Browser Tab</strong>, or <strong className="text-white">Mic + Browser Tab</strong> below.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setCaptureMode("demo");
                if (!consentGranted) setConsentGranted(true);
                handleStartRecording("meeting1", true, "demo");
              }}
            >
              <Sparkles className="w-3.5 h-3.5 text-violet-400" /> Run Demo
            </Button>
            <Button size="sm" variant={meetRoomOpen ? "secondary" : "outline"} onClick={() => setMeetRoomOpen((v) => !v)}>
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
              <Users className="w-3.5 h-3.5" /> {inviteCopied ? "Copied!" : "Invite"}
              {joinRequests.filter((r) => r.status === "pending").length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                  {joinRequests.filter((r) => r.status === "pending").length}
                </span>
              )}
            </Button>
          </div>
        </div>
      )}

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

      {/* Card 1: Full-Width Recording & Audio Capture Studio */}
      <Card className="p-4 sm:p-5 space-y-4 bg-[#0B1020] border-white/[0.08] no-print">
        {/* Row 1: Meeting Title + Recording Timer + Highlight Moment + Pause + Stop & Generate Notes */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="flex-1 min-w-[240px]">
            <label className="block text-[11px] font-medium text-slate-400 mb-1.5">Meeting Title</label>
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                const trimmed = titleDraft.trim();
                if (trimmed && trimmed !== meeting.title) {
                  handleUpdateMeetingField({ title: trimmed });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
              placeholder="Team Sync Meeting"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#070B16] border border-white/10 text-sm font-semibold text-white focus:outline-none focus:border-indigo-500/60"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="px-3.5 py-2 rounded-xl bg-[#070B16] border border-white/10 flex items-center gap-2.5">
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium flex items-center gap-1.5 border ${
                  isRecording
                    ? isPaused
                      ? "bg-amber-500/15 border-amber-500/30 text-amber-300"
                      : "bg-rose-500/15 border-rose-500/30 text-rose-300"
                    : "bg-white/[0.05] border-white/10 text-slate-300"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isRecording ? (isPaused ? "bg-amber-400" : "bg-rose-500 animate-pulse") : "bg-emerald-400"
                  }`}
                />
                {isRecording ? (isPaused ? "Paused" : "Recording") : "Ready"}
              </span>
              <span className="font-mono text-sm font-semibold text-white">
                {formatTimestamp(isRecording ? elapsedSeconds : meeting.duration_seconds || elapsedSeconds)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleHighlightMoment}
              className="px-3.5 py-2 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Bookmark className="w-3.5 h-3.5 text-indigo-300" /> Highlight Moment
            </button>

            {!isRecording ? (
              <Button
                size="md"
                onClick={() => {
                  if (!consentGranted) setConsentGranted(true);
                  handleStartRecording(undefined, true);
                }}
              >
                <Play className="w-3.5 h-3.5" />
                {captureMode === "demo" ? "Start Demo" : "Start Recording"}
              </Button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePauseResume}
                  className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {isPaused ? "Resume" : "Pause"}
                </button>
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-rose-600/25 transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> Stop &amp; Generate Notes
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: 3-Column Language & Template Configuration */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-medium text-slate-300 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-indigo-400" /> Transcription Language
              </label>
              <span className="px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 text-[10px] font-medium">
                {spokenLang === "auto" || spokenLang === "hinglish" ? "Multi Language" : "Single Language"}
              </span>
            </div>
            <select
              value={spokenLang}
              onChange={async (e) => {
                const nextLang = e.target.value;
                setSpokenLang(nextLang);
                handleUpdateMeetingField({ language: nextLang });
                if (isRecording) {
                  stopAllStreams();
                  setIsRecording(false);
                  setProcessingStatus("Processing");
                  await handleStartRecording(undefined, true, captureMode, nextLang);
                }
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500/60"
            >
              <option value="auto">Auto-Detect (EN / HI / More)</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish (HI + EN)</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
              <option value="pt">Portuguese</option>
              <option value="ja">Japanese</option>
              <option value="ko">Korean</option>
              <option value="zh">Chinese</option>
              <option value="ar">Arabic</option>
              <option value="bn">Bengali</option>
              <option value="ta">Tamil</option>
              <option value="te">Telugu</option>
              <option value="mr">Marathi</option>
            </select>
            <p className="text-[10px] text-slate-500 mt-1">
              You can switch transcription language anytime during recording.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" /> AI Summary Output Language
            </label>
            <select
              value={summaryLang}
              onChange={(e) => {
                const next = e.target.value;
                setSummaryLang(next);
                handleUpdateMeetingField({ summary_language: next });
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500/60"
            >
              <option value="en">Same as transcript (English)</option>
              <option value="hi">Hindi (HI)</option>
              <option value="hinglish">Hinglish</option>
              <option value="es">Spanish (ES)</option>
              <option value="fr">French (FR)</option>
              <option value="de">German (DE)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-400" /> Meeting Template
            </label>
            <select
              value={meetingTemplate}
              onChange={(e) => {
                const next = e.target.value;
                setMeetingTemplate(next);
                handleUpdateMeetingField({ template_type: next });
              }}
              className="w-full px-3 py-2 rounded-xl bg-[#070B16] border border-white/10 text-xs text-white focus:outline-none focus:border-indigo-500/60"
            >
              <option value="General Meeting">General Meeting</option>
              <option value="Team Standup">Team Standup</option>
              <option value="Client Call">Client Call</option>
              <option value="Project Kickoff">Project Kickoff</option>
              <option value="1:1 Check-in">1:1 Check-in</option>
              <option value="Technical Design Review">Technical Design Review</option>
            </select>
          </div>
        </div>

        {/* Row 3: 3-Column Audio Source Selector Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            {
              id: "microphone" as const,
              title: "Microphone",
              desc: "Capture speech from your local microphone for in-person or solo voice notes.",
              icon: Mic,
            },
            {
              id: "browser_tab" as const,
              title: "Browser Tab",
              desc: "Record audio from a Google Meet, Zoom Web, or YouTube browser tab via getDisplayMedia.",
              icon: Monitor,
            },
            {
              id: "mic_and_tab" as const,
              title: "Mic + Browser Tab",
              desc: "Mix your microphone and a shared browser tab simultaneously using Web Audio API.",
              icon: Radio,
            },
          ].map((src) => {
            const Icon = src.icon;
            const active = captureMode === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={async () => {
                  setCaptureMode(src.id);
                  if (isRecording) {
                    stopAllStreams();
                    setIsRecording(false);
                    setProcessingStatus("Processing");
                    await handleStartRecording(undefined, true, src.id);
                  }
                }}
                className={`p-3.5 rounded-xl border text-left transition-all relative ${
                  active
                    ? "bg-indigo-500/[0.10] border-indigo-500/60 shadow-lg shadow-indigo-500/10"
                    : "bg-[#070B16]/80 border-white/[0.08] hover:border-white/20"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                      active ? "bg-indigo-500/20 text-indigo-300" : "bg-white/5 text-slate-400"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                      active ? "border-indigo-400 bg-indigo-500/20" : "border-slate-600"
                    }`}
                  >
                    {active && <span className="w-2 h-2 rounded-full bg-indigo-400" />}
                  </span>
                </div>
                <div className="text-xs font-semibold text-white">{src.title}</div>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{src.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Row 4: Info Tip Banner for Chrome & Edge Tab Audio */}
        {(captureMode === "browser_tab" || captureMode === "mic_and_tab") && (
          <div className="px-3.5 py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center gap-2.5 text-[11px] text-blue-200">
            <Info className="w-4 h-4 text-blue-400 shrink-0" />
            <span>
              <strong className="text-blue-300">How to share tab audio in Chrome &amp; Edge:</strong> When the browser picker opens, select the Chrome Tab / Edge Tab option and verify the &quot;Also share tab audio&quot; toggle at the bottom is switched ON.
            </span>
          </div>
        )}

        {/* Row 5: Neon Blue-Cyan Rounded Waveform Box */}
        <div className="p-3 rounded-xl bg-[#070B16] border border-white/[0.07]">
          <canvas ref={canvasRef} width={960} height={76} className="w-full h-[76px] rounded" />
        </div>

        {/* Row 6: Input Level Bar & Lag Telemetry Pill */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
          <div className="flex items-center gap-3 flex-1 min-w-[220px] max-w-md">
            <span className="text-[11px] text-slate-400 flex items-center gap-1.5 shrink-0">
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> Input Level
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-100"
                style={{ width: `${Math.max(isRecording ? 4 : 0, inputLevel)}%` }}
              />
            </div>
            <span className="font-mono text-[11px] text-slate-300 w-9 text-right">
              {isRecording ? `${inputLevel}%` : "0%"}
            </span>
          </div>

          <div className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-mono text-[11px] flex items-center gap-1.5">
            <Zap className="w-3 h-3 text-emerald-400" />
            Lag: {latencyStats.lastMs}ms (avg {latencyStats.avgMs}ms, STT {latencyStats.p95Ms || latencyStats.lastMs}ms)
          </div>
        </div>

        {/* Row 7: Bottom Metadata & Stream Status Footer */}
        <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Source: <strong className="text-slate-200">{sourceLabel}</strong>
            </span>
            <span>
              Language: <strong className="text-indigo-300">{spokenLangLabels[spokenLang] || spokenLang}</strong>
            </span>
            <span>
              Tab: <strong className="text-slate-200">{captureMode === "microphone" ? "Mic input" : "Tab audio"}</strong>
            </span>
            <span className="font-mono text-slate-500">audio/webm;codecs=opus</span>
          </div>

          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <Wifi className={`w-3.5 h-3.5 ${wsStatus === "connected" ? "text-emerald-400" : "text-slate-500"}`} />
              <span className={wsStatus === "connected" ? "text-emerald-300" : "text-slate-400"}>
                {wsStatus === "connected" ? "Stream connected" : wsStatus === "reconnecting" ? "Reconnecting..." : "Stream standby"}
              </span>
            </span>
            <span>
              STT:{" "}
              <strong className={wsStatus === "connected" ? "text-emerald-400" : "text-slate-300"}>
                {wsStatus === "connected" ? "Connected" : `Ready (${sttProvider})`}
              </strong>
            </span>
          </div>
        </div>
      </Card>

      {/* Card 2: Full-Width Live Transcription Card */}
      <Card className="p-4 sm:p-5 space-y-3.5 bg-[#0B1020] border-white/[0.08]">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-bold text-white">Live Transcription</h2>
            <span className="text-xs text-slate-400">({filteredSegments.length} segments)</span>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            {/* Language Filter Pills */}
            <div className="flex items-center rounded-xl bg-[#070B16] border border-white/10 p-0.5 text-[11px]">
              {[
                { id: "all" as const, label: "All languages" },
                { id: "hi" as const, label: "Hindi" },
                { id: "en" as const, label: "English" },
                { id: "other" as const, label: "Other detected" },
              ].map((lf) => (
                <button
                  key={lf.id}
                  type="button"
                  onClick={() => setTranscriptLangFilter(lf.id)}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    transcriptLangFilter === lf.id
                      ? "bg-indigo-600/30 text-indigo-200 border border-indigo-500/40 font-medium"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {lf.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] flex items-center gap-1.5 transition-colors ${
                autoScroll
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                  : "bg-[#070B16] border-white/10 text-slate-300 hover:text-white"
              }`}
            >
              {autoScroll ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {autoScroll ? "Auto-scroll Live" : "Auto-scroll Paused"}
            </button>
          </div>
        </div>

        {/* Speakers Rename + Search Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 no-print">
          <div className="flex flex-wrap items-center gap-1.5">
            {uniqueSpeakers.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setSpeakerFilter("all")}
                  className={`px-2.5 py-1 rounded-full text-[11px] border ${
                    speakerFilter === "all"
                      ? "bg-indigo-600/25 border-indigo-500 text-white"
                      : "bg-white/[0.03] border-white/10 text-slate-400"
                  }`}
                >
                  All Speakers
                </button>
                {uniqueSpeakers.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSpeakerFilter(sp)}
                    className={`px-2.5 py-1 rounded-full text-[11px] border ${
                      speakerFilter === sp
                        ? "bg-indigo-600/25 border-indigo-500 text-white"
                        : "bg-white/[0.03] border-white/10 text-slate-400"
                    }`}
                  >
                    {sp}
                  </button>
                ))}
              </>
            )}

            {(speakerProfiles.length > 0 ? speakerProfiles : []).map((sp) => (
              <div
                key={`rename-${sp.speaker_label}`}
                className="px-2 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-[11px] flex items-center gap-1.5"
              >
                {editingSpeaker === sp.speaker_label ? (
                  <div className="flex items-center gap-1">
                    <input
                      value={speakerNewName}
                      onChange={(e) => setSpeakerNewName(e.target.value)}
                      className="w-20 px-1 py-0.5 rounded bg-white/10 text-white text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => handleRenameSpeaker(sp.speaker_label)}
                      className="text-emerald-300 font-semibold"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="text-slate-300">{sp.display_name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSpeaker(sp.speaker_label);
                        setSpeakerNewName(sp.display_name);
                      }}
                      className="text-slate-400 hover:text-indigo-300"
                      title="Rename speaker"
                    >
                      <Edit2 className="w-2.5 h-2.5" />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 md:w-72">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2" />
              <input
                value={transcriptSearch}
                onChange={(e) => setTranscriptSearch(e.target.value)}
                placeholder="Search transcript..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#070B16] border border-white/10 text-xs text-white"
              />
            </div>
            <button
              type="button"
              onClick={handleIdentifyVoiceSample}
              className="text-[11px] text-indigo-400 hover:underline whitespace-nowrap"
            >
              Detect Voice
            </button>
          </div>
        </div>

        {/* Transcript Segments List */}
        <div ref={transcriptScrollRef} className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
          {filteredSegments.length === 0 && !interimSegment && (
            <p className="text-xs text-slate-500 py-10 text-center">
              No transcript segments yet. Click Start Recording, Run Demo, or type a spoken line below.
            </p>
          )}

          {filteredSegments.map((seg) => {
            const urlJump = targetJump >= 0 && Math.abs(seg.start_time_seconds - targetJump) < 4;
            const isPlayingHere =
              playbackTime > 0 && playbackTime >= seg.start_time_seconds && playbackTime <= seg.end_time_seconds + 2;
            const spIdx = Math.max(0, uniqueSpeakers.indexOf(seg.speaker_name)) % 4;
            const speakerBadgeClass = [
              "bg-indigo-500/20 text-indigo-300 border-indigo-500/35",
              "bg-cyan-500/20 text-cyan-300 border-cyan-500/35",
              "bg-emerald-500/20 text-emerald-300 border-emerald-500/35",
              "bg-violet-500/20 text-violet-300 border-violet-500/35",
            ][spIdx];
            const dotClass = ["bg-indigo-400", "bg-cyan-400", "bg-emerald-400", "bg-violet-400"][spIdx];
            const langCode = (seg.language || (spokenLang === "auto" ? "EN" : spokenLang)).slice(0, 2).toUpperCase();
            const confPct = Math.round((seg.confidence || 0.98) * 100);

            return (
              <div
                key={seg.id}
                id={`seg-${Math.floor(seg.start_time_seconds)}`}
                onClick={() => seekAudioAndScroll(seg.start_time_seconds)}
                className={`group p-3.5 rounded-xl border cursor-pointer transition-colors ${
                  urlJump || isPlayingHere
                    ? "bg-indigo-500/15 border-indigo-400/50"
                    : "bg-[#0D1326] border-white/[0.07] hover:border-white/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5">
                    <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 ${speakerBadgeClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
                      {seg.speaker_name}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {formatTimestamp(seg.start_time_seconds)}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/10 text-[10px] font-mono text-indigo-300">
                      {langCode}
                    </span>
                    {seg.is_demo && <Badge tone="amber">Demo</Badge>}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-slate-500">{confPct}% conf</span>
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        handleAddHighlight(seg);
                      }}
                      className="opacity-60 group-hover:opacity-100 text-slate-400 hover:text-amber-400 flex items-center gap-1 text-[11px]"
                      title={`Bookmark as ${highlightCat}`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-sm text-slate-100 mt-2 leading-relaxed">{seg.text}</p>
              </div>
            );
          })}

          {interimSegment && (
            <div className="p-3 rounded-xl bg-indigo-500/10 border border-dashed border-indigo-500/40 text-xs">
              <span className="text-indigo-300 font-semibold">{interimSegment.speaker_name} (Partial): </span>
              <span className="text-slate-300 italic">{interimSegment.text}</span>
            </div>
          )}
        </div>

        <form onSubmit={handleSendManualLine} className="flex gap-2 pt-2 border-t border-white/[0.08] no-print">
          <select
            value={manualSpeaker}
            onChange={(e) => setManualSpeaker(e.target.value)}
            className="px-2.5 py-2 rounded-xl bg-[#070B16] border border-white/10 text-xs text-slate-200"
          >
            <option value="Speaker 1">Speaker 1</option>
            <option value="Speaker 2">Speaker 2</option>
            <option value="Speaker 3">Speaker 3</option>
          </select>
          <input
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="Add live spoken statement (e.g. 'I will finish QA by Friday')..."
            className="flex-1 px-3 py-2 rounded-xl bg-[#070B16] border border-white/10 text-xs text-white"
          />
          <Button type="submit" size="sm">
            <Send className="w-3.5 h-3.5" />
          </Button>
        </form>
      </Card>

      {/* Intelligence, Notes, Summary, Share & Copilot Grid (8 cols Left | 4 cols Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-4">

          {/* Card 2: Bottom Tabbed Intelligence (Notes | Decisions | Action Items | Highlights | Follow-Up) */}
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
                      Record a meeting or click <strong>Summarize</strong> to generate detailed notes, decisions, and action items.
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
                        <li key={i} className="leading-relaxed">{pt}</li>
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
                  <p className="text-slate-400 py-4 text-center">No decisions extracted yet. Click Summarize to extract decisions.</p>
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
                  <p className="text-slate-400 py-4 text-center">No action items extracted yet. Click Summarize to extract tasks.</p>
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
                    <button type="button" onClick={() => seekAudioAndScroll(s.timestamp_seconds)} className="flex-1 text-left min-w-0">
                      <span className="text-blue-300 font-semibold mr-2">{s.category}</span>
                      <span className="font-mono text-[10px] text-slate-400">{formatTimestamp(s.timestamp_seconds)}</span>
                      <p className="text-slate-200 truncate mt-0.5">{s.transcript_segment}</p>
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
                {highlights.length === 0 && suggestedHighlights.length === 0 && (
                  <p className="text-slate-400 py-4 text-center">Click Bookmark on any transcript line or Suggest AI Highlights.</p>
                )}
                {highlights.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => seekAudioAndScroll(h.timestamp_seconds)}
                    className="w-full text-left p-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/15 border border-amber-500/20"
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
                  <option value="pt">PT</option>
                  <option value="ja">JA</option>
                  <option value="ko">KO</option>
                  <option value="zh">ZH</option>
                  <option value="ar">AR</option>
                  <option value="bn">BN</option>
                  <option value="ta">TA</option>
                  <option value="te">TE</option>
                  <option value="mr">MR</option>
                  <option value="ur">UR</option>
                </select>
                <Button size="sm" variant="secondary" onClick={handleCopyNotes} title="Copy summary & notes">
                  <Copy className="w-3 h-3" /> Copy
                </Button>
              </div>
            </div>

            {!summary ? (
              <div className="py-4 text-center space-y-3">
                <p className="text-xs text-slate-400">
                  No AI summary generated yet. Stop recording or click Summarize below.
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
                  {Math.max(1, Math.round((isRecording ? elapsedSeconds : meeting.duration_seconds || elapsedSeconds) / 60))} min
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
                  const next = spokenLang === "auto" ? "hi" : spokenLang === "hi" ? "en" : "auto";
                  setSpokenLang(next);
                  toast(`Capture language set to ${next === "auto" ? "Auto (EN/HI/Any)" : next.toUpperCase()}`, "info");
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
                <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                  {copilotMessages.length === 0 && (
                    <p className="text-[11px] text-slate-400">
                      Ask anything about this meeting&apos;s transcript, decisions, or action items.
                    </p>
                  )}
                  {copilotMessages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl text-xs whitespace-pre-wrap ${
                        m.role === "user"
                          ? "bg-blue-600/20 border border-blue-500/30 text-white ml-4"
                          : "bg-white/[0.04] border border-white/10 text-slate-200 mr-2"
                      }`}
                    >
                      {m.text}
                    </div>
                  ))}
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
