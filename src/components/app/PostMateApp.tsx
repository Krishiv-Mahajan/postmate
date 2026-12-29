"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { openingQuestion } from "@/lib/voice/interviewer";
import { groundedRatio, summarizeInbox } from "@/lib/inbox";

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
  const [callPhone, setCallPhone] = useState("+91 ");
  const [callAt, setCallAt] = useState("");
  const [dndAck, setDndAck] = useState(false);
  const schedulerArmed = health?.scheduler?.armed === true;
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [ranked, setRanked] = useState<Record<string, { confidence: number; summary: string }>>({});
  const [callTurns, setCallTurns] = useState<Array<{ role: "agent" | "user"; text: string }>>([]);
  const [callState, setCallState] = useState<"idle" | "listening" | "thinking" | "speaking">("idle");
  const [micError, setMicError] = useState<string | null>(null);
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

  const scheduledForIso = (raw: string): { ok: boolean; iso?: string } => {
    const value = raw.trim();
    if (!value) return { ok: true };
    const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/);
    if (!match) return { ok: false };
    const [, d, m, y, hh, mm] = match;
    const when = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
    if (Number.isNaN(when.getTime()) || when.getMonth() !== Number(m) - 1 || when.getDate() !== Number(d)) {
      return { ok: false };
    }
    return { ok: true, iso: when.toISOString() };
  };

  const placeCall = async () => {
    const when = scheduledForIso(callAt);
    if (!when.ok) {
      setNotice("Use day/month/year and a 24-hour time, for example 29/12/2026 21:00.");
      return;
    }
    setBusy("call");
    setNotice(null);
    try {
      const res = await postJson<{
        mode?: string;
        status?: string;
        interviewId?: string;
        note?: string;
        error?: string;
        to?: string;
        scheduledFor?: string;
      }>("/api/calls/outbound", {
        optInConfirmed: true,
        phone: callPhone.trim() || undefined,
        scheduledFor: when.iso,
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
        setNotice(`Dialling ${res.to ?? "the number"}. The transcript lands here when the call ends.`);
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
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col">
      <header className="sticky top-0 z-20 flex items-baseline justify-between border-b border-cream-border bg-cream/90 px-6 py-4 backdrop-blur">
        <div className="flex items-baseline gap-3">
          <span className="label text-navy-soft">PostMate</span>
          {profile && <span className="label">{profile.name}</span>}
        </div>
        <span className="flex items-center gap-2">
          <span className={`h-1.5 w-1.5 rounded-full ${health?.mode === "live" ? "live-dot bg-marigold" : "bg-muted"}`} />
          <span className="label">{health?.mode === "live" ? "live" : "demo"}</span>
        </span>
      </header>

      <main className="flex-1 px-6 pb-28 pt-8">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
            {tab === "home" && (
              <section className="space-y-10">
                <div>
                  <p className="label">{scheduled ? "next call" : "schedule"}</p>
                  <h1 className="mt-3 font-serif text-[34px] leading-[1.1] tracking-[-0.01em]">
                    {scheduled ? (
                      <>
                        {clockLabel(scheduled.scheduled_for)}
                        <span className="text-muted"> / </span>
                        <span className="text-muted">{timeLabel(scheduled.scheduled_for).split(",")[0]}</span>
                      </>
                    ) : (
                      <>
                        No call set<span className="text-muted">.</span>
                      </>
                    )}
                  </h1>
                  <p className="mt-4 max-w-[34ch] text-[15px] leading-relaxed text-muted">
                    {scheduled?.notes_page_id
                      ? "The agent has read your page. It will open with what you wrote down."
                      : "One call a day. A page of notes makes it specific instead of general."}
                  </p>
                </div>

                <div className="space-y-0">
                  <Row label="call" value={scheduled ? "scheduled" : "none"} />
                  <Row label="page" value={scheduled?.notes_page_id ? "read" : "none"} />
                  <Row
                    label="drafts waiting"
                    value={String(inboxSummary.waiting)}
                    accent={inboxSummary.waiting > 0}
                  />
                  <Row label="grounded" value={groundedRatio(inboxSummary)} />
                </div>

                <div className="space-y-3">
                  <label className="block">
                    <span className="label">number to call</span>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={callPhone}
                      onChange={(e) => setCallPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="mt-2 w-full rounded-[3px] border border-cream-border bg-transparent px-3 py-3 text-[16px] text-navy outline-none focus:border-marigold"
                    />
                  </label>

                  {schedulerArmed ? (
                    <label className="block">
                      <span className="label">call at (optional)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={callAt}
                        onChange={(e) => setCallAt(e.target.value)}
                        placeholder="29/12/2026 21:00"
                        className="mt-2 w-full rounded-[3px] border border-cream-border bg-transparent px-3 py-3 text-[15px] text-navy outline-none focus:border-marigold"
                      />
                      <span className="mt-2 block text-[13px] leading-relaxed text-muted">
                        Day/month/year, then a 24-hour time, for example 29/12/2026 21:00. Leave it empty to call now.
                      </span>
                    </label>
                  ) : null}

                  <label className="flex items-start gap-2.5 text-[13px] leading-relaxed text-muted">
                    <input
                      type="checkbox"
                      checked={dndAck}
                      onChange={(e) => setDndAck(e.target.checked)}
                      className="mt-1 h-3.5 w-3.5 accent-[#c9974a]"
                    />
                    <span>
                      This number is mine, or the person agreed to the call, and it is not on the do-not-disturb list.
                      The agent says at the start that it is an AI assistant.
                    </span>
                  </label>

                  <button
                    onClick={placeCall}
                    disabled={busy === "call" || !voice?.configured}
                    className="w-full rounded-[3px] bg-navy px-4 py-3.5 text-[15px] font-semibold text-[#0b0c0e] transition-opacity hover:opacity-90 disabled:bg-cream-deep disabled:text-navy-soft"
                  >
                    {busy === "call"
                      ? callAt
                        ? "Queuing"
                        : "Dialling"
                      : callAt
                        ? "Schedule this call"
                        : "Call this number now"}
                  </button>

                  {!voice?.configured && (
                    <p className="text-[13px] leading-relaxed text-muted">
                      Telephony is not configured on this server, so a typed number cannot be dialled. The browser call
                      below still works.
                    </p>
                  )}

                  {!schedulerArmed && (
                    <p className="text-[12.5px] leading-relaxed text-muted">
                      Calling for later is off on this deployment, so this rings now.
                    </p>
                  )}

                  <button
                    onClick={startBrowserCall}
                    className="w-full rounded-[3px] border border-cream-border px-4 py-3 text-[14px] text-navy-soft transition-colors hover:border-marigold"
                  >
                    Or test in this browser, no phone number
                  </button>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={openExample}
                      disabled={busy === "example"}
                      className="rounded-[3px] border border-cream-border px-3 py-3 text-[13px] text-navy-soft transition-colors hover:border-muted disabled:opacity-50"
                    >
                      {busy === "example" ? "Opening" : "Worked example"}
                    </button>
                    <button
                      onClick={scheduleTonight}
                      disabled={busy === "schedule"}
                      className="rounded-[3px] border border-cream-border px-3 py-3 text-[13px] text-navy-soft transition-colors hover:border-muted disabled:opacity-50"
                    >
                      Schedule tonight
                    </button>
                  </div>
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={busy === "page"}
                    className="w-full rounded-[3px] border border-cream-border px-3 py-3 text-[13px] text-navy-soft transition-colors hover:border-muted disabled:opacity-50"
                  >
                    {busy === "page" ? "Reading" : "Add a page"}
                  </button>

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

                {health?.storage === "ephemeral" && (
                  <p className="border-t border-cream-border pt-5 text-[13px] leading-relaxed text-muted">
                    <span className="mr-2 inline-block h-2 w-2 translate-y-[-1px] bg-marigold" />
                    {health?.durableStore === "postgres"
                      ? "Interviews and drafts are saved to a Postgres store and survive a server restart. Only this host's working copy on temporary disk does not."
                      : "This host has no writable disk, so interviews and drafts live in temporary storage and reset when the server restarts. Everything else is real."}
                  </p>
                )}

                {voice && !voice.configured && (
                  <p className="border-t border-cream-border pt-5 text-[13px] leading-relaxed text-muted">
                    <span className="mr-2 inline-block h-2 w-2 translate-y-[-1px] bg-rust" />
                    Telephony is not configured on this server, so no call is placed.
                    {voice.missing.length > 0 && (
                      <>
                        {" "}Missing: <span className="num text-navy-soft">{voice.missing.join(" ")}</span>
                      </>
                    )}
                  </p>
                )}
              </section>
            )}

            {tab === "interviews" && (
              <section className="space-y-8">
                <h1 className="font-serif text-[30px] leading-tight">Interviews</h1>

                {interviews.length === 0 ? (
                  <p className="border-t border-cream-border pt-6 text-[15px] text-muted">
                    No interviews yet. Schedule one from Home; it appears here with its transcript.
                  </p>
                ) : (
                  <ul className="border-t border-cream-border">
                    {interviews.map((i) => (
                      <li key={i.id} className="border-b border-cream-border">
                        <button
                          onClick={() => setSelectedId(i.id)}
                          className={`flex w-full items-baseline justify-between gap-4 py-4 text-left transition-colors ${
                            selectedId === i.id ? "text-navy" : "text-navy-soft hover:text-navy"
                          }`}
                        >
                          <span className="flex items-baseline gap-3">
                            <span className={`h-3 w-[2px] ${selectedId === i.id ? "bg-marigold" : "bg-transparent"}`} />
                            <span className="num text-[13px]">{timeLabel(i.scheduled_for)}</span>
                          </span>
                          <span className="label">
                            {STATUS_TEXT[i.status] ?? i.status}
                            {i.duration_s ? ` · ${Math.round(i.duration_s)}s` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {selected && selected.transcript_json && (
                  <div>
                    <p className="label mb-4">
                      transcript{selected.transcript_language ? ` · ${selected.transcript_language}` : ""}
                    </p>
                    <ol className="space-y-5">
                      {(JSON.parse(selected.transcript_json) as Array<{ role: string; text: string }>).map((turn, index) => (
                        <li key={index} className="grid grid-cols-[42px_1fr] gap-3">
                          <span className={`label pt-1 ${turn.role === "user" ? "text-marigold" : ""}`}>
                            {turn.role === "user" ? "you" : "agt"}
                          </span>
                          <span className={`text-[15px] leading-relaxed ${turn.role === "user" ? "text-navy" : "text-muted"}`}>
                            {turn.text}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-5 border-t border-cream-border pt-4 text-[13px] text-muted">
                      Only your turns become sources. The agent&apos;s questions never do.
                    </p>
                    {selected.transcript_source === "sample" && (
                      <p className="mt-4 border-t border-cream-border pt-4 text-[13px] leading-relaxed text-muted">
                        <span className="mr-2 inline-block h-2 w-2 translate-y-[-1px] bg-rust" />
                        Sample transcript, written for the worked example. No call was placed, and the drafts below were
                        built from it by the same code that runs on a real one.
                      </p>
                    )}
                  </div>
                )}

                {selected && (
                  <div>
                    <p className="label mb-4">sources</p>
                    {sources.length === 0 ? (
                      <p className="text-[15px] text-muted">Nothing to ground a draft in yet: no transcript turns and no parsed page.</p>
                    ) : (
                      <ul className="border-t border-cream-border">
                        {sources.map((s) => (
                          <li key={s.id} className="flex items-baseline justify-between border-b border-cream-border py-3">
                            <span className="text-[14px] text-navy-soft">{s.label ?? s.id}</span>
                            <span className="num text-[12px] text-muted">{s.characters}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <button
                      onClick={writeDrafts}
                      disabled={busy === "drafts" || sources.length === 0}
                      className="mt-6 w-full rounded-[3px] bg-marigold px-4 py-3.5 text-[15px] font-medium text-[#0b0c0e] disabled:opacity-40"
                    >
                      {busy === "drafts" ? "Writing" : "Write drafts from these words"}
                    </button>

                    <div className="mt-8 border-t border-cream-border pt-5">
                      <p className="label">check any sentence</p>
                      <p className="mt-2 text-[13px] leading-relaxed text-muted">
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
                        className="mt-3 w-full resize-none rounded-[3px] border border-cream-border bg-transparent p-3 text-[14px] leading-relaxed text-navy outline-none placeholder:text-muted focus:border-marigold"
                      />
                      <div className="mt-3 flex items-center justify-between gap-4">
                        <button
                          onClick={() => {
                            setCheckText(
                              "Aaj maine deploy pipeline 40% faster kar diya aur teen naye customers onboard kiye."
                            );
                            setCheckResult(null);
                          }}
                          className="label text-muted underline decoration-cream-border underline-offset-4 hover:text-navy-soft"
                        >
                          try an invented sentence
                        </button>
                        <button
                          onClick={checkSentence}
                          disabled={busy === "check" || checkText.trim().length === 0}
                          className="rounded-[3px] border border-cream-border px-4 py-2.5 text-[13px] text-navy-soft transition-colors hover:border-muted disabled:opacity-40"
                        >
                          {busy === "check" ? "Checking" : "Check it"}
                        </button>
                      </div>

                      {checkResult && (
                        <div className="mt-4 border-t border-cream-border pt-4">
                          <p className="flex items-baseline gap-2">
                            <span className={`h-2 w-2 translate-y-[-1px] ${checkResult.ok ? "bg-marigold" : "bg-rust"}`} />
                            <span className="label">{checkResult.ok ? "grounded" : "not grounded"}</span>
                          </p>
                          {checkResult.ok ? (
                            <p className="mt-2 text-[13px] leading-relaxed text-muted">
                              Every word here appears in the transcript or the page above.
                            </p>
                          ) : (
                            <>
                              {checkResult.inserted.length > 0 && (
                                <p className="mt-2 text-[13px] leading-relaxed text-muted">
                                  Not in your sources:{" "}
                                  <span className="text-navy">{checkResult.inserted.map((i) => i.token).join(", ")}</span>
                                </p>
                              )}
                              {checkResult.numbers.length > 0 && (
                                <p className="mt-2 text-[13px] leading-relaxed text-muted">
                                  Numbers you never said:{" "}
                                  <span className="text-navy">{checkResult.numbers.join(", ")}</span>
                                </p>
                              )}
                              {checkResult.inserted.length === 0 && checkResult.numbers.length === 0 && (
                                <p className="mt-2 text-[13px] text-muted">
                                  The words are all there, but not in the shape of a sentence the sources support.
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {tab === "call" && (
              <section className="space-y-8">
                <div>
                  <button onClick={() => setTab("home")} className="label text-muted hover:text-navy-soft">
                    &larr; home
                  </button>
                  <p className="label mt-6">browser call</p>
                  <h1 className="mt-3 font-serif text-[30px] leading-tight">Say it out loud.</h1>
                  <p className="mt-3 max-w-[38ch] text-[14px] leading-relaxed text-muted">
                    Your microphone, Sarvam&apos;s ears, and the agent answering in its own voice. Nothing here is a
                    recording of a phone call, and nothing is scripted.
                  </p>
                </div>

                <div className="space-y-5 border-t border-cream-border pt-5">
                  {callTurns.length === 0 ? (
                    <p className="text-[15px] text-muted">Press the button and the agent will say hello.</p>
                  ) : (
                    <ol className="space-y-5">
                      {callTurns.map((turn, index) => (
                        <li key={index} className="grid grid-cols-[42px_1fr] gap-3">
                          <span className={`label pt-1 ${turn.role === "user" ? "text-marigold" : ""}`}>
                            {turn.role === "user" ? "you" : "agt"}
                          </span>
                          <span className={`text-[15px] leading-relaxed ${turn.role === "user" ? "text-navy" : "text-muted"}`}>
                            {turn.text}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                <div className="space-y-3 border-t border-cream-border pt-5">
                  <button
                    onClick={toggleMic}
                    disabled={callState === "thinking" || callState === "speaking"}
                    className={`w-full rounded-[3px] px-4 py-3.5 text-[15px] font-medium transition-opacity disabled:opacity-50 ${
                      callState === "listening"
                        ? "border border-rust text-rust"
                        : "bg-marigold text-[#0b0c0e] hover:opacity-90"
                    }`}
                  >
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
                  <p className="label text-muted">
                    {callState === "listening"
                      ? "listening"
                      : callState === "thinking"
                        ? "transcribing and thinking"
                        : callState === "speaking"
                          ? "speaking"
                          : "idle"}
                  </p>

                  {callTurns.some((turn) => turn.role === "user") && (
                    <button
                      onClick={finishBrowserCall}
                      disabled={busy === "session"}
                      className="w-full rounded-[3px] border border-cream-border px-3 py-3 text-[13px] text-navy-soft transition-colors hover:border-muted disabled:opacity-50"
                    >
                      {busy === "session" ? "Saving" : "End and write drafts from this"}
                    </button>
                  )}

                  {micError && (
                    <p className="border-t border-cream-border pt-4 text-[13px] leading-relaxed text-muted">
                      <span className="mr-2 inline-block h-2 w-2 translate-y-[-1px] bg-rust" />
                      {micError}
                    </p>
                  )}
                </div>
              </section>
            )}

            {tab === "inbox" && (
              <section className="space-y-8">
                <div>
                  <h1 className="font-serif text-[30px] leading-tight">Post inbox</h1>
                  <p className="mt-3 max-w-[38ch] text-[14px] leading-relaxed text-muted">
                    {inbox.length === 0
                      ? "Nothing yet. Drafts appear here after an interview."
                      : `${inbox.length} drafts. Your sentences, chosen and ordered, checked against the transcript before you saw them.`}
                  </p>
                </div>

                {inbox.length > 1 && (
                  <button
                    onClick={rankDrafts}
                    disabled={busy === "rank"}
                    className="w-full rounded-[3px] border border-cream-border px-4 py-3 text-[13px] text-navy-soft transition-colors hover:border-muted disabled:opacity-50"
                  >
                    {busy === "rank" ? "Ranking with Prism" : "Rank with Prism"}
                  </button>
                )}

                {inbox.map((d) => (
                  <article key={d.id} className="border-t border-cream-border pt-5">
                    <div className="flex items-baseline justify-between">
                      <span className="label">
                        {d.platform === "x" ? "x" : "linkedin"}
                        <span className="ml-3 text-muted">{timeLabel(d.scheduled_for)}</span>
                      </span>
                      <span className="flex items-baseline gap-3">
                        <span className={`label ${d.verify_status === "ok" ? "text-marigold" : "text-rust"}`}>
                          {d.verify_status === "ok" ? "grounded" : d.verify_status}
                        </span>
                        <span className="num text-[11px] text-muted">{d.body.length}</span>
                      </span>
                    </div>

                    <p className="mt-4 whitespace-pre-wrap text-[15px] leading-[1.75] text-navy-soft">{d.body}</p>

                    {ranked[d.id] && (
                      <p className="mt-3 text-[12px] text-muted">
                        prism {Math.round(ranked[d.id].confidence * 100)}% · {ranked[d.id].summary}
                      </p>
                    )}

                    <SourceMap sourceMapJson={d.source_map_json} labelFor={labelForSource} defaultOpen={d.id === inbox[0]?.id} />

                    <div className="mt-4 flex flex-wrap items-center gap-4">
                      <Action onClick={() => copyDraft(d.body)}>copy</Action>
                      <Action onClick={() => translate(d)} disabled={busy === d.id}>roman hindi</Action>
                      <Action onClick={() => listen(d)} disabled={busy === d.id}>listen</Action>
                    </div>
                  </article>
                ))}

                {cutList.length > 0 && (
                  <div className="border-t border-cream-border pt-5">
                    <p className="label">not used</p>
                    <ul className="mt-3 space-y-2">
                      {cutList.slice(0, 6).map((cut, index) => (
                        <li key={index} className="border-l border-cream-border pl-3 text-[13px] leading-relaxed text-muted">
                          {cut.text}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-[12px] text-muted">In your words, not in the draft.</p>
                  </div>
                )}
              </section>
            )}

            {tab === "journal" && (
              <section className="space-y-8">
                <h1 className="font-serif text-[30px] leading-tight">Journal</h1>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your pages"
                  className="w-full border-b border-cream-border bg-transparent pb-3 text-[15px] text-navy outline-none placeholder:text-muted focus:border-marigold"
                />
                {filtered.length === 0 ? (
                  <div className="pt-2">
                    <div className="empty-rule h-px w-24 bg-marigold" />
                    <p className="mt-6 font-serif text-[22px]">Nothing written down yet</p>
                    <p className="mt-2 max-w-[32ch] text-[14px] leading-relaxed text-muted">
                      The first interview fills this page. Until then it stays empty on purpose.
                    </p>
                  </div>
                ) : (
                  <ul className="border-t border-cream-border">
                    {filtered.map((i) => (
                      <li key={i.id} className="border-b border-cream-border py-4">
                        <p className="num text-[12px] text-muted">{timeLabel(i.scheduled_for)}</p>
                        <p className="mt-2 line-clamp-3 text-[14px] leading-relaxed text-navy-soft">
                          {i.notes_digest || "No page for this interview."}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[12px] text-muted">Weekly recap is not built. Saying so beats faking a summary.</p>
              </section>
            )}
        </motion.div>
      </main>

      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.16 }}
            className="fixed bottom-24 left-1/2 z-30 w-[min(420px,90vw)] -translate-x-1/2 rounded-[3px] border border-cream-border bg-paper px-4 py-3"
          >
            <div className="flex items-start justify-between gap-4">
              <span className="text-[12px] leading-relaxed text-navy-soft">{notice}</span>
              <button onClick={() => setNotice(null)} className="label shrink-0">
                close
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <nav className="fixed bottom-0 left-1/2 z-20 w-full max-w-[480px] -translate-x-1/2 border-t border-cream-border bg-cream/95 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur">
        <ul className="grid grid-cols-4">
          {(
            [
              ["home", "home"],
              ["interviews", "interviews"],
              ["inbox", "inbox"],
              ["journal", "journal"],
            ] as Array<[Tab, string]>
          ).map(([key, label]) => (
            <li key={key}>
              <button
                onClick={() => setTab(key)}
                className={`relative w-full py-4 transition-colors ${tab === key ? "text-marigold" : "text-muted hover:text-navy-soft"}`}
              >
                {tab === key && <span className="absolute inset-x-4 top-0 h-px bg-marigold" />}
                <span className="label !text-inherit">{label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between border-t border-cream-border py-3 last:border-b">
      <span className="label">{label}</span>
      <span className={`num text-[13px] ${accent ? "text-marigold" : "text-navy-soft"}`}>{value}</span>
    </div>
  );
}

function Action({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="label transition-colors hover:text-marigold disabled:opacity-40">
      {children}
    </button>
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
    <div className="mt-4">
      <button onClick={() => setOpen((v) => !v)} className="label transition-colors hover:text-marigold">
        {open ? "hide source" : `source (${entries.length})`}
      </button>
      {open && (
        <ul className="mt-3 space-y-2 border-l border-cream-border pl-3">
          {entries.map((entry, index) => (
            <li key={index} className="text-[12px] leading-relaxed">
              <span className="text-navy-soft">&ldquo;{entry.sentence.slice(0, 90)}&rdquo;</span>
              <span className="text-muted"> — {entry.sourceIds.length ? entry.sourceIds.map(labelFor).join(", ") : "no source"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
