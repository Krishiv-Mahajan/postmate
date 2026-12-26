export type ApiMode = "live" | "demo";

export type Platform = "linkedin" | "x";

export type TonePreset = "hinglish-authentic" | "crisp-builder" | "reflective";

export interface InterviewPrompt {
  id: string;
  label: string;
  question: string;
  hint: string;
  maxSeconds: number;
}

export interface TranscriptSegment {
  promptId: string;
  label: string;
  text: string;
  languageCode?: string;
  mode: ApiMode;
  durationSeconds?: number;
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

export const INTERVIEW_PROMPTS: InterviewPrompt[] = [
  {
    id: "shipped",
    label: "1. What I Built",
    question: "Aaj actually kya ship ya debug kiya?",
    hint: "Stick to real facts: a feature, bug, benchmark, or experiment (≤20s).",
    maxSeconds: 20,
  },
  {
    id: "challenge",
    label: "2. The Tricky Part",
    question: "Kahan atak gaye, aur kya insight mila?",
    hint: "One honest tradeoff, mistake, or 'aha' moment (≤20s).",
    maxSeconds: 20,
  },
  {
    id: "takeaway",
    label: "3. Next / Takeaway",
    question: "Dusre builders ke liye ek seedha lesson kya hai?",
    hint: "Keep it short and grounded—no hype needed (≤20s).",
    maxSeconds: 20,
  },
];

export const SARVAM_LANGUAGES: LanguageOption[] = [
  { code: "en-IN", label: "English (India)", nativeLabel: "English" },
  { code: "hi-IN", label: "Hindi", nativeLabel: "हिन्दी" },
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

export const SYNTHETIC_SAMPLES = [
  {
    id: "voice-chunking",
    label: "Hinglish: Saaras 30s chunking fix",
    languageCode: "hi-IN",
    segments: [
      {
        promptId: "shipped",
        label: "1. What I Built",
        text: "Aaj maine PostMate mein voice interview flow ship kiya using Saaras v4 codemix mode. One-minute interview ko 3 chhote 20-second segments mein split kiya.",
        mode: "demo" as ApiMode,
      },
      {
        promptId: "challenge",
        label: "2. The Tricky Part",
        text: "Initially poora 60s audio ek Saaras REST call mein bhej raha tha aur 30s limit hit ho rahi thi. Realized prompt-by-prompt chunking actually feels cleaner for users too.",
        mode: "demo" as ApiMode,
      },
      {
        promptId: "takeaway",
        label: "3. Next / Takeaway",
        text: "API constraints ko UX design ka part bana do. Har question ke liye short clip means faster retries, better Hinglish transcription, and zero wasted credits.",
        mode: "demo" as ApiMode,
      },
    ],
  },
  {
    id: "latency-win",
    label: "English: SQLite to Postgres index lesson",
    languageCode: "en-IN",
    segments: [
      {
        promptId: "shipped",
        label: "1. What I Built",
        text: "Spent the morning profiling our search query endpoint after response times crept above 900ms on synthetic 50k rows.",
        mode: "demo" as ApiMode,
      },
      {
        promptId: "challenge",
        label: "2. The Tricky Part",
        text: "I assumed connection pooling was the bottleneck, but EXPLAIN showed a sequential scan on a lowercase filter with no expression index.",
        mode: "demo" as ApiMode,
      },
      {
        promptId: "takeaway",
        label: "3. Next / Takeaway",
        text: "Added a single composite index and query time dropped to 18ms. Always read the query plan before refactoring the architecture.",
        mode: "demo" as ApiMode,
      },
    ],
  },
];
