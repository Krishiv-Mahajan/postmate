"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  CalendarClock,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  House,
  Inbox as InboxIcon,
  Languages,
  Layers,
  Link2,
  Mic,
  MessagesSquare,
  NotebookPen,
  PenLine,
  Phone,
  PhoneOff,
  Play,
  Search,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { openingQuestion } from "@/lib/voice/interviewer";
import { groundedRatio, summarizeInbox } from "@/lib/inbox";
import CountUp from "@/components/reactbits/CountUp";
import ShapeGrid from "@/components/reactbits/ShapeGrid";
import StatusMark from "@/components/reactbits/StatusMark";

type Tab = "home" | "interviews" | "inbox" | "journal" | "call";

interface Interview {
  id: string;
  status: string;
  scheduled_for: string;
  duration_s: number | null;
  interaction_id: string | null;
  transcript_language: string | null;
  transcript_source?: string | null;
  transcript_json: string | null;
  notes_page_id: string | null;
  notes_digest: string | null;
  failure_reason: string | null;
  created_at: string;
}

interface Draft {
  id: string;
  interview_id: string;
  platform: "linkedin" | "x";
  language: string;
  body: string;
  verify_status: "unverified" | "ok" | "failed" | "blocked";
  status: string;
  source_map_json: string;
  cut_list_json: string;
  created_at: string;
}

interface Profile {
  name: string;
  call_time_local: string;
  timezone: string;
  phone_e164: string;
}

interface Health {
  mode: "live" | "demo";
  scheduler?: { armed: boolean; reason: string };
  storage?: "disk" | "ephemeral";
  durableStore?: "postgres" | "none";
  models: Record<string, string>;
}

const STATUS_TEXT: Record<string, string> = {
  scheduled: "scheduled",
  dialing: "dialing",
  connected: "connected",
  no_answer: "no answer",
  busy: "busy",
  failed: "failed",
  done: "done",
};

function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function clockLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok && !json.error) throw new Error(`Request failed (${res.status})`);
  return json;
}

export function PostMateApp() {
  const [tab, setTabState] = useState<Tab>("home");
  const [health, setHealth] = useState<Health | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [voice, setVoice] = useState<{ configured: boolean; missing: string[] } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [inbox, setInbox] = useState<Array<Draft & { scheduled_for: string; interview_status: string }>>([]);
  const [sources, setSources] = useState<Array<{ id: string; label?: string; kind: string; characters: number }>>([]);
  const [cutList, setCutList] = useState<Array<{ sourceId: string; text: string; coverage: number }>>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [ranked, setRanked] = useState<Record<string, { confidence: number; summary: string }>>({});
  const [callTurns, setCallTurns] = useState<Array<{ role: "agent" | "user"; text: string }>>([]);
  const [callState, setCallState] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [micError, setMicError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [scheduleOn, setScheduleOn] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [dndAck, setDndAck] = useState(false);
  const schedulerArmed = health?.scheduler?.armed === true;
  const [checkText, setCheckText] = useState("");
  const [checkResult, setCheckResult] = useState<{
    ok: boolean;
    inserted: Array<{ token: string; extra: number }>;
    numbers: string[];
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const setTab = useCallback((next: Tab) => {
    setTabState(next);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `#${next}`);
  }, []);

  useEffect(() => {
    const fromHash = (window.location.hash.replace("#", "") || "home") as Tab;
    if (["home", "interviews", "inbox", "journal", "call"].includes(fromHash)) setTabState(fromHash as Tab);
  }, []);

  const load = useCallback(async () => {
    const [healthRes, listRes] = await Promise.all([
      fetch("/api/health").then((r) => r.json()),
      fetch("/api/interviews").then((r) => r.json()),
    ]);
    setHealth(healthRes);
    setProfile(listRes.profile);
    setInterviews(listRes.interviews ?? []);
    setVoice(listRes.voice ?? null);
    setSelectedId((current) => current ?? listRes.interviews?.[0]?.id ?? null);
    const inboxRes = await fetch("/api/drafts").then((r) => r.json());
    setInbox(inboxRes.drafts ?? []);
  }, []);

  useEffect(() => {
    load().catch(() => setNotice("Could not reach the app server."));
  }, [load]);

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/interviews/${id}`).then((r) => r.json());
    setDrafts(res.drafts ?? []);
    setSources(res.sources ?? []);
  }, []);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId).catch(() => undefined);
  }, [selectedId, loadDetail]);

  const selected = useMemo(() => interviews.find((i) => i.id === selectedId) ?? null, [interviews, selectedId]);
  const scheduled = useMemo(() => interviews.find((i) => i.status === "scheduled") ?? null, [interviews]);
  const inboxSummary = useMemo(() => summarizeInbox(inbox), [inbox]);

  const labelForSource = (id: string) => sources.find((s) => s.id === id)?.label ?? id;

  const callNow = async () => {
    setBusy("call");
    setNotice(null);
    try {
      const body = selected?.status === "scheduled" ? { optInConfirmed: true, interviewId: selected.id } : { optInConfirmed: true };
      const res = await postJson<{ mode: string; note?: string; error?: string; interviewId?: string }>("/api/calls/outbound", body);
      setNotice(res.mode === "live" ? "Dialling. The transcript lands here when the call ends." : res.note ?? res.error ?? "No call was placed.");
      await load();
      if (res.interviewId) setSelectedId(res.interviewId);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Call failed.");
    } finally {
      setBusy(null);
    }
  };

  // A typed number is the whole entry point: no account, no app install. A time
  // only exists when the deployment has a scheduler armed, so the default screen
  // asks for one thing.
  const placeCall = async () => {
    const number = phone.trim();
    if (number.replace(/\D/g, "").length < 10) {
      setNotice("That number looks short. Add the country code.");
      return;
    }
    if (!dndAck) {
      setNotice("Tick the box to confirm the number is yours, or that the person agreed to the call.");
      return;
    }
    setBusy("outbound");
    setNotice(null);
    try {
      const scheduledFor = scheduleOn && scheduleAt ? new Date(scheduleAt).toISOString() : undefined;
      const res = await postJson<{
        mode?: string;
        status?: string;
        note?: string;
        error?: string;
        interviewId?: string;
        to?: string;
        scheduledFor?: string;
      }>("/api/calls/outbound", {
        optInConfirmed: true,
        phone: number,
        scheduledFor,
        dndAcknowledged: dndAck,
      });
      if (res.error) {
        setNotice(res.error);
        return;
      }
      if (res.mode === "scheduled") {
        setNotice(
          `Queued for ${new Date(res.scheduledFor ?? "").toLocaleString()}. No call has been placed yet; it goes out at that time.`
        );
      } else if (res.mode === "live") {
        setNotice(`Dialling ${res.to ?? number}. The transcript lands here when the call ends.`);
      } else {
        setNotice(res.note ?? "No call was placed.");
      }
      await load();
      if (res.interviewId) setSelectedId(res.interviewId);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Call failed.");
    } finally {
      setBusy(null);
    }
  };

  const scheduleTonight = async () => {
    setBusy("schedule");
    try {
      const res = await postJson<{ interview: Interview; scheduledForLabel: string }>("/api/interviews", {});
      setNotice(`Scheduled for ${res.scheduledForLabel}.`);
      await load();
      setSelectedId(res.interview.id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not schedule.");
    } finally {
      setBusy(null);
    }
  };

  const openExample = async () => {
    setBusy("example");
    setNotice(null);
    try {
      const res = await postJson<{
        interviewId: string;
        created: boolean;
        drafts: number;
        grounded: number;
        sources: number;
        note?: string;
        error?: string;
      }>("/api/demo/example", {});
      if (res.error) {
        setNotice(res.error);
        return;
      }
      await load();
      setSelectedId(res.interviewId);
      setTab("inbox");
      setNotice(
        res.created
          ? `Worked example: ${res.sources} sources, ${res.drafts} drafts, ${res.grounded} passed the grounding check. No call was placed.`
          : (res.note ?? "The worked example is open. No call was placed.")
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not open the example.");
    } finally {
      setBusy(null);
    }
  };

  const uploadPage = async (file: File) => {
    setBusy("page");
    setNotice("Reading the page. Document AI parses jobs, so this takes a few seconds.");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("language", "hi-IN");
      form.append("contentType", "handwritten");
      form.append("wait", "1");
      const res = await fetch("/api/notes", { method: "POST", body: form });
      const json = (await res.json()) as { parse?: { status?: string; blocks?: number; mode?: string }; error?: string };
      if (json.error) setNotice(json.error);
      else if (json.parse?.mode === "demo") setNotice("Page stored. No key, so it was not parsed, and nothing was invented in its place.");
      else setNotice(`Parsed ${json.parse?.blocks ?? 0} block(s), status ${json.parse?.status ?? "unknown"}.`);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(null);
    }
  };

  const writeDrafts = async () => {
    if (!selectedId) return;
    setBusy("drafts");
    setNotice("Writing from your words only. Every sentence is checked against the transcript and the page.");
    try {
      const res = await postJson<{ drafts: Array<{ status: string }>; cutList: typeof cutList }>("/api/drafts/generate", {
        interviewId: selectedId,
        persist: true,
      });
      setCutList(res.cutList ?? []);
      setNotice(`${res.drafts.length} drafts, ${res.drafts.filter((d) => d.status === "ok").length} passed the grounding check.`);
      await loadDetail(selectedId);
      const inboxRes = await fetch("/api/drafts").then((r) => r.json());
      setInbox(inboxRes.drafts ?? []);
      setTab("inbox");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not write drafts.");
    } finally {
      setBusy(null);
    }
  };

  const speak = async (text: string) => {
    try {
      setCallState("speaking");
      const res = await postJson<{ audioBase64: string | null; mimeType: string; mode: string }>("/api/tts", {
        text,
        languageCode: "hi-IN",
      });
      if (!res.audioBase64) {
        setCallState("idle");
        return;
      }
      const audio = new Audio(`data:${res.mimeType || "audio/wav"};base64,${res.audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setCallState("idle");
      await audio.play().catch(() => setCallState("idle"));
    } catch {
      setCallState("idle");
    }
  };

  const startBrowserCall = async () => {
    setMicError(null);
    setTab("call");
    if (callTurns.length === 0) {
      const opening = openingQuestion(selected?.notes_digest ?? null);
      setCallTurns([{ role: "agent", text: opening }]);
      await speak(opening);
    }
  };

  const sendTurn = async (turns: Array<{ role: "agent" | "user"; text: string }>) => {
    setCallState("thinking");
    try {
      const res = await postJson<{ reply?: string; error?: string }>("/api/voice/turn", {
        turns,
        notesDigest: selected?.notes_digest ?? null,
      });
      if (res.error) {
        setMicError(res.error);
        setCallState("idle");
        return;
      }
      if (res.reply) {
        setCallTurns([...turns, { role: "agent", text: res.reply }]);
        await speak(res.reply);
      } else {
        setCallState("idle");
      }
    } catch (err) {
      setMicError(err instanceof Error ? err.message : "The agent could not answer.");
      setCallState("idle");
    }
  };

  const toggleMic = async () => {
    setMicError(null);
    if (callState === "listening") {
      recorderRef.current?.stop();
      return;
    }
    if (callState !== "idle") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 1200) {
          setMicError("That was too short to transcribe. Hold the button, speak, then press it again.");
          setCallState("idle");
          return;
        }
        setCallState("thinking");
        try {
          const form = new FormData();
          form.append("file", blob, "turn.webm");
          form.append("languageCode", "hi-IN");
          const res = await fetch("/api/transcribe", { method: "POST", body: form });
          const json = (await res.json()) as { transcript?: string; error?: string };
          if (json.error || !json.transcript) {
            setMicError(json.error ?? "Nothing was transcribed. Try again, a little closer to the mic.");
            setCallState("idle");
            return;
          }
          const next = [...callTurns, { role: "user" as const, text: json.transcript }];
          setCallTurns(next);
          await sendTurn(next);
        } catch (err) {
          setMicError(err instanceof Error ? err.message : "Transcription failed.");
          setCallState("idle");
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setCallState("listening");
    } catch {
      setMicError("The microphone is unavailable or permission was refused. This browser call needs a mic; nothing is scripted in its place.");
      setCallState("idle");
    }
  };

  const finishBrowserCall = async () => {
    setBusy("session");
    try {
      const res = await postJson<{ interviewId: string; sources: number; error?: string }>("/api/voice/session", {
        turns: callTurns,
        language: "hi-IN",
      });
      if (res.error) {
        setMicError(res.error);
        return;
      }
      await load();
      setSelectedId(res.interviewId);
      setCallTurns([]);
      setTab("interviews");
      setNotice(`Saved this call as an interview with ${res.sources} sources. Write drafts from it below.`);
    } catch (err) {
      setMicError(err instanceof Error ? err.message : "Could not save the call.");
    } finally {
      setBusy(null);
    }
  };

  const checkSentence = async () => {
    if (!selectedId || !checkText.trim()) return;
    setBusy("check");
    setCheckResult(null);
    try {
      const res = await postJson<{
        results?: Array<{ ok: boolean; inserted: Array<{ token: string; extra: number }>; numbers: string[] }>;
        error?: string;
      }>("/api/drafts/verify", {
        interviewId: selectedId,
        drafts: [{ platform: "linkedin", body: checkText.trim() }],
      });
      if (res.error) {
        setNotice(res.error);
        return;
      }
      const first = res.results?.[0];
      if (first) setCheckResult({ ok: first.ok, inserted: first.inserted ?? [], numbers: first.numbers ?? [] });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not check that sentence.");
    } finally {
      setBusy(null);
    }
  };

  const rankDrafts = async () => {
    if (!selected || inbox.length === 0) return;
    setBusy("rank");
    try {
      const transcript = selected.transcript_json
        ? (JSON.parse(selected.transcript_json) as Array<{ role: string; text: string }>)
            .filter((t) => t.role === "user")
            .map((t) => t.text)
            .join(" ")
        : selected.notes_digest ?? "";
      const res = await postJson<{ rankings: Array<{ draftId: string; confidence: number; summary: string }>; mode: string }>("/api/rank", {
        transcript,
        drafts: inbox.map((d) => ({
          id: d.id,
          platform: d.platform,
          title: d.platform === "x" ? "X draft" : "LinkedIn draft",
          content: d.body,
          hashtags: [],
          groundingNotes: [],
          characterCount: d.body.length,
        })),
      });
      const map: Record<string, { confidence: number; summary: string }> = {};
      for (const r of res.rankings) map[r.draftId] = { confidence: r.confidence, summary: r.summary };
      setRanked(map);
      setNotice(res.mode === "live" ? "Ranked with Prism. Prism orders drafts; it never overrides the grounding check." : "Demo ranking: no key, local heuristics.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Ranking failed.");
    } finally {
      setBusy(null);
    }
  };

  const copyDraft = async (body: string) => {
    try {
      await navigator.clipboard.writeText(body);
      setNotice("Copied. Nothing is posted for you.");
    } catch {
      setNotice("Copy failed in this browser. Select the text instead.");
    }
  };

  const translate = async (draft: Draft) => {
    setBusy(draft.id);
    try {
      const res = await postJson<{ translatedText: string; mode: string }>("/api/translate", {
        text: draft.body,
        targetLanguageCode: "hi-IN",
        mode: "code-mixed",
        outputScript: "roman",
        sourceLanguageCode: "auto",
      });
      const apply = <T extends { id: string; body: string; language: string }>(prev: T[]) =>
        prev.map((d) => (d.id === draft.id ? { ...d, body: `${d.body}\n\n${res.translatedText}`, language: "hi-IN" } : d));
      setDrafts(apply);
      setInbox(apply);
      setNotice(res.mode === "live" ? "Roman Hindi version added." : "Demo translation: no key, nothing was translated.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Translation failed.");
    } finally {
      setBusy(null);
    }
  };

  const listen = async (draft: Draft) => {
    setBusy(draft.id);
    try {
      const res = await postJson<{ audioBase64: string | null; note?: string }>("/api/tts", {
        text: draft.body.slice(0, 2400),
        languageCode: "hi-IN",
        speaker: "simran_enhi_conversation",
      });
      if (!res.audioBase64) setNotice(res.note ?? "No audio returned.");
      else {
        await new Audio(`data:audio/wav;base64,${res.audioBase64}`).play();
        setNotice("Playing the spoken preview.");
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not play the preview.");
    } finally {
      setBusy(null);
    }
  };

  const filtered = interviews.filter((i) =>
    search.trim() ? (i.notes_digest ?? "").toLowerCase().includes(search.toLowerCase()) : true
  );

  return (
    <div className="relative lg:grid lg:min-h-dvh lg:grid-cols-[216px_minmax(0,1fr)]">
      <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
        {tab === "home" && (
          <ShapeGrid shape="dot" cellSize={32} lineWidth={1} lineColor="#ececec" hoverColor="#dcdcdc" hoverFillColor="#f6f6f6" fillOpacity={0.06} direction="none" speed={0} glow={0} />
        )}
      </div>
      {/* Desktop rail. The mobile app keeps the bottom tabs; on a laptop the
          same four places are always visible instead of hidden behind a bar. */}
      <div className="relative z-10 hidden border-r border-cream-border bg-white lg:block">
      <aside className="px-3 py-4 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center gap-2.5 px-2 py-2">
          <span className="grid h-7 w-7 place-items-center rounded-[2px] bg-navy text-[12px] font-semibold text-[#f7f5f0]">
            P
          </span>
          <span className="flex min-w-0 flex-col leading-none">
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-navy">PostMate</span>
            <span className="label mt-1 text-[9px]">voice to drafts</span>
          </span>
        </div>

        <nav className="mt-5 space-y-0.5">
          {NAV.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              aria-current={tab === key ? "page" : undefined}
              className={`flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-[13px] transition-colors ${
                tab === key ? "bg-cream-deep font-medium text-navy" : "text-navy-soft hover:bg-cream-deep/60 hover:text-navy"
              }`}
            >
              <Icon size={14} strokeWidth={1.7} className={tab === key ? "text-navy" : "text-muted"} />
              <span className="flex-1 text-left">{label}</span>
              {key === "inbox" && inboxSummary.waiting > 0 && (
                <span className="num text-[11px] text-muted">{inboxSummary.waiting}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="mt-auto space-y-2 px-1 pt-6">
          <div className="flex items-center gap-2 rounded-[8px] border border-cream-border px-2.5 py-2">
            <span className={`dot ${health?.mode === "live" ? "live-dot bg-marigold" : "bg-muted"}`} />
            <span className="label text-[9px]">{health?.mode === "live" ? "live" : "demo"}</span>
            {profile?.name && <span className="ml-auto truncate text-[11px] text-muted">{profile.name}</span>}
          </div>
          <a href="/studio" className="btn btn-quiet btn-block justify-start px-2 text-[12px]">
            Studio <ExternalLink size={12} />
          </a>
        </div>
      </aside>
      </div>

      <div className="relative z-10 flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-20 hidden items-center justify-between border-b border-cream-border bg-white px-6 py-2.5 lg:flex">
          <span className="flex items-center gap-2">
            <span className="label">{NAV.find((n) => n.key === tab)?.label ?? "Home"}</span>
            <span className="text-[11px] text-muted">
              {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
            </span>
          </span>
          <span className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className={`dot ${health?.mode === "live" ? "live-dot bg-marigold" : "bg-muted"}`} />
              <span className="label">{health?.mode === "live" ? "live" : "demo"}</span>
            </span>
          </span>
        </header>

        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-cream-border bg-white px-5 py-2.5 lg:hidden">
          <span className="flex items-center gap-2">
            <span className="grid h-6 w-6 place-items-center rounded-[2px] bg-navy text-[11px] font-semibold text-[#f7f5f0]">
              P
            </span>
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-navy">PostMate</span>
            {profile?.name && <span className="label ml-1 text-[9px]">{profile.name}</span>}
          </span>
          <span className="flex items-center gap-1.5">
            <span className={`dot ${health?.mode === "live" ? "live-dot bg-marigold" : "bg-muted"}`} />
            <span className="label text-[9px]">{health?.mode === "live" ? "live" : "demo"}</span>
          </span>
        </header>

        <main className="min-w-0 flex-1 px-5 pb-28 pt-5 lg:px-7 lg:pb-16 lg:pt-6">
          <div className="mx-auto w-full max-w-[980px]">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
              {tab === "home" && (
                <section className="space-y-4">
                  <PageHeader
                    label="Today"
                    title={scheduled ? <>Call at {clockLabel(scheduled.scheduled_for)}</> : "No call set."}
                    sub={
                      scheduled?.notes_page_id
                        ? "The agent has read your page. It will open with what you wrote down."
                        : "One call a day. A page of notes makes it specific instead of general."
                    }
                  />

                  <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_248px] lg:items-start">
                    <div className="panel p-5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="label">Next scheduled call</p>
                          <p className="mt-2 font-mono text-[30px] leading-none tracking-[-0.02em] text-navy">
                            {scheduled ? clockLabel(scheduled.scheduled_for) : "—"}
                          </p>
                          <p className="mt-2 text-[12.5px] text-muted">
                            {scheduled
                              ? `${timeLabel(scheduled.scheduled_for)} · ${STATUS_TEXT[scheduled.status] ?? scheduled.status}`
                              : "Nothing on the calendar. Start one now, or set tonight's."}
                          </p>
                        </div>
                        <span className={`chip ${voice?.configured ? "chip-ok" : ""}`}>
                          {voice?.configured ? "telephony" : "browser"}
                        </span>
                      </div>

                      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                        <button onClick={() => setTab("call")} className="btn btn-primary flex-1">
                          <Phone size={14} />
                          Place a call
                        </button>
                        <button onClick={() => setTab("call")} className="btn">
                          <CalendarClock size={14} />
                          Schedule one
                        </button>
                      </div>

                      <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
                        {voice?.configured
                          ? "Type a number and the agent rings it, in Hinglish, one question at a time."
                          : "Type a number and the agent rings it. This server has no telephony credentials, so it says so instead of pretending. The browser call on the Call screen still works."}
                      </p>
                    </div>

                    <div className="panel overflow-hidden">
                      <div className="border-b border-cream-border px-4 py-2.5">
                        <span className="label">In the inbox</span>
                      </div>
                      <StatRow
                        label="waiting"
                        value={<CountUp to={inboxSummary.waiting} duration={0.7} className="num text-[15px] text-navy" />}
                        hint="drafts"
                      />
                      <StatRow
                        label="grounded"
                        value={<span className="num text-[15px] text-navy">{groundedRatio(inboxSummary)}</span>}
                        hint="passed the check"
                        accent={inboxSummary.waiting > 0 && inboxSummary.grounded === inboxSummary.waiting}
                      />
                      <StatRow
                        label="sources"
                        value={<span className="num text-[15px] text-navy">{sources.length}</span>}
                        hint={selected ? "for the open interview" : "none open"}
                      />
                    </div>
                  </div>

                  <div className="panel overflow-hidden">
                    <div className="flex items-center justify-between border-b border-cream-border px-4 py-2.5">
                      <span className="label">Start here</span>
                      <span className="label text-[9px]">no call needed</span>
                    </div>
                    <ActionRow
                      icon={<Sparkles size={15} />}
                      title={busy === "example" ? "Opening the example" : "Worked example"}
                      hint="A real transcript, a real page, four drafts the real pipeline wrote. Nothing is dialled."
                      onClick={openExample}
                      disabled={busy === "example"}
                    />
                    <ActionRow
                      icon={<FileText size={15} />}
                      title={busy === "page" ? "Reading the page" : "Add a page of notes"}
                      hint="Document AI parses handwriting, and the agent asks about what you wrote."
                      onClick={() => fileRef.current?.click()}
                      disabled={busy === "page"}
                    />
                    <ActionRow
                      icon={<MessagesSquare size={15} />}
                      title="Open the studio"
                      hint="The first build: recorder, translate, dictate, rank. Every control labelled with what it really does."
                      onClick={() => {
                        window.location.href = "/studio";
                      }}
                    />
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadPage(file);
                      }}
                    />
                  </div>

                  {(health?.storage === "ephemeral" || (voice && !voice.configured)) && (
                    <div className="panel overflow-hidden">
                      <div className="border-b border-cream-border px-4 py-2.5">
                        <span className="label">What this instance cannot do</span>
                      </div>
                      {health?.storage === "ephemeral" && (
                        <div className="flex gap-3 border-b border-cream-border px-4 py-3 last:border-b-0">
                          <span className="mt-1.5 dot bg-navy" />
                          <p className="text-[12.5px] leading-relaxed text-muted">
                            {health?.durableStore === "postgres"
                              ? "Interviews and drafts are saved to a Postgres store and survive a server restart. Only this host's working copy on temporary disk does not."
                              : "This host has no writable disk, so interviews and drafts live in temporary storage and reset when the server restarts. Everything else is real."}
                          </p>
                        </div>
                      )}
                      {voice && !voice.configured && (
                        <div className="flex gap-3 px-4 py-3">
                          <span className="mt-1.5 dot bg-rust" />
                          <p className="text-[12.5px] leading-relaxed text-muted">
                            Telephony is not configured on this server, so no call is placed.
                            {voice.missing.length > 0 && (
                              <>
                                {" "}
                                Missing: <span className="num text-navy-soft">{voice.missing.join(" ")}</span>
                              </>
                            )}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {tab === "interviews" && (
                <section className="space-y-4">
                  <PageHeader
                    label="History"
                    title="Interviews"
                    sub={
                      interviews.length === 0
                        ? "Every call lands here with its transcript, in the language you spoke."
                        : `${interviews.length} recorded. Only your turns become sources; the agent's questions never do.`
                    }
                    actions={
                      selected && sources.length > 0 ? (
                        <button onClick={writeDrafts} disabled={busy === "drafts"} className="btn btn-primary">
                          <PenLine size={14} />
                          {busy === "drafts" ? "Writing" : "Write drafts"}
                        </button>
                      ) : null
                    }
                  />

                  <div className="grid items-start gap-4 lg:grid-cols-[264px_minmax(0,1fr)]">
                    <div className="panel overflow-hidden">
                      {interviews.length === 0 ? (
                        <p className="px-4 py-6 text-[13px] leading-relaxed text-muted">
                          Nothing yet. Schedule a call from Home and its transcript appears here.
                        </p>
                      ) : (
                        <ul>
                          {interviews.map((i) => (
                            <li key={i.id} className="border-b border-cream-border last:border-b-0">
                              <button
                                onClick={() => setSelectedId(i.id)}
                                className={`flex w-full items-center justify-between gap-3 border-l-2 px-3.5 py-3 text-left transition-colors ${
                                  selectedId === i.id
                                    ? "border-l-navy bg-cream-deep"
                                    : "border-l-transparent hover:bg-cream-deep/60"
                                }`}
                              >
                                <span className="min-w-0">
                                  <span className="num block text-[12px] text-navy-soft">
                                    {timeLabel(i.scheduled_for)}
                                  </span>
                                  <span className="mt-0.5 block truncate text-[11.5px] text-muted">
                                    {i.transcript_json ? "transcript" : "no transcript"}
                                    {i.duration_s ? ` · ${Math.round(i.duration_s)}s` : ""}
                                  </span>
                                </span>
                                <span className={`chip ${statusChipClass(i.status)}`}>
                                  {STATUS_TEXT[i.status] ?? i.status}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="space-y-4">
                      {!selected ? (
                        <EmptyPanel
                          title="No interview open"
                          body="Pick one on the left, or open the worked example from Home to see the whole pipeline with no phone and no key."
                        />
                      ) : (
                        <>
                          <div className="panel overflow-hidden">
                            <div className="flex items-center justify-between border-b border-cream-border px-4 py-2.5">
                              <span className="label">Transcript</span>
                              <span className="label text-[9px]">
                                {selected.transcript_language ?? "language unknown"}
                                {selected.transcript_json
                                  ? ` · ${(JSON.parse(selected.transcript_json) as Array<unknown>).length} turns`
                                  : ""}
                              </span>
                            </div>
                            {selected.transcript_json ? (
                              <ol>
                                {(JSON.parse(selected.transcript_json) as Array<{ role: string; text: string }>).map(
                                  (turn, index) => (
                                    <li
                                      key={index}
                                      className="grid grid-cols-[46px_minmax(0,1fr)] gap-3 border-b border-cream-border px-4 py-3 last:border-b-0"
                                    >
                                      <span
                                        className={`label pt-0.5 text-[9px] ${
                                          turn.role === "user" ? "text-navy" : ""
                                        }`}
                                      >
                                        {turn.role === "user" ? "you" : "agent"}
                                      </span>
                                      <span
                                        className={`text-[13.5px] leading-[1.65] ${
                                          turn.role === "user" ? "text-navy" : "text-muted"
                                        }`}
                                      >
                                        {turn.text}
                                      </span>
                                    </li>
                                  )
                                )}
                              </ol>
                            ) : (
                              <p className="px-4 py-5 text-[13px] text-muted">
                                No transcript yet. A call that has not happened leaves this empty on purpose.
                              </p>
                            )}
                            {selected.transcript_source === "sample" && (
                              <div className="flex gap-3 border-t border-cream-border bg-cream/40 px-4 py-3">
                                <span className="mt-1.5 dot bg-rust" />
                                <p className="text-[12px] leading-relaxed text-muted">
                                  Sample transcript, written for the worked example. No call was placed, and the drafts
                                  below were built from it by the same code that runs on a real one.
                                </p>
                              </div>
                            )}
                          </div>

                          <div className="panel overflow-hidden">
                            <div className="flex items-center justify-between border-b border-cream-border px-4 py-2.5">
                              <span className="label">Sources</span>
                              <span className="label text-[9px]">your words only</span>
                            </div>
                            {sources.length === 0 ? (
                              <p className="px-4 py-5 text-[13px] leading-relaxed text-muted">
                                Nothing to ground a draft in yet: no transcript turns and no parsed page.
                              </p>
                            ) : (
                              <ul>
                                {sources.map((s) => (
                                  <li
                                    key={s.id}
                                    className="flex items-center justify-between gap-3 border-b border-cream-border px-4 py-2.5 last:border-b-0"
                                  >
                                    <span className="flex min-w-0 items-center gap-2">
                                      <span className="dot bg-line-strong" />
                                      <span className="truncate text-[13px] text-navy-soft">{s.label ?? s.id}</span>
                                    </span>
                                    <span className="num shrink-0 text-[11px] text-muted">{s.characters}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                            <div className="border-t border-cream-border px-4 py-3">
                              <button
                                onClick={writeDrafts}
                                disabled={busy === "drafts" || sources.length === 0}
                                className="btn btn-primary btn-block"
                              >
                                <PenLine size={14} />
                                {busy === "drafts" ? "Writing" : "Write drafts from these words"}
                              </button>
                            </div>
                          </div>

                          <div className="panel overflow-hidden">
                            <div className="border-b border-cream-border px-4 py-2.5">
                              <span className="label">Check any sentence</span>
                            </div>
                            <div className="px-4 py-4">
                              <p className="text-[12.5px] leading-relaxed text-muted">
                                The same check the drafts went through. One word the sources never said and it fails.
                              </p>
                              <textarea
                                value={checkText}
                                onChange={(e) => {
                                  setCheckText(e.target.value);
                                  setCheckResult(null);
                                }}
                                rows={3}
                                placeholder="Type a sentence, or paste one someone else wrote for you."
                                className="field mt-3 resize-none"
                              />
                              <div className="mt-3 flex items-center justify-between gap-4">
                                <button
                                  onClick={() => {
                                    setCheckText(
                                      "Aaj maine deploy pipeline 40% faster kar diya aur teen naye customers onboard kiye."
                                    );
                                    setCheckResult(null);
                                  }}
                                  className="text-[11.5px] text-muted underline decoration-cream-border underline-offset-4 transition-colors hover:text-navy-soft"
                                >
                                  try an invented sentence
                                </button>
                                <button
                                  onClick={checkSentence}
                                  disabled={busy === "check" || checkText.trim().length === 0}
                                  className="btn"
                                >
                                  {busy === "check" ? "Checking" : "Check it"}
                                </button>
                              </div>

                              {checkResult && (
                                <div className="mt-4 flex items-start gap-3 rounded-[8px] border border-cream-border bg-cream/60 p-3">
                                  <StatusMark
                                    status={checkResult.ok ? "done" : "failed"}
                                    size={20}
                                    doneColor="var(--sage)"
                                    errorColor="var(--rust)"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-[13px] font-medium text-navy">
                                      {checkResult.ok ? "Grounded" : "Not grounded"}
                                    </p>
                                    {checkResult.ok ? (
                                      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                                        Every word here appears in the transcript or the page above.
                                      </p>
                                    ) : (
                                      <>
                                        {checkResult.inserted.length > 0 && (
                                          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                                            Not in your sources:{" "}
                                            <span className="text-navy">
                                              {checkResult.inserted.map((i) => i.token).join(", ")}
                                            </span>
                                          </p>
                                        )}
                                        {checkResult.numbers.length > 0 && (
                                          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                                            Numbers you never said:{" "}
                                            <span className="text-navy">{checkResult.numbers.join(", ")}</span>
                                          </p>
                                        )}
                                        {checkResult.inserted.length === 0 && checkResult.numbers.length === 0 && (
                                          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                                            The words are all there, but not in the shape of a sentence the sources
                                            support.
                                          </p>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {tab === "call" && (
                <section className="space-y-4">
                  <PageHeader
                    label="Call"
                    title="Give the agent a number."
                    sub="It dials, asks about your day, and writes the drafts from what you said. No account, no app."
                    actions={
                      <button onClick={() => setTab("home")} className="btn btn-quiet">
                        <ArrowLeft size={14} /> Home
                      </button>
                    }
                  />

                  <div className="panel overflow-hidden">
                    <div className="flex items-center justify-between border-b border-cream-border px-3.5 py-2">
                      <span className="label">Outbound call</span>
                      <span className="flex items-center gap-1.5">
                        <span className={`dot ${health?.mode === "live" ? "live-dot bg-marigold" : "bg-muted"}`} />
                        <span className="label">{voice?.configured ? "telephony armed" : "telephony not configured"}</span>
                      </span>
                    </div>
                    <div className="px-3.5 py-3.5">
                      <label htmlFor="phone" className="label">
                        Phone number
                      </label>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <input
                          id="phone"
                          value={phone}
                          onChange={(event) => setPhone(event.target.value)}
                          inputMode="tel"
                          autoComplete="tel"
                          placeholder={profile?.phone_e164 || "+91 "}
                          className="field num max-w-[240px] flex-1"
                        />
                        {schedulerArmed ? (
                          <button
                            onClick={() => setScheduleOn((value) => !value)}
                            aria-pressed={scheduleOn}
                            className={`btn ${scheduleOn ? "btn-primary" : ""}`}
                          >
                            <CalendarClock size={13} />
                            {scheduleOn ? "Scheduled" : "Schedule for later"}
                          </button>
                        ) : (
                          <span className="text-[11.5px] text-muted">
                            Scheduling is off on this deployment, so this rings now.
                          </span>
                        )}
                      </div>

                      {scheduleOn && (
                        <div className="mt-3 max-w-[240px]">
                          <label htmlFor="when" className="label">
                            Time
                          </label>
                          <input
                            id="when"
                            type="datetime-local"
                            value={scheduleAt}
                            onChange={(event) => setScheduleAt(event.target.value)}
                            className="field num mt-1.5"
                          />
                        </div>
                      )}

                      <label className="mt-3.5 flex items-start gap-2 text-[12px] leading-relaxed text-muted">
                        <input
                          type="checkbox"
                          checked={dndAck}
                          onChange={(event) => setDndAck(event.target.checked)}
                          className="mt-0.5 h-3.5 w-3.5 accent-[#0b0b0c]"
                        />
                        <span>
                          This number is mine, or the person agreed to the call, and it is not on the do-not-disturb
                          list. The agent says it is an AI assistant.
                        </span>
                      </label>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          onClick={placeCall}
                          disabled={busy === "outbound" || !voice?.configured}
                          className="btn btn-primary"
                        >
                          <Phone size={13} />
                          {busy === "outbound"
                            ? "Working"
                            : scheduleOn
                              ? "Schedule the call"
                              : "Call this number"}
                        </button>
                        <span className="text-[11.5px] text-muted">
                          {voice?.configured
                            ? "The number is dialled once. Nothing is stored beyond the transcript."
                            : "No telephony on this server, so the call cannot be placed. The browser session below still works."}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
                    <div className="panel flex flex-col px-5 py-6">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="label">In the browser</p>
                        <span className="flex items-center gap-2">
                          <span
                            className={`dot ${
                              callState === "listening"
                                ? "live-dot bg-rust"
                                : callState === "idle"
                                  ? "bg-muted"
                                  : "live-dot bg-marigold"
                            }`}
                          />
                          <span className="label">{CALL_STATE_TEXT[callState]}</span>
                        </span>
                      </div>
                      <p className="mt-3 text-[22px] font-semibold leading-tight tracking-[-0.01em] text-navy">
                        {CALL_STATE_WORD[callState]}
                      </p>
                      <p className="mt-2 max-w-[34ch] text-[12.5px] leading-relaxed text-muted">
                        {callState === "listening"
                          ? "Speak, then press the button again. Sarvam transcribes it, and the agent answers out loud."
                          : "Nothing is recorded until you press. The microphone is closed the rest of the time."}
                      </p>
                      <button
                        onClick={toggleMic}
                        disabled={callState === "thinking" || callState === "speaking"}
                        className={`btn btn-block mt-4 ${callState === "listening" ? "btn-danger" : "btn-primary"}`}
                      >
                        <Mic size={15} />
                        {callState === "listening"
                          ? "Stop and send"
                          : callState === "thinking"
                            ? "Thinking"
                            : callState === "speaking"
                              ? "Speaking"
                              : callTurns.length === 0
                                ? "Start the call"
                                : "Hold to talk"}
                      </button>
                      <p className="mt-3 text-center text-[11.5px] leading-relaxed text-muted">
                        {callTurns.some((turn) => turn.role === "user")
                          ? "End the call when you are done, and the drafts are written from your turns."
                          : "The agent speaks first. Answer however you actually talk."}
                      </p>
                      {callTurns.some((turn) => turn.role === "user") && (
                        <button
                          onClick={finishBrowserCall}
                          disabled={busy === "session"}
                          className="btn btn-block mt-2"
                        >
                          <PhoneOff size={14} />
                          {busy === "session" ? "Saving" : "End and write drafts from this"}
                        </button>
                      )}
                      {micError && (
                        <div className="mt-4 flex w-full gap-3 rounded-[8px] border border-cream-border p-3">
                          <span className="mt-1.5 dot bg-rust" />
                          <p className="text-[12px] leading-relaxed text-muted">{micError}</p>
                        </div>
                      )}
                    </div>

                    <div className="panel overflow-hidden">
                      <div className="flex items-center justify-between border-b border-cream-border px-4 py-2.5">
                        <span className="label">Conversation</span>
                        <span className="label text-[9px]">
                          {callTurns.length === 0 ? "not started" : `${callTurns.length} turns`}
                        </span>
                      </div>
                      {callTurns.length === 0 ? (
                        <p className="px-4 py-6 text-[13px] leading-relaxed text-muted">
                          Press start and the agent will say hello.
                        </p>
                      ) : (
                        <ol>
                          {callTurns.map((turn, index) => (
                            <li
                              key={index}
                              className="grid grid-cols-[46px_minmax(0,1fr)] gap-3 border-b border-cream-border px-4 py-3 last:border-b-0"
                            >
                              <span
                                className={`label pt-0.5 text-[9px] ${turn.role === "user" ? "text-navy" : ""}`}
                              >
                                {turn.role === "user" ? "you" : "agent"}
                              </span>
                              <span
                                className={`text-[13.5px] leading-[1.65] ${
                                  turn.role === "user" ? "text-navy" : "text-muted"
                                }`}
                              >
                                {turn.text}
                              </span>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {tab === "inbox" && (
                <section className="space-y-4">
                  <PageHeader
                    label="Drafts"
                    title="Post inbox"
                    sub={
                      inbox.length === 0
                        ? "Nothing yet. Drafts appear here after an interview."
                        : `${inbox.length} drafts. Your sentences, chosen and ordered, checked against the transcript before you saw them.`
                    }
                    actions={
                      inbox.length > 1 ? (
                        <button onClick={rankDrafts} disabled={busy === "rank"} className="btn">
                          <Layers size={14} />
                          {busy === "rank" ? "Ranking" : "Rank with Prism"}
                        </button>
                      ) : null
                    }
                  />

                  {inbox.length === 0 ? (
                    <div className="panel flex flex-col items-start gap-3 px-5 py-7">
                      <div className="empty-rule h-px w-24 bg-navy" />
                      <p className="mt-4 text-[14px] font-medium text-navy">The inbox is empty</p>
                      <p className="max-w-[46ch] text-[13px] leading-relaxed text-muted">
                        A worked example fills it in one click: a real transcript, a real page, and the drafts the
                        pipeline wrote from them.
                      </p>
                      <button onClick={openExample} disabled={busy === "example"} className="btn btn-primary mt-1">
                        <Sparkles size={14} />
                        {busy === "example" ? "Opening" : "Open the worked example"}
                      </button>
                    </div>
                  ) : (
                    <>
                      {inbox.map((d) => (
                        <article key={d.id} className="panel p-5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <span className="chip">{d.platform === "x" ? "X" : "LinkedIn"}</span>
                              <span className="num text-[11px] text-muted">{timeLabel(d.scheduled_for)}</span>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <span className={`chip ${d.verify_status === "ok" ? "chip-ok" : "chip-bad"}`}>
                                {d.verify_status === "ok" ? "grounded" : d.verify_status}
                              </span>
                              <span className="num text-[11px] text-muted">{d.body.length}</span>
                            </div>
                          </div>

                          <p className="mt-3 whitespace-pre-wrap text-[13.5px] leading-[1.65] text-navy-soft">
                            {d.body}
                          </p>

                          {ranked[d.id] && (
                            <p className="mt-3 flex items-center gap-2 text-[11.5px] text-muted">
                              <span className="dot bg-navy" />
                              prism {Math.round(ranked[d.id].confidence * 100)}% · {ranked[d.id].summary}
                            </p>
                          )}

                          <SourceMap
                            sourceMapJson={d.source_map_json}
                            labelFor={labelForSource}
                            defaultOpen={d.id === inbox[0]?.id}
                          />

                          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-cream-border pt-3">
                            <button onClick={() => copyDraft(d.body)} className="btn btn-quiet">
                              <Copy size={13} /> Copy
                            </button>
                            <button onClick={() => translate(d)} disabled={busy === d.id} className="btn btn-quiet">
                              <Languages size={13} /> Roman Hindi
                            </button>
                            <button onClick={() => listen(d)} disabled={busy === d.id} className="btn btn-quiet">
                              <Play size={13} /> Listen
                            </button>
                          </div>
                        </article>
                      ))}

                      {cutList.length > 0 && (
                        <div className="panel overflow-hidden">
                          <div className="flex items-center justify-between border-b border-cream-border px-4 py-2.5">
                            <span className="label">Not used</span>
                            <span className="label text-[9px]">your words, not in the draft</span>
                          </div>
                          <ul>
                            {cutList.slice(0, 6).map((cut, index) => (
                              <li
                                key={index}
                                className="border-b border-cream-border px-4 py-3 text-[13px] leading-relaxed text-muted last:border-b-0"
                              >
                                {cut.text}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {tab === "journal" && (
                <section className="space-y-4">
                  <PageHeader
                    label="Notes"
                    title="Journal"
                    sub="Every page and every transcript, in the order they happened."
                  />

                  <div className="panel overflow-hidden">
                    <div className="flex items-center gap-2 border-b border-cream-border px-3.5 py-2.5">
                      <Search size={14} className="text-muted" />
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search your pages"
                        className="w-full bg-transparent text-[13px] text-navy outline-none placeholder:text-muted"
                      />
                      {search && (
                        <button onClick={() => setSearch("")} className="label text-[9px] hover:text-navy-soft">
                          clear
                        </button>
                      )}
                    </div>
                    {filtered.length === 0 ? (
                      <div className="px-5 py-8">
                        <div className="empty-rule h-px w-24 bg-navy" />
                        <p className="mt-4 text-[14px] font-medium text-navy">Nothing written down yet</p>
                        <p className="mt-2 max-w-[40ch] text-[13px] leading-relaxed text-muted">
                          The first interview fills this page. Until then it stays empty on purpose.
                        </p>
                      </div>
                    ) : (
                      <ul>
                        {filtered.map((i) => (
                          <li key={i.id} className="border-b border-cream-border last:border-b-0">
                            <button
                              onClick={() => {
                                setSelectedId(i.id);
                                setTab("interviews");
                              }}
                              className="w-full px-4 py-3.5 text-left transition-colors hover:bg-cream-deep/60"
                            >
                              <span className="flex items-center justify-between gap-3">
                                <span className="num text-[11px] text-muted">{timeLabel(i.scheduled_for)}</span>
                                <span className={`chip ${statusChipClass(i.status)}`}>
                                  {STATUS_TEXT[i.status] ?? i.status}
                                </span>
                              </span>
                              <span className="mt-1.5 line-clamp-2 block text-[13px] leading-relaxed text-navy-soft">
                                {i.notes_digest || "No page for this interview."}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <p className="px-1 text-[11.5px] text-muted">
                    Weekly recap is not built. Saying so beats faking a summary.
                  </p>
                </section>
              )}
            </motion.div>
          </div>
        </main>
      </div>

      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.16 }}
            className="fixed bottom-24 left-1/2 z-30 w-[min(420px,92vw)] -translate-x-1/2 lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0"
          >
            <div className="panel flex items-start gap-3 bg-paper px-4 py-3">
              <span className="mt-1.5 dot shrink-0 bg-navy" />
              <span className="flex-1 text-[12px] leading-relaxed text-navy-soft">{notice}</span>
              <button onClick={() => setNotice(null)} className="label shrink-0 text-[9px] hover:text-navy-soft">
                close
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-cream-border bg-cream/95 pb-[max(0.4rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
        <ul className="grid grid-cols-5">
          {NAV.map(({ key, label, icon: Icon }) => (
            <li key={key}>
              <button
                onClick={() => setTab(key)}
                aria-current={tab === key ? "page" : undefined}
                className={`flex w-full flex-col items-center gap-1 pb-1 pt-2.5 transition-colors ${
                  tab === key ? "text-navy" : "text-muted"
                }`}
              >
                <Icon size={17} strokeWidth={1.8} />
                <span className="label text-[9px] text-inherit">{label.toLowerCase()}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

const NAV: Array<{ key: Tab; label: string; icon: LucideIcon }> = [
  { key: "home", label: "Home", icon: House },
  { key: "interviews", label: "Interviews", icon: MessagesSquare },
  { key: "inbox", label: "Inbox", icon: InboxIcon },
  { key: "journal", label: "Journal", icon: NotebookPen },
  { key: "call", label: "Call", icon: Phone },
];

const CALL_STATE_WORD: Record<"idle" | "listening" | "thinking" | "speaking", string> = {
  idle: "Ready when you are.",
  listening: "Listening.",
  thinking: "Thinking.",
  speaking: "Speaking.",
};

const CALL_STATE_TEXT: Record<"idle" | "listening" | "thinking" | "speaking", string> = {
  idle: "idle",
  listening: "listening",
  thinking: "transcribing and thinking",
  speaking: "speaking",
};

function statusChipClass(status: string): string {
  if (status === "done" || status === "connected" || status === "simulated") return "chip-ok";
  if (status === "failed" || status === "no_answer" || status === "busy") return "chip-bad";
  if (status === "scheduled") return "chip-accent";
  return "";
}

function PageHeader({
  label,
  title,
  sub,
  actions,
}: {
  label: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-cream-border pb-4">
      <div className="min-w-0">
        <p className="label">{label}</p>
        <h1 className="mt-1.5 text-[19px] font-semibold leading-[1.25] tracking-[-0.015em] text-navy">{title}</h1>
        {sub && <p className="mt-1.5 max-w-[68ch] text-[12.5px] leading-[1.6] text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

function StatRow({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-cream-border px-3.5 py-2.5 last:border-b-0">
      <span className="min-w-0">
        <span className="label block text-[9px]">{label}</span>
        {hint && <span className="mt-0.5 block truncate text-[11px] text-muted">{hint}</span>}
      </span>
      <span className={`flex items-baseline gap-1.5 ${accent ? "text-sage" : ""}`}>{value}</span>
    </div>
  );
}

function ActionRow({
  icon,
  title,
  hint,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="group flex w-full items-start gap-3 border-b border-cream-border px-3.5 py-3 text-left transition-colors last:border-b-0 hover:bg-cream-deep/70 disabled:opacity-50"
    >
      <span className="mt-0.5 text-muted transition-colors group-hover:text-navy">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-navy">{title}</span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">{hint}</span>
      </span>
      <ChevronRight size={14} className="mt-1 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

function EmptyPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="panel px-5 py-7">
      <div className="empty-rule h-px w-16 bg-navy" />
      <p className="mt-4 text-[14px] font-medium text-navy">{title}</p>
      <p className="mt-2 max-w-[46ch] text-[13px] leading-relaxed text-muted">{body}</p>
    </div>
  );
}

/**
 * The source map, shown rather than claimed: each sentence of the draft and the
 * turn or page block it came from. Expanded on the first draft so the trace is
 * visible without a click.
 */
function SourceMap({
  sourceMapJson,
  labelFor,
  defaultOpen = false,
}: {
  sourceMapJson: string;
  labelFor: (id: string) => string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  let entries: Array<{ sentence: string; sourceIds: string[] }> = [];
  try {
    entries = JSON.parse(sourceMapJson || "[]");
  } catch {
    entries = [];
  }
  if (entries.length === 0) return null;

  return (
    <div className="mt-3.5">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[11px] text-muted transition-colors hover:text-navy-soft"
      >
        <Link2 size={12} />
        {open ? "Hide source map" : `Source map · ${entries.length}`}
        <ChevronRight size={12} className={`transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open && (
        <ul className="mt-2.5 space-y-1.5 border-l border-cream-border pl-3">
          {entries.map((entry, index) => (
            <li key={index} className="text-[11.5px] leading-relaxed">
              <span className="text-navy-soft">&ldquo;{entry.sentence.slice(0, 90)}&rdquo;</span>
              <span className="text-muted">
                {" "}
                — {entry.sourceIds.length ? entry.sourceIds.map(labelFor).join(", ") : "no source"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
