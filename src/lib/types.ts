export type ApiMode = "live" | "demo";

export type Platform = "linkedin" | "x";

export type TonePreset = "hinglish-authentic" | "crisp-builder" | "reflective";

export interface CallTurn {
  role: "agent" | "user";
  text: string;
  timestamp?: string;
}

export type CallStatus =
  | "scheduled"
  | "simulated"
  | "setup-required"
  | "connected"
  | "no_answer"
  | "busy"
  | "failed";

export interface CallSchedule {
  optInConfirmed: boolean;
  phoneMasked: string; // Last 4 digits only in client state, e.g. "•••• 4321"
  callTime: string; // HH:MM (24h), e.g. "20:30"
  timezone: string; // IANA timezone, e.g. "Asia/Kolkata"
  languageCode: string;
  daysOfWeek: string[];
  tone: TonePreset;
}

export interface CallRecord {
  id: string;
  attemptId?: string;
  createdAt: string;
  scheduledFor: string;
  status: CallStatus;
  mode: "live" | "simulated" | "setup-required";
  languageCode: string;
  durationSeconds?: number;
  turns: CallTurn[];
  transcriptText: string;
  failureReason?: string;
}

export interface SamvaadProvisioningStatus {
  configured: boolean;
  missingFields: string[];
  webhookConfigured: boolean;
  liveDialingAllowed: boolean;
  reason: string;
}

export interface DraftVariant {
  id: string;
  platform: Platform;
  title: string;
  content: string;
  hashtags: string[];
  groundingNotes: string[];
  characterCount: number;
}

export interface PrismRanking {
  draftId: string;
  platform: Platform;
  hookScore: number; // 0..1
  groundedProbability: number; // 0..1
  hinglishNaturalness: number; // 0..1
  recommendedPlatform: Platform;
  confidence: number; // 0..1
  summary: string;
}

export interface JournalEntry {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  transcript: string;
  callRecordId?: string;
  handwrittenNote?: string;
  languageCode: string;
  tone: TonePreset;
  drafts: DraftVariant[];
  selectedDraftId?: string;
  translation?: {
    targetLanguage: string;
    mode: string;
    outputScript: string;
    text: string;
    apiMode: ApiMode;
  };
  rankings?: PrismRanking[];
  mode: ApiMode;
  status: "draft" | "ready" | "copied";
}

export interface LanguageOption {
  code: string;
  label: string;
  nativeLabel: string;
}

export const SARVAM_LANGUAGES: LanguageOption[] = [
  { code: "hi-IN", label: "Hindi / Hinglish", nativeLabel: "हिन्दी" },
  { code: "en-IN", label: "English (India)", nativeLabel: "English" },
  { code: "bn-IN", label: "Bengali", nativeLabel: "বাংলা" },
  { code: "ta-IN", label: "Tamil", nativeLabel: "தமிழ்" },
  { code: "te-IN", label: "Telugu", nativeLabel: "తెలుగు" },
  { code: "mr-IN", label: "Marathi", nativeLabel: "मराठी" },
  { code: "gu-IN", label: "Gujarati", nativeLabel: "ગુજરાતી" },
  { code: "kn-IN", label: "Kannada", nativeLabel: "ಕನ್ನಡ" },
  { code: "ml-IN", label: "Malayalam", nativeLabel: "മലയാളം" },
  { code: "pa-IN", label: "Punjabi", nativeLabel: "ਪੰਜਾਬੀ" },
  { code: "od-IN", label: "Odia", nativeLabel: "ଓଡ଼ିଆ" },
];

export const DEFAULT_CALL_SCHEDULE: CallSchedule = {
  optInConfirmed: false,
  phoneMasked: "",
  callTime: "20:30",
  timezone: "Asia/Kolkata",
  languageCode: "hi-IN",
  daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"],
  tone: "hinglish-authentic",
};

export const SYNTHETIC_CALL_TURNS: CallTurn[] = [
  {
    role: "agent",
    text: "Evening! PostMate calling for your 2-minute check-in. Aaj actually kya build ya debug kiya?",
  },
  {
    role: "user",
    text: "Aaj maine search endpoint profile kiya kyunki 50k rows par response time 900ms cross kar raha tha.",
  },
  {
    role: "agent",
    text: "900ms is noticeable—kya laga pehle ki connection pooling issue hai, ya query plan mein kuch aur nikla?",
  },
  {
    role: "user",
    text: "Haan, pehle pooling pe shak tha, par EXPLAIN mein lowercase filter par sequential scan dikha. Ek expression index add kiya aur latency 18ms aa gayi.",
  },
  {
    role: "agent",
    text: "18ms is crisp! Dusre builders ke liye ek seedha takeaway kya rakhoge isse?",
  },
  {
    role: "user",
    text: "Architecture refactor karne se pehle ek baar query plan zaroor padh lo. Half the time fix ek index mein hota hai.",
  },
];

export interface InterviewPrompt {
  id: string;
  label: string;
  question: string;
  hint: string;
  maxSeconds: number;
}

export const INTERVIEW_PROMPTS: InterviewPrompt[] = [
  {
    id: "shipped",
    label: "1. What I Built",
    question: "Aaj actually kya ship ya debug kiya?",
    hint: "Stick to real facts (≤20s).",
    maxSeconds: 20,
  },
  {
    id: "challenge",
    label: "2. The Tricky Part",
    question: "Kahan atak gaye, aur kya insight mila?",
    hint: "One honest tradeoff or 'aha' moment (≤20s).",
    maxSeconds: 20,
  },
  {
    id: "takeaway",
    label: "3. Takeaway",
    question: "Dusre builders ke liye ek seedha lesson kya hai?",
    hint: "Keep it short and grounded (≤20s).",
    maxSeconds: 20,
  },
];
