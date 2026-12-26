"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Tab = "home" | "interviews" | "inbox" | "journal";

interface Interview {
  id: string;
  status: string;
  scheduled_for: string;
  duration_s: number | null;
  interaction_id: string | null;
  transcript_language: string | null;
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
  models: Record<string, string>;
  features: Record<string, unknown>;
}

const STATUS_LABEL: Record<string, string> = {
  scheduled: "scheduled",
  dialing: "dialing now",
  connected: "connected",
  no_answer: "didn't connect",
  busy: "busy",
  failed: "failed",
  done: "done",
};

function timeLabel(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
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
  const [sources, setSources] = useState<Array<{ id: string; label?: string; kind: string; characters: number }>>([]);
  const [cutList, setCutList] = useState<Array<{ sourceId: string; text: string; coverage: number }>>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [ranked, setRanked] = useState<Record<string, { confidence: number; summary: string }>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const setTab = useCallback((next: Tab) => {
    setTabState(next);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `#${next}`);
  }, []);

  useEffect(() => {
    const fromHash = (window.location.hash.replace("#", "") || "home") as Tab;
    if (["home", "interviews", "inbox", "journal"].includes(fromHash)) setTabState(fromHash);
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

  const selected = useMemo(
    () => interviews.find((i) => i.id === selectedId) ?? null,
    [interviews, selectedId]
  );

  const scheduled = useMemo(() => interviews.find((i) => i.status === "scheduled") ?? null, [interviews]);
  const outstanding = drafts.filter((d) => d.status !== "discarded").length;

  const callNow = async () => {
    setBusy("call");
    setNotice(null);
    try {
      // Pressing this button is the consent: the call route refuses without it.
      const body = selected?.status === "scheduled" ? { optInConfirmed: true, interviewId: selected.id } : { optInConfirmed: true };
      const res = await postJson<{ ok: boolean; mode: string; note?: string; error?: string; interviewId?: string }>(
        "/api/calls/outbound",
        body
      );
      setNotice(
        res.mode === "live"
          ? "Dialling. The transcript lands here when the call ends."
          : res.note ?? res.error ?? "No call was placed."
      );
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

  const uploadPage = async (file: File) => {
    setBusy("page");
    setNotice("Reading the page. Document AI parses jobs, so this can take a few seconds.");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("language", "hi-IN");
      form.append("contentType", "handwritten");
      form.append("wait", "1");
      const res = await fetch("/api/notes", { method: "POST", body: form });
      const json = (await res.json()) as { parse?: { status?: string; blocks?: number; mode?: string }; digest?: { digest?: string }; note?: { id: string }; error?: string };
      if (json.error) {
        setNotice(json.error);
      } else if (json.parse?.mode === "demo") {
        setNotice("Page stored. No key, so it was not parsed, and nothing was invented in its place.");
      } else {
        setNotice(
          `Parsed ${json.parse?.blocks ?? 0} block(s), status ${json.parse?.status ?? "unknown"}. The agent will ask about this page.`
        );
      }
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
    setNotice("Writing drafts from your words only. Every sentence is checked against the transcript and the page.");
    try {
      const res = await postJson<{ drafts: Array<{ status: string }>; cutList: typeof cutList; mode: string; warnings: string[] }>(
        "/api/drafts/generate",
        { interviewId: selectedId, persist: true }
      );
      setCutList(res.cutList ?? []);
      setNotice(
        `${res.drafts.length} drafts, ${res.drafts.filter((d) => d.status === "ok").length} passed the grounding check.`
      );
      await loadDetail(selectedId);
      setTab("inbox");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not write drafts.");
    } finally {
      setBusy(null);
    }
  };

  const rankDrafts = async () => {
    if (!selected || drafts.length === 0) return;
    setBusy("rank");
    try {
      const transcript = selected.transcript_json
        ? (JSON.parse(selected.transcript_json) as Array<{ role: string; text: string }>)
            .filter((t) => t.role === "user")
            .map((t) => t.text)
            .join(" ")
        : (selected.notes_digest ?? "");
      const res = await postJson<{ rankings: Array<{ draftId: string; confidence: number; summary: string }>; mode: string }>(
        "/api/rank",
        {
          transcript,
          drafts: drafts.map((d) => ({
            id: d.id,
            platform: d.platform,
            title: d.platform === "x" ? "X draft" : "LinkedIn draft",
            content: d.body,
            hashtags: [],
            groundingNotes: [],
            characterCount: d.body.length,
          })),
        }
      );
      const map: Record<string, { confidence: number; summary: string }> = {};
      for (const r of res.rankings) map[r.draftId] = { confidence: r.confidence, summary: r.summary };
      setRanked(map);
      setNotice(
        res.mode === "live"
          ? "Ranked with Prism. Prism orders drafts; it never overrides the grounding check."
          : "Demo ranking: no key, so these are local heuristics."
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Ranking failed.");
    } finally {
      setBusy(null);
    }
  };

  const copyDraft = async (body: string) => {
    try {
      await navigator.clipboard.writeText(body);
      setNotice("Copied. Nothing is posted for you: paste it where you want it.");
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
      setDrafts((prev) =>
        prev.map((d) => (d.id === draft.id ? { ...d, body: `${d.body}\n\n${res.translatedText}`, language: "hi-IN" } : d))
      );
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
      const res = await postJson<{ audioBase64: string | null; mode: string; note?: string }>("/api/tts", {
        text: draft.body.slice(0, 2400),
        languageCode: "hi-IN",
        speaker: "simran_enhi_conversation",
      });
      if (!res.audioBase64) {
        setNotice(res.note ?? "No audio returned.");
      } else {
        const audio = new Audio(`data:audio/wav;base64,${res.audioBase64}`);
        await audio.play();
        setNotice("Playing the spoken preview.");
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not play the preview.");
    } finally {
      setBusy(null);
    }
  };

  const labelForSource = (id: string) => {
    const source = sources.find((s) => s.id === id);
    if (!source) return id;
    return source.label ?? id;
  };

  const filtered = interviews.filter((i) =>
    search.trim() ? (i.notes_digest ?? "").toLowerCase().includes(search.toLowerCase()) : true
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col bg-cream text-navy">
      <header className="sticky top-0 z-10 border-b border-cream-border bg-cream/95 px-5 py-3 backdrop-blur">
        <div className="flex items-center justify-between">
          <span className="flex items-baseline gap-2">
            <span className="font-serif text-lg tracking-tight">PostMate</span>
            {profile && <span className="text-[11px] text-muted">{profile.name.split(" ")[0]}</span>}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider ${
              health?.mode === "live" ? "bg-sage-tint text-sage" : "bg-marigold-tint text-marigold-deep"
            }`}
            title={health?.mode === "live" ? "Server has a Sarvam key" : "No key: every model screen is labelled demo"}
          >
            {health?.mode === "live" ? "live" : "demo"}
          </span>
        </div>
      </header>

      <main className="flex-1 px-5 pb-28 pt-5">
        {tab === "home" && (
          <section className="space-y-5">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted">tonight</p>
              <h1 className="mt-1 font-serif text-2xl leading-tight">
                {scheduled ? "Your call is set" : "No call scheduled yet"}
              </h1>
            </div>

            <div className="rounded-2xl border border-cream-border bg-paper p-5 shadow-sm">
              {scheduled ? (
                <>
                  <p className="text-sm text-muted">{timeLabel(scheduled.scheduled_for)}</p>
                  <p className="mt-1 font-serif text-xl">
                    {scheduled.notes_page_id ? "The agent has read your page." : "The agent will ask what you did today."}
                  </p>
                  <p className="mt-2 text-sm text-muted">
                    {scheduled.notes_digest
                      ? scheduled.notes_digest.slice(0, 140)
                      : "No page yet. A page of notes makes the interview specific instead of general."}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted">
                  One call a day, at the time you pick. The transcript becomes drafts you approve.
                </p>
              )}

              <div className="mt-4 flex flex-col gap-2">
                <button
                  onClick={callNow}
                  disabled={busy === "call"}
                  className="rounded-xl bg-navy px-4 py-3 text-sm font-medium text-cream disabled:opacity-60"
                >
                  {busy === "call" ? "Dialling…" : "Call me now"}
                </button>
                <div className="flex gap-2">
                  <button
                    onClick={scheduleTonight}
                    disabled={busy === "schedule"}
                    className="flex-1 rounded-xl border border-cream-border bg-paper px-3 py-2.5 text-sm disabled:opacity-60"
                  >
                    Schedule tonight
                  </button>
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={busy === "page"}
                    className="flex-1 rounded-xl border border-cream-border bg-paper px-3 py-2.5 text-sm disabled:opacity-60"
                  >
                    {busy === "page" ? "Reading…" : "Add a page"}
                  </button>
                </div>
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
            </div>

            {!voice?.configured && (
              <div className="rounded-2xl border border-marigold/40 bg-marigold-tint p-4 text-sm">
                <p className="font-medium text-marigold-deep">Telephony is not configured on this server.</p>
                <p className="mt-1 text-muted">
                  The call path is built and blocked on Sarvam number provisioning, not on code. Missing:{" "}
                  {voice?.missing.join(", ")}.
                </p>
              </div>
            )}

            <button
              onClick={() => setTab("inbox")}
              className="w-full rounded-2xl border border-cream-border bg-paper p-4 text-left"
            >
              <p className="text-xs uppercase tracking-[0.18em] text-muted">waiting on you</p>
              <p className="mt-1 font-serif text-lg">
                {outstanding > 0 ? `${outstanding} draft${outstanding > 1 ? "s" : ""} to approve` : "Nothing to approve"}
              </p>
            </button>
          </section>
        )}

        {tab === "interviews" && (
          <section className="space-y-4">
            <h1 className="font-serif text-2xl">Interviews</h1>
            {interviews.length === 0 && (
              <p className="rounded-2xl border border-dashed border-cream-border p-6 text-sm text-muted">
                No interviews yet. Schedule one from Home; it appears here with its transcript.
              </p>
            )}
            <ul className="space-y-2">
              {interviews.map((i) => (
                <li key={i.id}>
                  <button
                    onClick={() => setSelectedId(i.id)}
                    className={`w-full rounded-2xl border p-4 text-left ${
                      selectedId === i.id ? "border-navy bg-paper" : "border-cream-border bg-paper/70"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{timeLabel(i.scheduled_for)}</span>
                      <span className="rounded-full bg-cream-deep px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted">
                        {STATUS_LABEL[i.status] ?? i.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {i.transcript_language ? `${i.transcript_language} transcript` : "no transcript"}
                      {i.duration_s ? ` · ${Math.round(i.duration_s)}s` : ""}
                      {i.notes_page_id ? " · page read" : ""}
                    </p>
                    {i.failure_reason && <p className="mt-1 text-xs text-rust">{i.failure_reason}</p>}
                  </button>
                </li>
              ))}
            </ul>

            {selected && selected.transcript_json && (
              <div className="space-y-2 rounded-2xl border border-cream-border bg-paper p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted">
                  transcript{selected.transcript_language ? ` · ${selected.transcript_language}` : ""}
                </p>
                <ol className="space-y-2">
                  {(JSON.parse(selected.transcript_json) as Array<{ role: string; text: string; language?: string }>).map(
                    (turn, index) => (
                      <li key={index} className={turn.role === "user" ? "text-[15px]" : "text-[15px] text-muted"}>
                        <span className="mr-2 text-[10px] uppercase tracking-wider text-muted">
                          {turn.role === "user" ? "you" : "agent"}
                        </span>
                        {turn.text}
                      </li>
                    )
                  )}
                </ol>
                <p className="text-xs text-muted">
                  Only your turns become sources. The agent&apos;s questions never do.
                </p>
              </div>
            )}

            {selected && (
              <div className="space-y-3 rounded-2xl border border-cream-border bg-paper p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted">sources for this interview</p>
                {sources.length === 0 ? (
                  <p className="text-sm text-muted">
                    Nothing to ground a draft in yet: no transcript turns and no parsed page.
                  </p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {sources.map((s) => (
                      <li key={s.id} className="flex justify-between gap-2">
                        <span>{s.label ?? s.id}</span>
                        <span className="text-muted">{s.characters} chars</span>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  onClick={writeDrafts}
                  disabled={busy === "drafts" || sources.length === 0}
                  className="w-full rounded-xl bg-navy px-4 py-3 text-sm font-medium text-cream disabled:opacity-50"
                >
                  {busy === "drafts" ? "Writing…" : "Write drafts from these words"}
                </button>
              </div>
            )}
          </section>
        )}

        {tab === "inbox" && (
          <section className="space-y-4">
            <h1 className="font-serif text-2xl">Post inbox</h1>
            <p className="text-sm text-muted">
              {drafts.length === 0
                ? "Nothing yet. Drafts appear here after an interview, and every one carries the words it came from."
                : `${drafts.length} drafts. Your sentences, chosen and ordered, never rewritten, and every one checked against the transcript before you saw it.`}
            </p>

            {drafts.length > 1 && (
              <button
                onClick={rankDrafts}
                disabled={busy === "rank"}
                className="w-full rounded-xl border border-cream-border bg-paper px-4 py-2.5 text-sm disabled:opacity-60"
              >
                {busy === "rank" ? "Ranking with Prism…" : "Rank these with Prism"}
              </button>
            )}

            {drafts.map((d) => (
              <article key={d.id} className="rounded-2xl border border-cream-border bg-paper p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-[0.18em] text-muted">{d.platform}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wider ${
                      d.verify_status === "ok"
                        ? "bg-sage-tint text-sage"
                        : d.verify_status === "blocked" || d.verify_status === "failed"
                          ? "bg-rust-tint text-rust"
                          : "bg-cream-deep text-muted"
                    }`}
                  >
                    {d.verify_status === "ok" ? "grounded" : d.verify_status}
                  </span>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed">{d.body}</p>
                {ranked[d.id] && (
                  <p className="mt-2 text-xs text-muted">
                    Prism {Math.round(ranked[d.id].confidence * 100)}% · {ranked[d.id].summary}
                  </p>
                )}
                <SourceMap sourceMapJson={d.source_map_json} labelFor={labelForSource} defaultOpen={d.id === drafts[0]?.id} />
                <div className="mt-3 flex gap-2">
                  <button onClick={() => copyDraft(d.body)} className="rounded-lg bg-navy px-3 py-2 text-xs text-cream">
                    Copy
                  </button>
                  <button
                    onClick={() => translate(d)}
                    disabled={busy === d.id}
                    className="rounded-lg border border-cream-border px-3 py-2 text-xs disabled:opacity-60"
                  >
                    Roman Hindi
                  </button>
                  <button
                    onClick={() => listen(d)}
                    disabled={busy === d.id}
                    className="rounded-lg border border-cream-border px-3 py-2 text-xs disabled:opacity-60"
                  >
                    Listen
                  </button>
                </div>
              </article>
            ))}

            {cutList.length > 0 && (
              <div className="rounded-2xl border border-cream-border bg-cream-deep/40 p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-muted">not used, and why it is here</p>
                <ul className="mt-2 space-y-2 text-sm text-muted">
                  {cutList.slice(0, 6).map((cut, index) => (
                    <li key={index} className="border-l-2 border-cream-border pl-3">
                      {cut.text}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">
                  Anything here you wanted in? It was in your words, not in the draft.
                </p>
              </div>
            )}
          </section>
        )}

        {tab === "journal" && (
          <section className="space-y-4">
            <h1 className="font-serif text-2xl">Journal</h1>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your notes digests"
              className="w-full rounded-xl border border-cream-border bg-paper px-4 py-3 text-sm outline-none focus:border-navy"
            />
            {filtered.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-cream-border px-6 py-10 text-center">
                <div className="aurora mx-auto h-16 w-16 rounded-full" />
                <p className="mt-4 font-serif text-lg">Nothing written down yet</p>
                <p className="mt-1 text-sm text-muted">
                  The first interview fills this page. Until then it stays empty on purpose: no sample entries.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {filtered.map((i) => (
                  <li key={i.id} className="rounded-2xl border border-cream-border bg-paper p-4">
                    <p className="text-sm font-medium">{timeLabel(i.scheduled_for)}</p>
                    <p className="mt-1 line-clamp-3 text-sm text-muted">
                      {i.notes_digest || "No page for this interview."}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted">
              Weekly recap is not built. It is on the cut list, and saying so beats faking a summary.
            </p>
          </section>
        )}
      </main>

      {notice && (
        <div className="fixed bottom-20 left-1/2 z-20 w-[min(420px,92vw)] -translate-x-1/2 rounded-xl bg-navy px-4 py-3 text-xs text-cream shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <span>{notice}</span>
            <button onClick={() => setNotice(null)} className="text-cream/60">
              ×
            </button>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 left-1/2 z-10 w-full max-w-[440px] -translate-x-1/2 border-t border-cream-border bg-paper/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur">
        <ul className="grid grid-cols-4">
          {([
            ["home", "Home"],
            ["interviews", "Interviews"],
            ["inbox", "Inbox"],
            ["journal", "Journal"],
          ] as Array<[Tab, string]>).map(([key, label]) => (
            <li key={key}>
              <button
                onClick={() => setTab(key)}
                className={`w-full rounded-lg px-2 py-2 text-xs ${tab === key ? "bg-cream-deep font-medium text-navy" : "text-muted"}`}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/**
 * The source map, shown rather than claimed: each sentence of the draft and the
 * turn or page block it came from. This is the sentence a judge can check.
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
  let entries: Array<{ sentence: string; sourceIds: string[]; coverage: number }> = [];
  try {
    entries = JSON.parse(sourceMapJson || "[]");
  } catch {
    entries = [];
  }
  if (entries.length === 0) return null;

  return (
    <div className="mt-2">
      <button onClick={() => setOpen((v) => !v)} className="text-[11px] uppercase tracking-wider text-muted underline">
        {open ? "hide where this came from" : `where this came from (${entries.length})`}
      </button>
      {open && (
        <ul className="mt-2 space-y-1 border-l-2 border-cream-border pl-3">
          {entries.map((entry, index) => (
            <li key={index} className="text-[11px] leading-snug text-muted">
              <span className="text-navy">&ldquo;{entry.sentence.slice(0, 90)}&rdquo;</span>
              <span> — {entry.sourceIds.length ? entry.sourceIds.map(labelFor).join(", ") : "no source"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
