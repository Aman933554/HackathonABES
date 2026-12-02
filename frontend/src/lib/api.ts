const resolvedHost =
  typeof window !== "undefined" ? window.location.hostname : "localhost";
const isHttps =
  typeof window !== "undefined" && window.location.protocol === "https:";
const isLocalHost =
  resolvedHost === "localhost" || resolvedHost === "127.0.0.1";

const defaultApiUrl = isLocalHost
  ? `http://${resolvedHost}:8000`
  : "https://hackathonabes.onrender.com";
const defaultWsUrl = isLocalHost
  ? `${isHttps ? "wss" : "ws"}://${resolvedHost}:8000`
  : "wss://hackathonabes.onrender.com";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || defaultApiUrl;
export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_URL || defaultWsUrl;

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: string;
  preferred_language: string;
  timezone: string;
  email_verified: boolean;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: UserProfile;
  workspace_id: string;
  mode: string;
}

export interface Project {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  status: string;
  color: string;
  created_at: string;
}

export interface Meeting {
  id: string;
  workspace_id: string;
  project_id: string | null;
  owner_id: string;
  title: string;
  description: string;
  status: string;
  recording_source: "microphone" | "browser_tab" | "demo";
  language: string;
  summary_language: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number;
  audio_url?: string | null;
  audio_mime_type?: string | null;
  template_type?: string;
  latency_stats_json?: {
    avg_ms?: number;
    last_ms?: number;
    p95_ms?: number;
    samples?: number;
    under_2s_target?: boolean;
  } | null;
  summary_json: MeetingSummary | null;
  summary_error: string | null;
  is_demo: boolean;
  consent_acknowledged: boolean;
  created_at: string;
  updated_at: string;
}

export interface MeetingSummary {
  executive_summary: string;
  meeting_overview: string;
  key_discussion_points: string[];
  important_decisions: Array<{
    title: string;
    description: string;
    decision_value: string;
    speaker: string;
    status: string;
    evidence_excerpt: string;
    timestamp_seconds: number;
  }>;
  action_items: Array<{
    title: string;
    assigned_to: string;
    deadline: string;
    priority: string;
  }>;
  assigned_responsibilities: Array<{ person: string; responsibility: string }>;
  deadlines: Array<{ item: string; deadline: string; owner: string }>;
  unresolved_questions: Array<{
    question: string;
    asked_by: string;
    assigned_to?: string;
    timestamp_seconds: number;
  }>;
  risks_and_blockers: Array<{
    title: string;
    category: string;
    risk_level: "Low" | "Medium" | "High";
    explanation: string;
    evidence_excerpt: string;
    timestamp_seconds: number;
    suggested_mitigation: string;
  }>;
  recommended_next_steps: string[];
  summary_language?: string;
  provider_used?: string;
  is_demo_ai?: boolean;
}

export interface TranscriptSegment {
  id: string;
  meeting_id: string;
  speaker_label: string;
  speaker_name: string;
  text: string;
  language?: string;
  start_time_seconds: number;
  end_time_seconds: number;
  is_final: boolean;
  confidence: number;
  provider: string;
  is_demo?: boolean;
}

export interface Participant {
  id: string;
  meeting_id: string;
  speaker_label: string;
  display_name: string;
  is_verified: boolean;
  speaking_seconds: number;
}

export interface Highlight {
  id: string;
  meeting_id: string;
  speaker: string;
  transcript_segment: string;
  category: string;
  timestamp_seconds: number;
  note: string;
  created_at: string;
}

export interface DecisionRecord {
  id: string;
  workspace_id: string;
  project_id: string | null;
  meeting_id: string;
  meeting_title?: string;
  project_name?: string;
  title: string;
  description: string;
  topic_key: string;
  decision_value: string;
  speaker: string;
  timestamp_seconds: number;
  decision_date: string;
  status: "Proposed" | "Approved" | "Rejected" | "Changed" | "Superseded";
  evidence_excerpt: string;
  is_ai_extracted: boolean;
  transcript_segment_id?: string | null;
  speaker_id?: string | null;
  confidence?: number;
  is_ambiguous?: boolean;
  change_history_json?: Array<{
    timestamp: string;
    actor: string;
    action: string;
    previous_value?: string;
    new_value?: string;
    reason?: string;
  }>;
  depends_on_decision_id?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
}

export interface ContradictionItem {
  id: string;
  relationship_type: string;
  previous_value: string;
  proposed_value: string;
  difference_summary: string;
  explanation: string;
  resolution_status: "Open" | "Accepted" | "Rejected" | "Unresolved";
  previous_decision: DecisionRecord;
  new_decision: DecisionRecord;
  created_at: string;
}

export interface CommitmentItem {
  id: string;
  meeting_id: string;
  meeting_title?: string;
  task_description: string;
  owner_name: string;
  deadline_label: string;
  status: "Pending" | "In Progress" | "Completed" | "Delayed" | "Overdue" | "Not Verified";
  verified_by_user: boolean;
  evidence_excerpt: string;
  timestamp_seconds: number;
  transcript_segment_id?: string | null;
  speaker_id?: string | null;
  confidence?: number;
  history_json?: Array<{
    timestamp: string;
    actor: string;
    action: string;
    note?: string;
  }>;
  created_at: string;
}

export interface TaskItem {
  id: string;
  meeting_id: string | null;
  meeting_title?: string | null;
  depends_on_task_id?: string | null;
  title: string;
  description: string;
  assigned_to: string;
  due_label: string;
  priority: "Low" | "Medium" | "High" | "Critical";
  status: "Todo" | "In Progress" | "Done";
  external_provider: string | null;
  external_issue_id: string | null;
  user_approved_sync: boolean;
  confidence?: number;
}

export interface QuestionItem {
  id: string;
  meeting_id: string;
  meeting_title: string;
  question: string;
  asked_by: string;
  assigned_to: string | null;
  status: "Unresolved" | "Resolved";
  answer_text: string | null;
  timestamp_seconds: number;
  transcript_segment_id?: string | null;
  speaker_id?: string | null;
  confidence?: number;
  created_at: string;
}

export interface RiskItem {
  id: string;
  meeting_id: string;
  meeting_title: string;
  title: string;
  category: string;
  risk_level: "Low" | "Medium" | "High";
  explanation: string;
  evidence_excerpt: string;
  timestamp_seconds: number;
  transcript_segment_id?: string | null;
  speaker_id?: string | null;
  confidence?: number;
  suggested_mitigation: string;
  is_ai_prediction: boolean;
  status: "Open" | "Confirmed" | "Mitigated" | "Dismissed";
}

export interface CopilotCitation {
  segment_id?: string | null;
  meeting_id: string;
  meeting_title: string;
  speaker_name: string;
  timestamp_seconds: number;
  excerpt: string;
  similarity: number;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: string;
  is_demo: boolean;
  members_count: number;
  projects_count: number;
  meetings_count: number;
}

export interface CopilotResponse {
  answer: string;
  citations: CopilotCitation[];
  has_evidence: boolean;
  provider_used: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  link_url: string;
  is_read: boolean;
  created_at: string;
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("vinxa_token");
}

export function setStoredToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) localStorage.setItem("vinxa_token", token);
  else localStorage.removeItem("vinxa_token");
}

export function getActiveWorkspaceId(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("vinxa_workspace_id");
}

export function setActiveWorkspaceId(wsId: string | null) {
  if (typeof window === "undefined") return;
  if (wsId) localStorage.setItem("vinxa_workspace_id", wsId);
  else localStorage.removeItem("vinxa_workspace_id");
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const wsId = getActiveWorkspaceId();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  if (wsId) {
    headers["X-Workspace-Id"] = wsId;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 403 && wsId) {
    // Recover automatically if localStorage has a stale workspace ID from a prior session/account
    setActiveWorkspaceId(null);
    const retryHeaders = { ...headers };
    delete retryHeaders["X-Workspace-Id"];
    const retryRes = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: retryHeaders,
    });
    if (retryRes.ok) {
      return retryRes.json() as Promise<T>;
    }
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      detail = errBody.detail || detail;
    } catch {
      // ignore non-json
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}
