"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Languages,
  Loader2,
  MessageSquare,
  Mic,
  Phone,
  PhoneCall,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Volume2,
  X,
} from "lucide-react";
import {
  DEFAULT_CALL_SCHEDULE,
  SARVAM_LANGUAGES,
  SYNTHETIC_CALL_TURNS,
  type ApiMode,
  type CallRecord,
  type CallSchedule,
  type CallTurn,
  type DraftVariant,
  type JournalEntry,
  type PrismRanking,
  type SamvaadProvisioningStatus,
  type TonePreset,
} from "@/lib/types";
import {
  deleteJournalEntry,
  loadCallHistory,
  loadCallSchedule,
  loadJournalEntries,
  saveCallHistory,
  saveCallSchedule,
  upsertJournalEntry,
} from "@/lib/storage";
import { generateSrtFromText } from "@/lib/text-utils";
import { JournalDrawer } from "./JournalDrawer";

interface HealthPayload {
  ok: boolean;
  mode: ApiMode;
  deploymentGuard?: {
    isPublicDeployment: boolean;
    liveAllowed: boolean;
    hourlyBudgetLimit: number;
    reason: string;
  };
  samvaad?: SamvaadProvisioningStatus;
}

type StudioTab = "call" | "transcript" | "inbox";

export function PostMateStudio() {
  const [activeTab, setActiveTab] = useState<StudioTab>("call");
  const [health, setHealth] = useState<HealthPayload>({ ok: true, mode: "demo" });
  const [journalOpen, setJournalOpen] = useState(false);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);

  // Call-first schedule & history
  const [schedule, setSchedule] = useState<CallSchedule>(DEFAULT_CALL_SCHEDULE);
  const [phoneInput, setPhoneInput] = useState("");
  const [showScheduleSetup, setShowScheduleSetup] = useState(false);
  const [callHistory, setCallHistory] = useState<CallRecord[]>([]);
  const [isDialing, setIsDialing] = useState(false);

  // Two-way adaptive conversation state
  const [turns, setTurns] = useState<CallTurn[]>([
    {
      role: "agent",
      text: "Evening! PostMate calling for your 2-minute check-in. Aaj actually kya build, debug, ya learn kiya?",
    },
  ]);
  const [replyInput, setReplyInput] = useState("");
  const [isTurnBusy, setIsTurnBusy] = useState(false);
  const [isSimulatingComplete, setIsSimulatingComplete] = useState(false);

  // Optional Browser Mic Fallback (Saaras)
  const [showBrowserFallback, setShowBrowserFallback] = useState(false);
  const [isMicRecording, setIsMicRecording] = useState(false);
  const [isMicTranscribing, setIsMicTranscribing] = useState(false);
  const micRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micChunksRef = useRef<Blob[]>([]);

  // Post Inbox & Focused Editor
  const [drafts, setDrafts] = useState<DraftVariant[]>([]);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);

  // Progressive disclosure inside Focused Editor
  const [showRefinements, setShowRefinements] = useState(false);
  const [handwrittenNote, setHandwrittenNote] = useState("");
  const [isOcrLoading, setIsOcrLoading] = useState(false);
  const ocrFileRef = useRef<HTMLInputElement | null>(null);

  const [rankings, setRankings] = useState<PrismRanking[]>([]);
  const [isRanking, setIsRanking] = useState(false);

  const [translateTarget, setTranslateTarget] = useState("hi-IN");
  const [translateMode, setTranslateMode] = useState<"code-mixed" | "modern-colloquial" | "formal">("code-mixed");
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

  // Feedback / Retry / Clipboard
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryAction, setRetryAction] = useState<{ label: string; run: () => void } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setJournalEntries(loadJournalEntries());
    setSchedule(loadCallSchedule());
    setCallHistory(loadCallHistory());

    fetch("/api/health")
      .then((r) => r.json())
      .then((data: HealthPayload) => {
        if (data?.ok) setHealth(data);
      })
      .catch(() => {
        // Keep safe demo default
      });
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      dictateStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [audioUrl]);

  const samvaadLiveReady = Boolean(health.samvaad?.liveDialingAllowed);

  const activeDraft = useMemo(() => {
    if (drafts.length === 0) return null;
    return drafts.find((d) => d.id === selectedDraftId) ?? drafts[0];
  }, [drafts, selectedDraftId]);

  const transcriptText = useMemo(
    () =>
      turns
        .map((t) => `${t.role === "agent" ? "Interviewer" : "You"}: ${t.text}`)
        .join("\n"),
    [turns]
  );

  function clearAlerts() {
    setErrorMessage(null);
    setRetryAction(null);
    setStatusMessage(null);
  }

  function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    clearAlerts();
    const digits = phoneInput.replace(/\D/g, "");
    const masked = digits.length >= 4 ? `•••• ${digits.slice(-4)}` : schedule.phoneMasked;
    const next: CallSchedule = {
      ...schedule,
      phoneMasked: masked,
    };
    setSchedule(next);
    saveCallSchedule(next);
    setPhoneInput("");
    setShowScheduleSetup(false);
    setStatusMessage(
      next.optInConfirmed
        ? `Evening call preference saved (${next.callTime} ${next.timezone}).`
        : "Preferences saved. Opt-in consent is still off."
    );
  }

  async function handleRequestOutboundCall() {
    clearAlerts();
    if (!schedule.optInConfirmed) {
      setShowScheduleSetup(true);
      setErrorMessage("Please confirm opt-in consent in Call Setup before requesting a phone call.");
      return;
    }

    if (!samvaadLiveReady) {
      const record: CallRecord = {
        id: `setup-${Date.now()}`,
        createdAt: new Date().toISOString(),
        scheduledFor: `${schedule.callTime} ${schedule.timezone}`,
        status: "setup-required",
        mode: "setup-required",
        languageCode: schedule.languageCode,
        turns: [],
        transcriptText: "",
        failureReason: health.samvaad?.reason || "Samvaad Voice Agent provisioning incomplete.",
      };
      const updated = [record, ...callHistory];
      setCallHistory(updated);
      saveCallHistory(updated);
      setShowScheduleSetup(true);
      setErrorMessage(
        "Live phone calling requires server-side Samvaad provisioning. Use Simulated Interview Demo below to test the full conversation-to-draft pipeline."
      );
      return;
    }

    if (!phoneInput.trim()) {
      setShowScheduleSetup(true);
      setErrorMessage("Enter your E.164 phone number (e.g. +919876543210) to place a live provisioned call.");
      return;
    }

    setIsDialing(true);
    try {
      const res = await fetch("/api/calls/outbound", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userPhoneNumber: phoneInput.trim(),
          optInConfirmed: schedule.optInConfirmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not place outbound call.");

      const record: CallRecord = {
        id: `call-${Date.now()}`,
        attemptId: data.attemptId,
        createdAt: new Date().toISOString(),
        scheduledFor: `${schedule.callTime} ${schedule.timezone}`,
        status: data.status === "scheduled" ? "scheduled" : "setup-required",
        mode: data.mode === "live" ? "live" : "setup-required",
        languageCode: schedule.languageCode,
        turns: [],
        transcriptText: "",
      };
      const updated = [record, ...callHistory];
      setCallHistory(updated);
      saveCallHistory(updated);
      setStatusMessage(data.message);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Outbound call failed.");
      setRetryAction({ label: "Retry Call", run: () => void handleRequestOutboundCall() });
    } finally {
      setIsDialing(false);
    }
  }

  async function runSimulatedInterviewFixture() {
    clearAlerts();
    setIsSimulatingComplete(true);
    try {
      const res = await fetch("/api/calls/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete",
          turns: SYNTHETIC_CALL_TURNS,
          languageCode: schedule.languageCode,
          tone: schedule.tone,
          handwrittenNote: handwrittenNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Simulation failed.");

      setTurns(SYNTHETIC_CALL_TURNS);
      const nextCalls = [data.callRecord as CallRecord, ...callHistory];
      setCallHistory(nextCalls);
      saveCallHistory(nextCalls);

      const nextDrafts = (data.drafts ?? []) as DraftVariant[];
      setDrafts(nextDrafts);
      setSelectedDraftId(nextDrafts[0]?.id ?? null);
      setRankings([]);
      setTranslatedText("");
      setActiveTab("inbox");
      setStatusMessage(
        `Simulated evening interview completed → ${nextDrafts.length} grounded drafts added to your Post Inbox.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Simulated call failed.");
      setRetryAction({ label: "Retry Simulation", run: () => void runSimulatedInterviewFixture() });
    } finally {
      setIsSimulatingComplete(false);
    }
  }

  async function handleSendSimulatedTurn(e?: React.FormEvent) {
    e?.preventDefault();
    const userText = replyInput.trim();
    if (!userText) return;
    clearAlerts();

    const updatedTurns: CallTurn[] = [...turns, { role: "user", text: userText }];
    setTurns(updatedTurns);
    setReplyInput("");
    setIsTurnBusy(true);

    try {
      const res = await fetch("/api/calls/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "turn",
          turns: updatedTurns,
          languageCode: schedule.languageCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Follow-up failed.");
      setTurns((prev) => [...prev, { role: "agent", text: data.reply }]);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not get follow-up.");
    } finally {
      setIsTurnBusy(false);
    }
  }

  async function handleCompleteCurrentTranscript() {
    const userLines = turns.filter((t) => t.role === "user");
    if (userLines.length === 0) {
      setErrorMessage("Share at least one reply in the interview before generating drafts.");
      return;
    }
    clearAlerts();
    setIsSimulatingComplete(true);
    try {
      const res = await fetch("/api/calls/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete",
          turns,
          languageCode: schedule.languageCode,
          tone: schedule.tone,
          handwrittenNote: handwrittenNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create drafts.");

      const nextCalls = [data.callRecord as CallRecord, ...callHistory];
      setCallHistory(nextCalls);
      saveCallHistory(nextCalls);

      const nextDrafts = (data.drafts ?? []) as DraftVariant[];
      setDrafts(nextDrafts);
      setSelectedDraftId(nextDrafts[0]?.id ?? null);
      setRankings([]);
      setTranslatedText("");
      setActiveTab("inbox");
      setStatusMessage(`Created ${nextDrafts.length} grounded drafts from your interview transcript.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Draft creation failed.");
      setRetryAction({
        label: "Retry Drafts",
        run: () => void handleCompleteCurrentTranscript(),
      });
    } finally {
      setIsSimulatingComplete(false);
    }
  }

  async function toggleBrowserMicFallback() {
    if (isMicRecording) {
      if (micRecorderRef.current && micRecorderRef.current.state !== "inactive") {
        micRecorderRef.current.stop();
      }
      setIsMicRecording(false);
      return;
    }
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Browser microphone is unavailable. Type your reply directly instead.");
      return;
    }
    clearAlerts();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      micChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      micRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) micChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
        const blob = new Blob(micChunksRef.current, { type: "audio/webm" });
        if (blob.size === 0) return;

        setIsMicTranscribing(true);
        try {
          const form = new FormData();
          form.append("file", blob, "fallback-reply.webm");
          form.append("languageCode", schedule.languageCode);
          const res = await fetch("/api/transcribe", { method: "POST", body: form });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Transcription failed.");
          setReplyInput((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : "Could not transcribe audio.");
        } finally {
          setIsMicTranscribing(false);
        }
      };

      recorder.start();
      setIsMicRecording(true);
    } catch {
      setErrorMessage("Microphone permission denied.");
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
        body: JSON.stringify({ transcript: transcriptText, drafts }),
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
      setTranslateMeta(`${data.provider} · ${data.chunksUsed} chunk(s) · ${data.mode}`);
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
          languageCode: translatedText.trim() ? translateTarget : schedule.languageCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "TTS preview failed.");

      if (data.audioBase64) {
        const binary = atob(data.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: data.mimeType || "audio/wav" });
        const nextUrl = URL.createObjectURL(blob);
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioUrl(nextUrl);
        setTtsNote(`Bulbul audio ready (${data.provider}).`);
      } else {
        setTtsNote(data.note || "Demo Mode: playing browser Web Speech preview.");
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
          form.append("languageCode", schedule.languageCode);
          const res = await fetch("/api/dictate", { method: "POST", body: form });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Dictate failed.");
          updateDraftContent(activeDraft.id, data.editedText);
          setStatusMessage(`Applied voice edit via ${data.provider} (${data.mode}).`);
        } catch (err) {
          setErrorMessage(err instanceof Error ? err.message : "Dictate edit failed.");
        } finally {
          setIsDictateBusy(false);
        }
      };
      recorder.start();
      setIsDictating(true);
    } catch {
      setErrorMessage("Microphone permission denied.");
    }
  }

  async function handleOcrUpload(file: File) {
    clearAlerts();
    setIsOcrLoading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("languageCode", schedule.languageCode);
      form.append("contentType", "handwritten");
      const res = await fetch("/api/ocr", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Document AI parse failed.");
      if (data.markdown) {
        setHandwrittenNote((prev) => (prev ? `${prev}\n\n${data.markdown}` : data.markdown));
      }
      setStatusMessage(data.note || `Parsed handwritten note (${data.mode} mode).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not parse handwritten note.");
    } finally {
      setIsOcrLoading(false);
    }
  }

  async function copyDraft(draft: DraftVariant) {
    try {
      await navigator.clipboard.writeText(draft.content);
      setCopiedId(draft.id);
      setTimeout(() => setCopiedId(null), 1800);
      saveCurrentToJournal("copied");
    } catch {
      setErrorMessage("Clipboard write failed. Please copy the draft manually.");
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
    setStatusMessage("Downloaded local .srt caption file.");
  }

  function saveCurrentToJournal(status: "draft" | "ready" | "copied" = "ready") {
    const firstUser = turns.find((t) => t.role === "user")?.text ?? "Evening Call Reflection";
    const title = firstUser.length > 56 ? `${firstUser.slice(0, 53)}…` : firstUser;
    const now = new Date().toISOString();
    const id = activeEntryId ?? `pm-${Date.now()}`;
    const existing = journalEntries.find((e) => e.id === id);

    const entry: JournalEntry = {
      id,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      title,
      transcript: transcriptText,
      handwrittenNote: handwrittenNote.trim() || undefined,
      languageCode: schedule.languageCode,
      tone: schedule.tone,
      drafts,
      selectedDraftId: activeDraft?.id,
      rankings: rankings.length > 0 ? rankings : undefined,
      mode: health.mode,
      status,
    };

    setActiveEntryId(id);
    setJournalEntries((prev) => upsertJournalEntry(prev, entry));
    setStatusMessage("Saved to local Post Journal.");
  }

  function loadJournalEntry(entry: JournalEntry) {
    clearAlerts();
    setActiveEntryId(entry.id);
    setDrafts(entry.drafts);
    setSelectedDraftId(entry.selectedDraftId ?? entry.drafts[0]?.id ?? null);
    setRankings(entry.rankings ?? []);
    setHandwrittenNote(entry.handwrittenNote ?? "");
    const parsedTurns: CallTurn[] = entry.transcript
      .split(/\n+/)
      .filter(Boolean)
      .map((line) =>
        /^Interviewer:/i.test(line)
          ? { role: "agent", text: line.replace(/^Interviewer:\s*/i, "") }
          : { role: "user", text: line.replace(/^You:\s*/i, "") }
      );
    if (parsedTurns.length > 0) setTurns(parsedTurns);
    setActiveTab("inbox");
    setStatusMessage(`Loaded "${entry.title}" from journal.`);
  }

  const activeRanking = activeDraft ? rankings.find((r) => r.draftId === activeDraft.id) : undefined;
  const overX = activeDraft?.platform === "x" && activeDraft.content.length > 280;
  const shareUrl = activeDraft
    ? activeDraft.platform === "x"
      ? `https://x.com/intent/tweet?text=${encodeURIComponent(activeDraft.content)}`
      : `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(activeDraft.content)}`
    : "#";

  return (
    <div className="min-h-screen pb-16">
      <a
        href="#postmate-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-navy focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-cream"
      >
        Skip to main content
      </a>

      {/* Restrained Editorial Header */}
      <header className="sticky top-0 z-30 border-b border-cream-border bg-cream/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy text-marigold">
              <PhoneCall className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-lg font-bold tracking-tight text-navy sm:text-xl">
                  PostMate
                </h1>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    samvaadLiveReady
                      ? "bg-sage-tint text-sage"
                      : "bg-marigold-tint text-marigold-deep"
                  }`}
                >
                  {samvaadLiveReady ? "Samvaad Live" : "Simulated Demo"}
                </span>
              </div>
              <p className="text-[11px] text-muted">
                Your evening AI phone interviewer &amp; grounded post editor
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setJournalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3.5 py-1.5 text-xs font-semibold text-navy hover:border-navy"
          >
            <BookOpen className="h-3.5 w-3.5 text-marigold-deep" />
            <span>Journal</span>
            <span className="rounded-full bg-cream-deep px-1.5 py-0.5 font-mono text-[10px]">
              {journalEntries.length}
            </span>
          </button>
        </div>

        {/* Clean 3-Tab Navigation */}
        <nav aria-label="Primary workspace" className="mx-auto max-w-3xl px-4 sm:px-6">
          <div role="tablist" className="flex gap-6 border-t border-cream-border/70">
            {(
              [
                { id: "call", label: "Call" },
                { id: "transcript", label: `Transcript (${turns.length})` },
                { id: "inbox", label: `Post Inbox (${drafts.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`border-b-2 py-2.5 text-xs font-semibold transition ${
                  activeTab === tab.id
                    ? "border-marigold text-navy"
                    : "border-transparent text-muted hover:text-navy"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main id="postmate-main" className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
        {/* Live-Safe Alerts */}
        <div aria-live="polite" className="mb-4 space-y-2">
          {errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rust/30 bg-rust-tint px-4 py-3 text-xs text-rust"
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
                    className="rounded-full bg-rust px-3 py-1 text-[11px] font-semibold text-paper"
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
                  className="rounded-full p-1 hover:bg-rust/10"
                >
                  <X className="h-3.5 w-3.5" />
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

        {/* TAB 1: CALL HOME */}
        {activeTab === "call" && (
          <div className="space-y-5">
            {/* Hero: Next Scheduled Call */}
            <section className="studio-card rounded-3xl p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-marigold-deep">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Next Evening Interview
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    samvaadLiveReady
                      ? "bg-sage-tint text-sage"
                      : "bg-cream-deep text-navy-soft"
                  }`}
                >
                  {samvaadLiveReady ? "Samvaad Provisioned" : "Setup Required for Real Phone"}
                </span>
              </div>

              <h2 className="mt-3 font-serif text-2xl font-semibold leading-snug text-navy sm:text-3xl">
                {schedule.optInConfirmed
                  ? `Scheduled for ${schedule.callTime} (${schedule.timezone})`
                  : "An AI interviewer that calls you—not another blank form."}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {samvaadLiveReady
                  ? `Language: ${schedule.languageCode} · Phone: ${schedule.phoneMasked || "Enter on call"}. Opt-in confirmed.`
                  : "Samvaad telephony is not provisioned on this server yet, so no real phone calls are placed. Run the Simulated Evening Call below to experience the full two-way interview → grounded post pipeline."}
              </p>

              {/* ONE Primary Action */}
              <div className="mt-6 flex flex-wrap items-center gap-3">
                {samvaadLiveReady ? (
                  <button
                    type="button"
                    onClick={handleRequestOutboundCall}
                    disabled={isDialing}
                    className="inline-flex items-center gap-2 rounded-full bg-navy px-6 py-3 text-sm font-semibold text-cream shadow-sm transition hover:bg-navy-soft disabled:opacity-50"
                  >
                    {isDialing ? (
                      <Loader2 className="h-4 w-4 animate-spin text-marigold" />
                    ) : (
                      <Phone className="h-4 w-4 text-marigold" />
                    )}
                    Call Me Now (Samvaad)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={runSimulatedInterviewFixture}
                    disabled={isSimulatingComplete}
                    className="inline-flex items-center gap-2 rounded-full bg-navy px-6 py-3 text-sm font-semibold text-cream shadow-sm transition hover:bg-navy-soft disabled:opacity-50"
                  >
                    {isSimulatingComplete ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-marigold" />
                        Running Simulated Call…
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4 text-marigold" />
                        Run Simulated Evening Call
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab("transcript")}
                  className="rounded-full border border-cream-border bg-paper px-4 py-3 text-xs font-semibold text-navy hover:border-navy"
                >
                  Interactive Chat / Mic Fallback
                </button>
              </div>

              <div className="mt-5 border-t border-cream-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowScheduleSetup((v) => !v)}
                  aria-expanded={showScheduleSetup}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-soft hover:text-navy"
                >
                  {showScheduleSetup ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                  Opt-in Phone Setup &amp; Samvaad Provisioning Status
                </button>

                {showScheduleSetup && (
                  <form onSubmit={handleSaveSchedule} className="mt-4 space-y-4">
                    {!samvaadLiveReady && (
                      <div className="rounded-2xl border border-marigold/40 bg-marigold-tint/60 p-3.5 text-xs text-navy">
                        <div className="flex items-start gap-2">
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-marigold-deep" />
                          <div>
                            <p className="font-semibold">Setup Required for Live Phone Calling</p>
                            <p className="mt-1 text-navy-soft">
                              {health.samvaad?.reason}
                            </p>
                            {health.samvaad?.missingFields && health.samvaad.missingFields.length > 0 && (
                              <p className="mt-1.5 font-mono text-[10px] text-marigold-deep">
                                Missing: {health.samvaad.missingFields.join(", ")}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="block text-xs font-medium text-navy-soft">
                        Evening Time
                        <input
                          type="time"
                          value={schedule.callTime}
                          onChange={(e) => setSchedule((s) => ({ ...s, callTime: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                        />
                      </label>

                      <label className="block text-xs font-medium text-navy-soft">
                        Timezone
                        <input
                          type="text"
                          value={schedule.timezone}
                          onChange={(e) => setSchedule((s) => ({ ...s, timezone: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                        />
                      </label>

                      <label className="block text-xs font-medium text-navy-soft">
                        Spoken Language
                        <select
                          value={schedule.languageCode}
                          onChange={(e) => setSchedule((s) => ({ ...s, languageCode: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                        >
                          {SARVAM_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-medium text-navy-soft">
                        Phone Number (masked locally; never sent in Demo Mode)
                        <input
                          type="tel"
                          value={phoneInput}
                          onChange={(e) => setPhoneInput(e.target.value)}
                          placeholder={schedule.phoneMasked || "+91 98765 43210"}
                          className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                        />
                      </label>

                      <label className="block text-xs font-medium text-navy-soft">
                        Draft Tone
                        <select
                          value={schedule.tone}
                          onChange={(e) =>
                            setSchedule((s) => ({ ...s, tone: e.target.value as TonePreset }))
                          }
                          className="mt-1 w-full rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm text-navy"
                        >
                          <option value="hinglish-authentic">Hinglish Authentic</option>
                          <option value="crisp-builder">Crisp Builder</option>
                          <option value="reflective">Reflective</option>
                        </select>
                      </label>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-navy-soft">
                      <input
                        type="checkbox"
                        checked={schedule.optInConfirmed}
                        onChange={(e) =>
                          setSchedule((s) => ({ ...s, optInConfirmed: e.target.checked }))
                        }
                        className="mt-0.5 h-4 w-4 rounded border-cream-border accent-navy"
                      />
                      <span>
                        I explicitly opt in to a single-user evening interview schedule. No unsolicited calls or public auto-posting.
                      </span>
                    </label>

                    <button
                      type="submit"
                      className="rounded-full bg-navy px-5 py-2 text-xs font-semibold text-cream hover:bg-navy-soft"
                    >
                      Save Call Preferences
                    </button>
                  </form>
                )}
              </div>
            </section>

            {/* Call History */}
            <section className="studio-card rounded-3xl p-5 sm:p-6">
              <h3 className="font-serif text-lg font-semibold text-navy">Recent Call Log</h3>
              {callHistory.length === 0 ? (
                <p className="mt-2 text-xs text-muted">
                  No calls recorded yet. Run a simulated evening call above to inspect the full transcript and generated drafts.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-cream-border">
                  {callHistory.slice(0, 6).map((call) => (
                    <li key={call.id} className="flex items-center justify-between gap-3 py-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                              call.status === "connected"
                                ? "bg-sage-tint text-sage"
                                : call.status === "simulated"
                                  ? "bg-marigold-tint text-marigold-deep"
                                  : "bg-cream-deep text-navy-soft"
                            }`}
                          >
                            {call.status}
                          </span>
                          <span className="font-mono text-[11px] text-muted">
                            {new Date(call.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {call.failureReason && (
                          <p className="mt-1 text-xs text-muted">{call.failureReason}</p>
                        )}
                      </div>
                      {call.turns.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setTurns(call.turns);
                            setActiveTab("transcript");
                          }}
                          className="rounded-full border border-cream-border bg-paper px-3 py-1 text-xs font-medium text-navy hover:border-navy"
                        >
                          View Transcript
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: TWO-WAY TRANSCRIPT */}
        {activeTab === "transcript" && (
          <section className="studio-card rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-xl font-semibold text-navy">
                  Two-Way Evening Interview
                </h2>
                <p className="text-xs text-muted">
                  Adaptive follow-up conversation (Simulated Demo or optional Browser Voice Fallback).
                </p>
              </div>
              <button
                type="button"
                onClick={runSimulatedInterviewFixture}
                disabled={isSimulatingComplete}
                className="rounded-full border border-cream-border bg-cream px-3 py-1.5 text-xs font-semibold text-navy hover:border-marigold"
              >
                Load Synthetic Call
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {turns.map((turn, idx) => (
                <div
                  key={idx}
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    turn.role === "agent"
                      ? "bg-cream-deep/70 text-navy"
                      : "ml-auto bg-navy text-cream"
                  }`}
                >
                  <span className="mb-1 block font-mono text-[10px] uppercase opacity-75">
                    {turn.role === "agent" ? "Interviewer" : "You"}
                  </span>
                  {turn.text}
                </div>
              ))}
            </div>

            <form onSubmit={handleSendSimulatedTurn} className="mt-5 space-y-3 border-t border-cream-border pt-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={replyInput}
                  onChange={(e) => setReplyInput(e.target.value)}
                  placeholder="Answer in English or Hinglish…"
                  aria-label="Your interview reply"
                  className="flex-1 rounded-full border border-cream-border bg-paper px-4 py-2.5 text-sm text-navy placeholder:text-muted/70"
                />
                <button
                  type="submit"
                  disabled={isTurnBusy || !replyInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-navy px-4 py-2.5 text-xs font-semibold text-cream hover:bg-navy-soft disabled:opacity-50"
                >
                  {isTurnBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Reply
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowBrowserFallback((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-soft hover:text-navy"
                >
                  <Mic className="h-3.5 w-3.5 text-marigold-deep" />
                  {showBrowserFallback ? "Hide Browser Mic Fallback" : "Optional: Browser Mic Fallback (Saaras)"}
                </button>

                <button
                  type="button"
                  onClick={handleCompleteCurrentTranscript}
                  disabled={isSimulatingComplete}
                  className="inline-flex items-center gap-1.5 rounded-full bg-marigold px-4 py-2 text-xs font-semibold text-navy hover:bg-marigold/90 disabled:opacity-50"
                >
                  {isSimulatingComplete ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MessageSquare className="h-3.5 w-3.5" />
                  )}
                  Finish Call &amp; Create Drafts
                </button>
              </div>

              {showBrowserFallback && (
                <div className="rounded-2xl border border-dashed border-cream-border bg-cream/50 p-3 text-xs text-muted">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>Speak a short reply (≤20s) to transcribe via Saaras into the box above.</span>
                    <button
                      type="button"
                      onClick={toggleBrowserMicFallback}
                      disabled={isMicTranscribing}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                        isMicRecording
                          ? "bg-rust text-paper"
                          : "border border-cream-border bg-paper text-navy"
                      }`}
                    >
                      {isMicTranscribing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Transcribing…
                        </>
                      ) : isMicRecording ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          Stop Mic
                        </>
                      ) : (
                        <>
                          <Mic className="h-3.5 w-3.5 text-marigold-deep" />
                          Speak Reply
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </form>
          </section>
        )}

        {/* TAB 3: POST INBOX & FOCUSED EDITOR */}
        {activeTab === "inbox" && (
          <div className="space-y-5">
            {drafts.length === 0 ? (
              <section className="studio-card rounded-3xl p-8 text-center">
                <Sparkles className="mx-auto h-7 w-7 text-marigold-deep" />
                <h2 className="mt-3 font-serif text-xl font-semibold text-navy">
                  Your Post Inbox is empty
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Run a simulated evening call or finish a transcript to generate fact-grounded LinkedIn &amp; X drafts.
                </p>
                <button
                  type="button"
                  onClick={runSimulatedInterviewFixture}
                  disabled={isSimulatingComplete}
                  className="mt-4 inline-flex items-center gap-2 rounded-full bg-navy px-5 py-2.5 text-xs font-semibold text-cream"
                >
                  Run Simulated Evening Call
                </button>
              </section>
            ) : (
              <>
                {/* Inbox Selector Strip */}
                <section aria-label="Post Inbox" className="flex gap-2 overflow-x-auto pb-1">
                  {drafts.map((d) => {
                    const selected = activeDraft?.id === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedDraftId(d.id)}
                        className={`shrink-0 rounded-2xl border px-4 py-2.5 text-left transition ${
                          selected
                            ? "border-marigold bg-paper shadow-xs"
                            : "border-cream-border bg-cream/60 hover:border-navy/40"
                        }`}
                      >
                        <span className="block font-mono text-[10px] font-semibold uppercase text-marigold-deep">
                          {d.platform}
                        </span>
                        <span className="text-xs font-semibold text-navy">{d.title}</span>
                      </button>
                    );
                  })}
                </section>

                {/* Focused Editor */}
                {activeDraft && (
                  <section className="studio-card rounded-3xl p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-navy px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-cream">
                          {activeDraft.platform}
                        </span>
                        <h2 className="font-serif text-lg font-semibold text-navy">
                          {activeDraft.title}
                        </h2>
                      </div>
                      <span
                        className={`font-mono text-xs ${
                          overX ? "font-semibold text-rust" : "text-muted"
                        }`}
                      >
                        {activeDraft.content.length}
                        {activeDraft.platform === "x" ? " / 280" : " chars"}
                      </span>
                    </div>

                    <textarea
                      rows={activeDraft.platform === "x" ? 4 : 7}
                      value={activeDraft.content}
                      onChange={(e) => updateDraftContent(activeDraft.id, e.target.value)}
                      aria-label="Focused draft editor"
                      className="mt-3 w-full resize-y rounded-2xl border border-cream-border bg-paper p-4 text-sm leading-relaxed text-navy"
                    />

                    {activeDraft.groundingNotes.length > 0 && (
                      <p className="mt-2 text-xs text-sage">
                        ✓ {activeDraft.groundingNotes[0]}
                      </p>
                    )}

                    {activeRanking && (
                      <div className="mt-3 rounded-2xl bg-cream-deep/70 p-3 text-xs">
                        <div className="flex flex-wrap gap-3 font-mono text-[11px] text-navy">
                          <span>Grounded: {Math.round(activeRanking.groundedProbability * 100)}%</span>
                          <span>Hook: {Math.round(activeRanking.hookScore * 100)}%</span>
                          <span>Hinglish: {Math.round(activeRanking.hinglishNaturalness * 100)}%</span>
                          <span>Fit: {activeRanking.recommendedPlatform.toUpperCase()}</span>
                        </div>
                        <p className="mt-1 text-muted">{activeRanking.summary}</p>
                      </div>
                    )}

                    {/* Primary Export Actions */}
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copyDraft(activeDraft)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-navy px-4 py-2 text-xs font-semibold text-cream hover:bg-navy-soft"
                      >
                        {copiedId === activeDraft.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-marigold" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            Copy Draft
                          </>
                        )}
                      </button>

                      <a
                        href={shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-4 py-2 text-xs font-semibold text-navy hover:border-navy"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Share Manually
                      </a>

                      <button
                        type="button"
                        onClick={() => saveCurrentToJournal("ready")}
                        className="inline-flex items-center gap-1.5 rounded-full bg-marigold px-4 py-2 text-xs font-semibold text-navy hover:bg-marigold/90"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save
                      </button>
                    </div>

                    {/* Progressive Disclosure: Refinement Tools */}
                    <div className="mt-5 border-t border-cream-border pt-4">
                      <button
                        type="button"
                        onClick={() => setShowRefinements((v) => !v)}
                        aria-expanded={showRefinements}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-soft hover:text-navy"
                      >
                        {showRefinements ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                        Refinement Tools (Mayura, Bulbul, Prism, Dictate, Document AI, .SRT)
                      </button>

                      {showRefinements && (
                        <div className="mt-4 space-y-4">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={handleRankWithPrism}
                              disabled={isRanking}
                              className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-semibold text-navy"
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
                              onClick={toggleDictateEdit}
                              disabled={isDictateBusy}
                              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                                isDictating
                                  ? "bg-rust text-paper"
                                  : "border border-cream-border bg-paper text-navy"
                              }`}
                            >
                              {isDictateBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : isDictating ? (
                                <Square className="h-3 w-3 fill-current" />
                              ) : (
                                <Mic className="h-3.5 w-3.5 text-marigold-deep" />
                              )}
                              {isDictating ? "Stop Dictate" : "Dictate Voice Edit"}
                            </button>

                            <button
                              type="button"
                              onClick={() => downloadSrt(activeDraft)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-medium text-navy-soft"
                            >
                              <Download className="h-3.5 w-3.5" />
                              .SRT Captions
                            </button>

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
                              className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-3 py-1.5 text-xs font-medium text-navy-soft"
                            >
                              <FileText className="h-3.5 w-3.5 text-marigold-deep" />
                              {isOcrLoading ? "Parsing Note…" : "Attach Handwritten Note"}
                            </button>
                          </div>

                          {/* Mayura + Bulbul */}
                          <div className="rounded-2xl border border-cream-border bg-cream/60 p-4">
                            <div className="grid gap-2 sm:grid-cols-3">
                              <select
                                aria-label="Target translation language"
                                value={translateTarget}
                                onChange={(e) => setTranslateTarget(e.target.value)}
                                className="rounded-xl border border-cream-border bg-paper px-2.5 py-2 text-xs text-navy"
                              >
                                {SARVAM_LANGUAGES.map((l) => (
                                  <option key={l.code} value={l.code}>
                                    {l.label}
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
                                <option value="code-mixed">Code-Mixed</option>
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
                                className="inline-flex items-center gap-1.5 rounded-full bg-navy px-4 py-1.5 text-xs font-semibold text-cream"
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
                                className="inline-flex items-center gap-1.5 rounded-full border border-cream-border bg-paper px-4 py-1.5 text-xs font-semibold text-navy"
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
                              <div className="mt-3 rounded-xl border border-cream-border bg-paper p-3 text-xs">
                                <span className="font-mono text-[10px] text-muted">{translateMeta}</span>
                                <p className="mt-1 whitespace-pre-wrap text-sm text-navy">{translatedText}</p>
                              </div>
                            )}

                            {ttsNote && <p className="mt-2 text-xs text-muted">{ttsNote}</p>}
                            {audioUrl && (
                              <audio controls src={audioUrl} className="mt-2 w-full">
                                Your browser does not support audio playback.
                              </audio>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* Concise Transparency Footer */}
        <footer className="mt-10 text-center text-[11px] leading-relaxed text-muted">
          PostMate · Samvaad Voice Agents ({samvaadLiveReady ? "configured" : "setup required"}) · Saaras, Sarvam 105B, Mayura, Bulbul, Dictate, Prism &amp; Document AI ({health.mode} mode) · Local-first, no auto-posting.
        </footer>
      </main>

      <JournalDrawer
        open={journalOpen}
        entries={journalEntries}
        onClose={() => setJournalOpen(false)}
        onSelect={loadJournalEntry}
        onDelete={(id: string) => setJournalEntries((prev) => deleteJournalEntry(prev, id))}
      />
    </div>
  );
}
