"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Award,
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Languages,
  Loader2,
  Mic,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  Wand2,
  X,
} from "lucide-react";
import {
  INTERVIEW_PROMPTS,
  SARVAM_LANGUAGES,
  SYNTHETIC_SAMPLES,
  type ApiMode,
  type DraftVariant,
  type JournalEntry,
  type Platform,
  type PrismRanking,
  type TonePreset,
} from "@/lib/types";
import {
  deleteJournalEntry,
  loadJournalEntries,
  upsertJournalEntry,
} from "@/lib/storage";
import { generateSrtFromText } from "@/lib/text-utils";
import { VoicePromptRecorder } from "./VoicePromptRecorder";
import { JournalDrawer } from "./JournalDrawer";

interface HealthInfo {
  ok: boolean;
  mode: ApiMode;
  deploymentGuard?: {
    isPublicDeployment: boolean;
    liveAllowed: boolean;
    hourlyBudgetLimit: number;
    hourlyBudgetUsed: number;
    reason: string;
  };
}

export function PostMateStudio() {
  const [health, setHealth] = useState<HealthInfo>({ ok: true, mode: "demo" });
  const [mobileTab, setMobileTab] = useState<"capture" | "craft">("capture");
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);

  const [languageCode, setLanguageCode] = useState("hi-IN");
  const [tone, setTone] = useState<TonePreset>("hinglish-authentic");
  const [segmentTexts, setSegmentTexts] = useState<Record<string, string>>({
    shipped: "",
    challenge: "",
    takeaway: "",
  });
  const [segmentModes, setSegmentModes] = useState<Record<string, ApiMode | undefined>>({});
  const [handwrittenNote, setHandwrittenNote] = useState("");
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [isOcrLoading, setIsOcrLoading] = useState(false);

  const [drafts, setDrafts] = useState<DraftVariant[]>([]);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [platformFilter, setPlatformFilter] = useState<"all" | Platform>("all");
  const [isGenerating, setIsGenerating] = useState(false);

  const [rankings, setRankings] = useState<PrismRanking[]>([]);
  const [isRanking, setIsRanking] = useState(false);

  const [translateTarget, setTranslateTarget] = useState("hi-IN");
  const [translateMode, setTranslateMode] = useState<
    "code-mixed" | "modern-colloquial" | "formal"
  >("code-mixed");
  const [translateScript, setTranslateScript] = useState<"native" | "roman">("native");
  const [translatedText, setTranslatedText] = useState("");
  const [translateMeta, setTranslateMeta] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [ttsNote, setTtsNote] = useState<string | null>(null);
  const [isSynthesizing, setIsSynthesizing] = useState(false);

  const [isDictating, setIsDictating] = useState(false);
  const [isDictateBusy, setIsDictateBusy] = useState(false);
  const dictateRecorderRef = useRef<MediaRecorder | null>(null);
  const dictateStreamRef = useRef<MediaStream | null>(null);
  const dictateChunksRef = useRef<Blob[]>([]);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<{ label: string; run: () => void } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const ocrFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setJournalEntries(loadJournalEntries());
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        if (data?.mode === "live" || data?.mode === "demo") {
          setHealth({
            ok: true,
            mode: data.mode,
            deploymentGuard: data.deploymentGuard,
          });
        }
      })
      .catch(() => {
        // Keep safe demo default
      });
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      dictateStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [audioUrl]);

  const combinedTranscript = useMemo(() => {
    return INTERVIEW_PROMPTS.map((p) => {
      const txt = segmentTexts[p.id]?.trim();
      return txt ? `${p.label}: ${txt}` : "";
    })
      .filter(Boolean)
      .join("\n\n");
  }, [segmentTexts]);

  const activeDraft = useMemo(() => {
    if (drafts.length === 0) return null;
    return drafts.find((d) => d.id === selectedDraftId) ?? drafts[0];
  }, [drafts, selectedDraftId]);

  const visibleDrafts = useMemo(() => {
    if (platformFilter === "all") return drafts;
    return drafts.filter((d) => d.platform === platformFilter);
  }, [drafts, platformFilter]);

  function clearAlerts() {
    setErrorMessage(null);
    setRetryAction(null);
    setStatusMessage(null);
  }

  function loadSyntheticSample(sampleId: string) {
    const sample = SYNTHETIC_SAMPLES.find((s) => s.id === sampleId);
    if (!sample) return;
    clearAlerts();
    setLanguageCode(sample.languageCode);
    const nextTexts: Record<string, string> = {};
    const nextModes: Record<string, ApiMode> = {};
    for (const seg of sample.segments) {
      nextTexts[seg.promptId] = seg.text;
      nextModes[seg.promptId] = seg.mode;
    }
    setSegmentTexts(nextTexts);
    setSegmentModes(nextModes);
    setStatusMessage(`Loaded synthetic sample "${sample.label}" for mic-free testing.`);
  }

  async function handleOcrUpload(file: File) {
    clearAlerts();
    setIsOcrLoading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("languageCode", languageCode);
      form.append("contentType", "handwritten");

      const res = await fetch("/api/ocr", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Document AI parse failed.");

      if (data.markdown) {
        setHandwrittenNote((prev) => (prev ? `${prev}\n\n${data.markdown}` : data.markdown));
      }
      setOcrStatus(data.note || `Parsed via ${data.provider} (${data.mode} mode).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not parse handwritten note.");
      setRetryAction({ label: "Retry OCR", run: () => void handleOcrUpload(file) });
    } finally {
      setIsOcrLoading(false);
    }
  }

  async function handleGenerateDrafts() {
    clearAlerts();
    if (combinedTranscript.trim().length < 10) {
      setErrorMessage("Record or type at least one short answer (10+ characters) before generating drafts.");
      return;
    }

    setIsGenerating(true);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: combinedTranscript,
          tone,
          languageCode,
          handwrittenNote: handwrittenNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Draft generation failed.");

      const nextDrafts: DraftVariant[] = data.drafts ?? [];
      setDrafts(nextDrafts);
      setSelectedDraftId(nextDrafts[0]?.id ?? null);
      setRankings([]);
      setTranslatedText("");
      setTranslateMeta(null);
      setMobileTab("craft");
      setStatusMessage(
        data.warning ||
          `Generated ${nextDrafts.length} fact-grounded drafts (${data.mode === "live" ? data.provider : "Demo Mode"}).`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to generate drafts.");
      setRetryAction({ label: "Retry Generate", run: () => void handleGenerateDrafts() });
    } finally {
      setIsGenerating(false);
    }
  }

  function updateDraftContent(id: string, content: string) {
    setDrafts((prev) =>
      prev.map((d) => (d.id === id ? { ...d, content, characterCount: content.length } : d))
    );
  }

  async function handleRankWithPrism() {
    if (drafts.length === 0) return;
    clearAlerts();
    setIsRanking(true);
    try {
      const res = await fetch("/api/rank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: combinedTranscript, drafts }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Prism ranking failed.");
      setRankings(data.rankings ?? []);
      setStatusMessage(`Ranked ${drafts.length} drafts via ${data.provider} (${data.mode} mode).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Prism ranking failed.");
      setRetryAction({ label: "Retry Prism", run: () => void handleRankWithPrism() });
    } finally {
      setIsRanking(false);
    }
  }

  async function handleTranslateActive() {
    if (!activeDraft) return;
    clearAlerts();
    setIsTranslating(true);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: activeDraft.content,
          sourceLanguageCode: "auto",
          targetLanguageCode: translateTarget,
          mode: translateMode,
          outputScript: translateScript,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Translation failed.");
      setTranslatedText(data.translatedText ?? "");
      setTranslateMeta(`${data.provider} · ${data.chunksUsed} chunk(s) · ${data.mode} mode`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Translation failed.");
      setRetryAction({ label: "Retry Translate", run: () => void handleTranslateActive() });
    } finally {
      setIsTranslating(false);
    }
  }

  async function handleSpeakPreview() {
    const textToSpeak = translatedText.trim() || activeDraft?.content.trim() || "";
    if (!textToSpeak) return;
    clearAlerts();
    setIsSynthesizing(true);
    setTtsNote(null);

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: textToSpeak,
          languageCode: translatedText.trim() ? translateTarget : languageCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "TTS preview failed.");

      if (data.audioBase64) {
        const binary = atob(data.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: data.mimeType || "audio/wav" });
        const nextUrl = URL.createObjectURL(blob);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioUrl(nextUrl);
        setTtsNote(`Bulbul audio ready (${data.provider}).`);
      } else {
        setTtsNote(data.note || "Demo mode: playing browser Web Speech preview.");
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(textToSpeak.slice(0, 500));
          utter.lang = translatedText.trim() ? translateTarget : "en-IN";
          window.speechSynthesis.speak(utter);
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Audio preview failed.");
      setRetryAction({ label: "Retry Audio", run: () => void handleSpeakPreview() });
    } finally {
      setIsSynthesizing(false);
    }
  }

  async function toggleDictateEdit() {
    if (!activeDraft) return;
    if (isDictating) {
      if (dictateRecorderRef.current && dictateRecorderRef.current.state !== "inactive") {
        dictateRecorderRef.current.stop();
      }
      setIsDictating(false);
      return;
    }

    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Microphone access is unavailable in this browser.");
      return;
    }

    clearAlerts();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      dictateStreamRef.current = stream;
      dictateChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      dictateRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) dictateChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        dictateStreamRef.current = null;
        const blob = new Blob(dictateChunksRef.current, { type: "audio/webm" });
        if (blob.size === 0) return;

        setIsDictateBusy(true);
        try {
          const form = new FormData();
          form.append("file", blob, "dictate-edit.webm");
          form.append("currentDraft", activeDraft.content);
          form.append("languageCode", languageCode);

          const res = await fetch("/api/dictate", { method: "POST", body: form });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Dictate failed.");
          updateDraftContent(activeDraft.id, data.editedText);
          setStatusMessage(`Applied voice edit via ${data.provider} (${data.mode} mode).`);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : "Dictate edit failed.");
        } finally {
          setIsDictateBusy(false);
        }
      };

      recorder.start();
      setIsDictating(true);
    } catch {
      setErrorMessage("Microphone permission denied for Dictate voice editing.");
    }
  }

  async function copyDraft(draft: DraftVariant) {
    try {
      await navigator.clipboard.writeText(draft.content);
      setCopiedId(draft.id);
      setTimeout(() => setCopiedId(null), 1800);
      saveCurrentToJournal("copied");
    } catch {
      setErrorMessage("Clipboard write failed. Please select and copy the draft text manually.");
    }
  }

  function downloadSrt(draft: DraftVariant) {
    const srt = generateSrtFromText(draft.content);
    const blob = new Blob([srt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `postmate-${draft.platform}-${draft.id}.srt`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage("Downloaded local .srt caption file (client-side export).");
  }

  function saveCurrentToJournal(status: "draft" | "ready" | "copied" = "ready") {
    const titleBase =
      segmentTexts.shipped?.trim() ||
      combinedTranscript.trim() ||
      "Untitled Voice Reflection";
    const title = titleBase.length > 56 ? `${titleBase.slice(0, 53)}…` : titleBase;
    const now = new Date().toISOString();
    const id = activeEntryId ?? `pm-${Date.now()}`;
    const existing = journalEntries.find((e) => e.id === id);

    const entry: JournalEntry = {
      id,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      title,
      transcript: combinedTranscript,
      handwrittenNote: handwrittenNote.trim() || undefined,
      languageCode,
      tone,
      drafts,
      selectedDraftId: activeDraft?.id,
      translation: translatedText
        ? {
            targetLanguage: translateTarget,
            mode: translateMode,
            outputScript: translateScript,
            text: translatedText,
            apiMode: health.mode,
          }
        : undefined,
      rankings: rankings.length > 0 ? rankings : undefined,
      mode: health.mode,
      status,
    };

    setActiveEntryId(id);
    setJournalEntries((prev) => upsertJournalEntry(prev, entry));
    setStatusMessage("Saved entry to your local browser journal.");
  }

  function loadJournalEntry(entry: JournalEntry) {
    clearAlerts();
    setActiveEntryId(entry.id);
    setLanguageCode(entry.languageCode);
    setTone(entry.tone);
    setHandwrittenNote(entry.handwrittenNote ?? "");
    setDrafts(entry.drafts);
    setSelectedDraftId(entry.selectedDraftId ?? entry.drafts[0]?.id ?? null);
    setRankings(entry.rankings ?? []);
    setTranslatedText(entry.translation?.text ?? "");

    // Restore prompt segments best-effort
    const nextTexts: Record<string, string> = { shipped: "", challenge: "", takeaway: "" };
    const lines = entry.transcript.split(/\n{2,}/);
    INTERVIEW_PROMPTS.forEach((p, idx) => {
      const raw = lines[idx] ?? "";
      nextTexts[p.id] = raw.replace(new RegExp(`^${p.label}:\\s*`), "");
    });
    setSegmentTexts(nextTexts);
    setMobileTab("craft");
    setStatusMessage(`Loaded "${entry.title}" from local journal.`);
  }

  return (
    <div className="min-h-screen pb-14">
      <a
        href="#postmate-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-navy focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-cream"
      >
        Skip to studio
      </a>
      {/* Top Studio Bar */}
      <header className="sticky top-0 z-30 border-b border-cream-border bg-cream/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-navy text-marigold shadow-sm">
              <Mic className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-xl font-bold tracking-tight text-navy sm:text-2xl">
                  PostMate
                </h1>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                    health.mode === "live"
                      ? "bg-sage-tint text-sage"
                      : "bg-marigold-tint text-marigold-deep"
                  }`}
                >
                  {health.mode === "live" ? "Live Sarvam API" : "Demo Mode"}
                </span>
              </div>
              <p className="text-xs text-muted">
                1-minute voice journal → fact-grounded Hinglish LinkedIn &amp; X drafts
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setJournalOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-cream-border bg-paper px-4 py-2 text-xs font-semibold text-navy shadow-xs transition hover:border-navy"
          >
            <BookOpen className="h-4 w-4 text-marigold-deep" />
            <span>Journal</span>
            <span className="rounded-full bg-cream-deep px-1.5 py-0.5 font-mono text-[11px]">
              {journalEntries.length}
            </span>
          </button>
        </div>

        {/* Mobile Tab Switcher */}
        <div role="tablist" aria-label="Studio workspace sections" className="flex border-t border-cream-border lg:hidden">
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "capture"}
            onClick={() => setMobileTab("capture")}
            className={`flex-1 py-2.5 text-xs font-semibold ${
              mobileTab === "capture"
                ? "border-b-2 border-marigold text-navy"
                : "text-muted"
            }`}
          >
            1. Voice Capture
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "craft"}
            onClick={() => setMobileTab("craft")}
            className={`flex-1 py-2.5 text-xs font-semibold ${
              mobileTab === "craft"
                ? "border-b-2 border-marigold text-navy"
                : "text-muted"
            }`}
          >
            2. Draft Studio ({drafts.length})
          </button>
        </div>
      </header>

      <main id="postmate-main" className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
        {/* Explicit Demo vs Live Onboarding Banner */}
        <div
          className={`mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs ${
            health.mode === "live"
              ? "border-sage/30 bg-sage-tint/70 text-navy"
              : "border-marigold/40 bg-marigold-tint/70 text-navy"
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-navy-soft" />
            {health.mode === "live" ? (
              <p>
                <strong>Local Live Mode active:</strong> Server-side <code className="font-mono">SARVAM_API_KEY</code> is enabled with an hourly budget guard (
                {health.deploymentGuard?.hourlyBudgetLimit ?? 60} req/hr). Drafts preserve your exact facts &amp; Hinglish phrasing.
              </p>
            ) : (
              <p>
                <strong>Demo Mode active (0 credits spent):</strong>{" "}
                {health.deploymentGuard?.isPublicDeployment
                  ? "Public deployment guard keeps live API calls disabled by default."
                  : "No SARVAM_API_KEY configured in .env.local."}{" "}
                Use <em>Try:</em> samples or your mic to test the complete studio safely.
              </p>
            )}
          </div>
          <span className="font-mono text-[11px] text-navy-soft">
            {health.mode === "live" ? "Server-side key only" : "Synthetic fallback"}
          </span>
        </div>

        {/* Status / Error Live Region */}
        <div aria-live="polite" className="mb-4 space-y-2">
          {errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rust/30 bg-rust-tint px-4 py-3 text-sm text-rust"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <div className="flex items-center gap-2">
                {retryAction && (
                  <button
                    type="button"
                    onClick={() => retryAction.run()}
                    className="rounded-full bg-rust px-3 py-1 text-xs font-semibold text-paper hover:opacity-90"
                  >
                    {retryAction.label}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setRetryAction(null);
                  }}
                  aria-label="Dismiss error"
                  className="rounded-full p-1 text-rust hover:bg-rust/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          {statusMessage && (
            <div className="flex items-center gap-2 rounded-2xl border border-sage/25 bg-sage-tint px-4 py-2.5 text-xs font-medium text-sage">
              <Check className="h-4 w-4 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        {/* Two-Column Studio */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* LEFT: Capture Column */}
          <section
            aria-label="Voice Capture"
            className={`space-y-5 lg:col-span-6 ${
              mobileTab === "capture" ? "block" : "hidden lg:block"
            }`}
          >
            <div className="studio-card rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-navy">
                    1-Minute Voice Interview
                  </h2>
                  <p className="text-xs text-muted">
                    3 × 20s prompts keep every clip safely under Saaras&apos;s 30s REST limit.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {SYNTHETIC_SAMPLES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => loadSyntheticSample(s.id)}
                      className="rounded-full border border-cream-border bg-cream px-3 py-1 text-[11px] font-medium text-navy-soft transition hover:border-marigold hover:text-navy"
                    >
                      Try: {s.label.split(":")[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-navy-soft">
                  Spoken Language Hint
                  <select
                    value={languageCode}
                    onChange={(e) => setLanguageCode(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                  >
                    {SARVAM_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label} ({l.nativeLabel})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-navy-soft">
                  Draft Voice / Tone
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value as TonePreset)}
                    className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                  >
                    <option value="hinglish-authentic">Hinglish Authentic (preserve code-mix)</option>
                    <option value="crisp-builder">Crisp Builder Log</option>
                    <option value="reflective">Honest &amp; Reflective</option>
                  </select>
                </label>
              </div>

              <div className="mt-4 space-y-3">
                {INTERVIEW_PROMPTS.map((prompt) => (
                  <VoicePromptRecorder
                    key={prompt.id}
                    prompt={prompt}
                    value={segmentTexts[prompt.id] ?? ""}
                    languageCode={languageCode}
                    modeBadge={segmentModes[prompt.id]}
                    onChangeText={(txt) =>
                      setSegmentTexts((prev) => ({ ...prev, [prompt.id]: txt }))
                    }
                    onTranscribed={(txt, mode) => {
                      setSegmentTexts((prev) => ({
                        ...prev,
                        [prompt.id]: prev[prompt.id] ? `${prev[prompt.id]} ${txt}` : txt,
                      }));
                      setSegmentModes((prev) => ({ ...prev, [prompt.id]: mode }));
                    }}
                    onError={(msg) => setErrorMessage(msg)}
                  />
                ))}
              </div>

              {/* Optional Document AI Handwriting Intake */}
              <div className="mt-5 rounded-2xl border border-dashed border-cream-border bg-cream/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-marigold-deep" />
                    <span className="text-xs font-semibold text-navy">
                      Optional: Handwritten Notebook Snap (Document AI)
                    </span>
                  </div>
                  <div>
                    <input
                      ref={ocrFileRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          void handleOcrUpload(f);
                          e.target.value = "";
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => ocrFileRef.current?.click()}
                      disabled={isOcrLoading}
                      className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-semibold text-navy hover:border-navy disabled:opacity-50"
                    >
                      {isOcrLoading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Parsing…
                        </>
                      ) : (
                        "Upload Photo / PDF"
                      )}
                    </button>
                  </div>
                </div>
                {ocrStatus && <p className="mt-1.5 text-[11px] text-muted">{ocrStatus}</p>}
                {handwrittenNote && (
                  <textarea
                    rows={2}
                    value={handwrittenNote}
                    onChange={(e) => setHandwrittenNote(e.target.value)}
                    aria-label="Extracted handwritten note"
                    className="mt-2 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-xs text-navy"
                  />
                )}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <span className="font-mono text-xs text-muted">
                  {combinedTranscript.length} chars captured
                </span>
                <button
                  type="button"
                  onClick={handleGenerateDrafts}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-2 rounded-full bg-navy px-6 py-3 text-sm font-semibold text-cream shadow-sm transition hover:bg-navy-soft disabled:opacity-50"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin text-marigold" />
                      Generating with Sarvam 105B…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 text-marigold" />
                      Generate Grounded Drafts
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>

          {/* RIGHT: Craft & Export Column */}
          <section
            aria-label="Draft Studio"
            className={`space-y-5 lg:col-span-6 ${
              mobileTab === "craft" ? "block" : "hidden lg:block"
            }`}
          >
            <div className="studio-card rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-semibold text-navy">
                    Editable Draft Studio
                  </h2>
                  <p className="text-xs text-muted">
                    Manual edit, copy, and share only—never posts automatically.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {drafts.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleRankWithPrism}
                        disabled={isRanking}
                        className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-semibold text-navy hover:border-marigold disabled:opacity-50"
                      >
                        {isRanking ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Award className="h-3.5 w-3.5 text-marigold-deep" />
                        )}
                        Rank (Prism)
                      </button>
                      <button
                        type="button"
                        onClick={() => saveCurrentToJournal("ready")}
                        className="inline-flex items-center gap-1.5 rounded-full bg-marigold px-3.5 py-1.5 text-xs font-semibold text-navy transition hover:bg-marigold/90"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save
                      </button>
                    </>
                  )}
                </div>
              </div>

              {drafts.length === 0 ? (
                <div className="mt-6 rounded-2xl border border-dashed border-cream-border bg-cream/50 p-8 text-center">
                  <Wand2 className="mx-auto h-7 w-7 text-marigold-deep" />
                  <p className="mt-3 text-sm font-semibold text-navy">
                    No drafts yet
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Record your 1-minute voice interview (or click a synthetic sample) and hit{" "}
                    <strong>Generate Grounded Drafts</strong>.
                  </p>
                </div>
              ) : (
                <>
                  {/* Platform Filter Pills */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-1.5">
                      {(["all", "linkedin", "x"] as const).map((plat) => (
                        <button
                          key={plat}
                          type="button"
                          onClick={() => setPlatformFilter(plat)}
                          className={`rounded-full px-3.5 py-1 text-xs font-semibold uppercase tracking-wide transition ${
                            platformFilter === plat
                              ? "bg-navy text-cream"
                              : "bg-cream-deep text-navy-soft hover:bg-cream-border"
                          }`}
                        >
                          {plat === "all" ? `All (${drafts.length})` : plat === "linkedin" ? "LinkedIn" : "X"}
                        </button>
                      ))}
                    </div>

                    {activeDraft && (
                      <button
                        type="button"
                        onClick={toggleDictateEdit}
                        disabled={isDictateBusy}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                          isDictating
                            ? "bg-rust text-paper"
                            : "border border-cream-border bg-paper text-navy hover:border-marigold"
                        }`}
                      >
                        {isDictateBusy ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Polishing…
                          </>
                        ) : isDictating ? (
                          <>
                            <Square className="h-3 w-3 fill-current" />
                            Stop Dictate Edit
                          </>
                        ) : (
                          <>
                            <Mic className="h-3.5 w-3.5 text-marigold-deep" />
                            Dictate Voice Edit
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Draft Cards */}
                  <div className="mt-4 space-y-4">
                    {visibleDrafts.map((draft) => {
                      const isSelected = activeDraft?.id === draft.id;
                      const rank = rankings.find((r) => r.draftId === draft.id);
                      const overX = draft.platform === "x" && draft.content.length > 280;
                      const shareUrl =
                        draft.platform === "x"
                          ? `https://x.com/intent/tweet?text=${encodeURIComponent(draft.content)}`
                          : `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(draft.content)}`;

                      return (
                        <article
                          key={draft.id}
                          className={`rounded-2xl border p-4 transition ${
                            isSelected
                              ? "border-marigold bg-paper ring-1 ring-marigold/30"
                              : "border-cream-border bg-cream/50 hover:border-navy/30"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded-full bg-navy px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-cream">
                                {draft.platform}
                              </span>
                              <span className="text-xs font-semibold text-navy">
                                {draft.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => setSelectedDraftId(draft.id)}
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                  isSelected
                                    ? "bg-marigold-tint text-marigold-deep"
                                    : "border border-cream-border bg-paper text-navy-soft hover:border-navy"
                                }`}
                              >
                                {isSelected ? "Active" : "Select"}
                              </button>
                              <span
                                className={`font-mono text-[11px] ${
                                  overX ? "font-semibold text-rust" : "text-muted"
                                }`}
                              >
                                {draft.content.length}
                                {draft.platform === "x" ? " / 280" : " chars"}
                              </span>
                            </div>
                          </div>

                          <textarea
                            rows={draft.platform === "x" ? 3 : 5}
                            value={draft.content}
                            onChange={(e) => updateDraftContent(draft.id, e.target.value)}
                            aria-label={`${draft.platform} draft ${draft.title}`}
                            className="mt-3 w-full resize-y rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm leading-relaxed text-navy"
                          />

                          {draft.groundingNotes.length > 0 && (
                            <p className="mt-2 text-[11px] text-sage">
                              ✓ {draft.groundingNotes[0]}
                            </p>
                          )}

                          {rank && (
                            <div className="mt-2.5 rounded-xl bg-cream-deep/70 p-2.5 text-xs">
                              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-navy">
                                <span>Grounded: {Math.round(rank.groundedProbability * 100)}%</span>
                                <span>Hook: {Math.round(rank.hookScore * 100)}%</span>
                                <span>Hinglish: {Math.round(rank.hinglishNaturalness * 100)}%</span>
                                <span className="rounded bg-marigold-tint px-1.5 py-0.5 text-marigold-deep">
                                  Fit: {rank.recommendedPlatform.toUpperCase()}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-muted">{rank.summary}</p>
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void copyDraft(draft)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-navy px-3 py-1.5 text-xs font-semibold text-cream hover:bg-navy-soft"
                            >
                              {copiedId === draft.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-marigold" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  Copy
                                </>
                              )}
                            </button>

                            <a
                              href={shareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-semibold text-navy hover:border-navy"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Share Manually
                            </a>

                            <button
                              type="button"
                              onClick={() => downloadSrt(draft)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-medium text-navy-soft hover:border-navy"
                            >
                              <Download className="h-3.5 w-3.5" />
                              .SRT Captions
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  {/* Mayura Translation + Bulbul Audio Preview */}
                  {activeDraft && (
                    <div className="mt-6 rounded-2xl border border-cream-border bg-cream/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Languages className="h-4 w-4 text-marigold-deep" />
                          <h3 className="text-sm font-semibold text-navy">
                            Mayura Translation &amp; Bulbul Spoken Preview
                          </h3>
                        </div>
                        <span className="font-mono text-[10px] text-muted">
                          Active: {activeDraft.title}
                        </span>
                      </div>

                      <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                        <select
                          aria-label="Target translation language"
                          value={translateTarget}
                          onChange={(e) => setTranslateTarget(e.target.value)}
                          className="rounded-xl border border-cream-border bg-paper px-2.5 py-2 text-xs text-navy"
                        >
                          {SARVAM_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.label} ({l.nativeLabel})
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label="Translation style mode"
                          value={translateMode}
                          onChange={(e) =>
                            setTranslateMode(
                              e.target.value as "code-mixed" | "modern-colloquial" | "formal"
                            )
                          }
                          className="rounded-xl border border-cream-border bg-paper px-2.5 py-2 text-xs text-navy"
                        >
                          <option value="code-mixed">Code-Mixed (Hinglish)</option>
                          <option value="modern-colloquial">Modern Colloquial</option>
                          <option value="formal">Formal</option>
                        </select>

                        <select
                          aria-label="Output script"
                          value={translateScript}
                          onChange={(e) =>
                            setTranslateScript(e.target.value as "native" | "roman")
                          }
                          className="rounded-xl border border-cream-border bg-paper px-2.5 py-2 text-xs text-navy"
                        >
                          <option value="native">Native Script</option>
                          <option value="roman">Romanized</option>
                        </select>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleTranslateActive}
                          disabled={isTranslating}
                          className="inline-flex items-center gap-1.5 rounded-full bg-navy px-4 py-2 text-xs font-semibold text-cream hover:bg-navy-soft disabled:opacity-50"
                        >
                          {isTranslating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Languages className="h-3.5 w-3.5 text-marigold" />
                          )}
                          Translate (Mayura)
                        </button>

                        <button
                          type="button"
                          onClick={handleSpeakPreview}
                          disabled={isSynthesizing}
                          className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-4 py-2 text-xs font-semibold text-navy hover:border-marigold disabled:opacity-50"
                        >
                          {isSynthesizing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5 text-marigold-deep" />
                          )}
                          Listen (Bulbul)
                        </button>
                      </div>

                      {translatedText && (
                        <div className="mt-3 rounded-xl border border-cream-border bg-paper p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-muted">
                              {translateMeta}
                            </span>
                            <button
                              type="button"
                              onClick={() => navigator.clipboard.writeText(translatedText)}
                              className="text-xs font-semibold text-marigold-deep hover:underline"
                            >
                              Copy Translation
                            </button>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap text-sm text-navy">
                            {translatedText}
                          </p>
                        </div>
                      )}

                      {ttsNote && <p className="mt-2.5 text-xs text-muted">{ttsNote}</p>}
                      {audioUrl && (
                        <audio controls src={audioUrl} className="mt-2 w-full">
                          Your browser does not support audio playback.
                        </audio>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>

        {/* Honest Sarvam API Coverage Footer */}
        <footer className="mt-10 rounded-3xl border border-cream-border bg-paper/80 p-5 text-xs text-muted">
          <p className="font-semibold text-navy">
            Sarvam Year-End Hackathon 2026 — Verified API Coverage
          </p>
          <p className="mt-1 leading-relaxed">
            <strong>Integrated via Server Adapters:</strong> Saaras v4 (<code className="font-mono">/speech-to-text</code>, codemix), Sarvam 105B (<code className="font-mono">/v2/chat/completions</code>), Mayura v1 (<code className="font-mono">/translate</code>), Bulbul (<code className="font-mono">/text-to-speech</code>), Dictate (<code className="font-mono">/v2/dictate</code>), Prism (<code className="font-mono">/v2/systemone</code>), and Document AI (<code className="font-mono">/doc-ai/v1/job/parse</code>).{" "}
            <strong>Honest Boundaries:</strong> Voice Agents (Samvaad telephony/org deployments) are deferred to avoid outbound calls and org setup; Content Studio has no public REST API in docs, so <code className="font-mono">.srt</code> captions are exported locally in your browser.
          </p>
        </footer>
      </main>

      <JournalDrawer
        open={journalOpen}
        entries={journalEntries}
        onClose={() => setJournalOpen(false)}
        onSelect={loadJournalEntry}
        onDelete={(id) => setJournalEntries((prev) => deleteJournalEntry(prev, id))}
      />
    </div>
  );
}
