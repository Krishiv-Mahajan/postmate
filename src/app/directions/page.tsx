"use client";

/**
 * Three directions for the PostMate home screen, on one route, side by side in
 * time rather than in taste. Each is grounded in two shipped products that do
 * this job well, and the numbers behind each are taken from their live CSS:
 *
 * A. Dense ledger      — Linear (13px UI, 8% white/black hairlines, 6-8px radii,
 *                        4-6px gaps, mono for numbers) + Arc (13/16 dense rows).
 * B. Calm surface      — Cal.com's public booking page (14px Inter, 8-10px
 *                        radii, #e5e7eb rules, 8-12px gaps, airy padding) +
 *                        Superhuman (warm off-white #f2f0eb, near-black ink).
 * C. Stark editorial   — Vercel (Geist + Geist Mono, 14px, rgba(0,0,0,0.08)
 *                        rules, 6px radii, huge headline contrast) + Resend
 *                        (white, thin rules, mono metadata).
 *
 * The palette is the same in all three, as agreed: paper, ink, a grey ramp, and
 * one blue that appears only on the live state.
 */

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

const BLUE = "#2563eb";

const sample = {
  name: "Krishiv",
  time: "19:00",
  when: "Tue 29 Dec · scheduled",
  drafts: 4,
  grounded: 4,
  sources: 9,
  turns: 10,
};

export default function Directions() {
  return (
    <Suspense fallback={null}>
      <Pick />
    </Suspense>
  );
}

function Pick() {
  const params = useSearchParams();
  const dir = (params.get("d") ?? "a").toLowerCase();
  if (dir === "b") return <DirectionB />;
  if (dir === "c") return <DirectionC />;
  return <DirectionA />;
}

/* -------------------------------------------------------------------------
 * A. Dense ledger — Linear + Arc
 * ---------------------------------------------------------------------- */

function DirectionA() {
  const nav = [
    ["Home", true],
    ["Interviews", false],
    ["Inbox", false],
    ["Journal", false],
  ] as const;

  return (
    <div className="flex min-h-dvh bg-white text-[#0b0b0c]" style={{ fontFamily: "var(--font-jakarta)" }}>
      <aside className="hidden w-[208px] shrink-0 border-r border-black/[0.07] px-2 py-3 lg:block">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <span className="grid h-5 w-5 place-items-center rounded-[4px] bg-[#0b0b0c] text-[10px] font-semibold text-white">
            P
          </span>
          <span className="text-[12.5px] font-semibold tracking-[-0.01em]">PostMate</span>
        </div>
        <nav className="mt-4 space-y-px">
          {nav.map(([label, active]) => (
            <a
              key={label}
              className={`flex items-center justify-between rounded-[5px] px-2 py-[5px] text-[12.5px] ${
                active ? "bg-black/[0.05] font-medium text-[#0b0b0c]" : "text-[#6b6b6b] hover:bg-black/[0.03]"
              }`}
            >
              {label}
              {label === "Inbox" && <span className="font-mono text-[10.5px] text-[#9a9a9a]">4</span>}
            </a>
          ))}
        </nav>
        <div className="mt-6 border-t border-black/[0.07] px-2 pt-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#9a9a9a]">Status</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[#6b6b6b]">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: BLUE }} />
            live · demo mode
          </p>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-black/[0.07] px-5 py-2.5">
          <span className="text-[12.5px] font-medium">Today</span>
          <span className="font-mono text-[11px] text-[#9a9a9a]">Tue 29 Dec 2026</span>
        </header>

        <div className="mx-auto max-w-[820px] px-5 py-6">
          <div className="flex items-end justify-between gap-6">
            <div>
              <h1 className="text-[22px] font-semibold leading-[1.2] tracking-[-0.02em]">
                Next call at 19:00
              </h1>
              <p className="mt-1 text-[12.5px] text-[#6b6b6b]">
                One call a day. A page of notes makes it specific instead of general.
              </p>
            </div>
            <button className="h-8 shrink-0 rounded-[6px] bg-[#0b0b0c] px-3 text-[12.5px] font-medium text-white">
              Start a call
            </button>
          </div>

          <dl className="mt-6 grid grid-cols-3 divide-x divide-black/[0.07] border-y border-black/[0.07]">
            {[
              ["Drafts waiting", "4", "in the inbox"],
              ["Grounded", "4 / 4", "passed the check"],
              ["Sources", "9", "for this interview"],
            ].map(([label, value, hint]) => (
              <div key={label} className="px-3 py-3 first:pl-0">
                <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#9a9a9a]">{label}</dt>
                <dd className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-[18px] leading-none tracking-[-0.01em]">{value}</span>
                  <span className="text-[11px] text-[#9a9a9a]">{hint}</span>
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-6">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#9a9a9a]">No call needed</p>
            <ul className="mt-2 divide-y divide-black/[0.07] border-y border-black/[0.07]">
              {[
                ["Worked example", "A real transcript, a real page, four drafts the pipeline wrote."],
                ["Add a page of notes", "Document AI parses handwriting; the agent asks about what you wrote."],
                ["Open the studio", "Recorder, translate, dictate, rank. Every control labelled."],
              ].map(([title, hint]) => (
                <li key={title} className="flex items-center justify-between gap-4 py-2.5">
                  <span>
                    <span className="block text-[12.5px] font-medium">{title}</span>
                    <span className="block text-[11.5px] text-[#6b6b6b]">{hint}</span>
                  </span>
                  <span className="text-[#c4c4c4]">›</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="mt-5 flex items-start gap-2 text-[11.5px] leading-relaxed text-[#6b6b6b]">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#c4c4c4]" />
            Telephony is not configured on this server, so no call is placed. Missing VOICE_AGENT_NUMBER,
            VOICE_APP_ID.
          </p>
        </div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 flex border-t border-black/[0.07] bg-white lg:hidden">
        {nav.map(([label, active]) => (
          <a
            key={label}
            className={`flex-1 py-2.5 text-center text-[11px] ${
              active ? "font-medium text-[#0b0b0c]" : "text-[#9a9a9a]"
            }`}
          >
            {label}
          </a>
        ))}
      </nav>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * B. Calm surface — Cal.com booking page + Superhuman
 * ---------------------------------------------------------------------- */

function DirectionB() {
  return (
    <div className="min-h-dvh bg-[#f7f5f2] text-[#16171a]" style={{ fontFamily: "var(--font-jakarta)" }}>
      <header className="border-b border-black/[0.08] bg-[#f7f5f2]/90">
        <div className="mx-auto flex max-w-[1000px] items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid h-6 w-6 place-items-center rounded-[7px] bg-[#16171a] text-[11px] font-semibold text-white">
              P
            </span>
            <span className="text-[14px] font-semibold tracking-[-0.01em]">PostMate</span>
          </div>
          <nav className="hidden items-center gap-1 md:flex">
            {["Home", "Interviews", "Inbox", "Journal"].map((l, i) => (
              <a
                key={l}
                className={`rounded-[8px] px-3 py-1.5 text-[13px] ${
                  i === 0 ? "bg-white font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)]" : "text-[#6a6e78]"
                }`}
              >
                {l}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2 rounded-full border border-black/[0.08] bg-white px-2.5 py-1">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: BLUE }} />
            <span className="text-[11.5px] text-[#6a6e78]">Live</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1000px] px-6 py-10">
        <p className="text-[12.5px] font-medium uppercase tracking-[0.08em] text-[#8a8e98]">Today · Krishiv</p>
        <h1 className="mt-3 text-[32px] font-semibold leading-[1.15] tracking-[-0.02em]">
          Your next call is at 19:00
        </h1>
        <p className="mt-2 max-w-[54ch] text-[14.5px] leading-relaxed text-[#5f6570]">
          One call a day. A page of notes makes it specific instead of general, and every draft is built from
          what you actually said.
        </p>

        <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section className="rounded-[14px] border border-black/[0.08] bg-white p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#8a8e98]">Scheduled</p>
                <p className="mt-2 text-[40px] font-semibold leading-none tracking-[-0.03em]">19:00</p>
                <p className="mt-2 text-[13.5px] text-[#6a6e78]">Tue 29 Dec · 2–5 minutes, Hinglish</p>
              </div>
              <span className="rounded-full bg-[#f1efe9] px-3 py-1 text-[12px] text-[#5f6570]">Browser call</span>
            </div>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <button className="h-10 rounded-[10px] bg-[#16171a] px-4 text-[13.5px] font-medium text-white">
                Start a call in this browser
              </button>
              <button className="h-10 rounded-[10px] border border-black/[0.12] bg-white px-4 text-[13.5px] font-medium">
                Schedule tonight
              </button>
            </div>
            <p className="mt-4 text-[13px] leading-relaxed text-[#6a6e78]">
              Speak into your microphone. Sarvam transcribes you, the agent answers out loud, and the
              transcript becomes the source for your drafts.
            </p>
          </section>

          <section className="rounded-[14px] border border-black/[0.08] bg-white p-5">
            <p className="text-[12px] font-medium uppercase tracking-[0.08em] text-[#8a8e98]">In the inbox</p>
            <div className="mt-4 space-y-4">
              {[
                ["Drafts waiting", "4", "four written from your last call"],
                ["Grounded", "4 / 4", "every word traced to a source"],
                ["Sources", "9", "your turns and your page"],
              ].map(([label, value, hint]) => (
                <div key={label} className="flex items-baseline justify-between gap-4 border-b border-black/[0.06] pb-3 last:border-0 last:pb-0">
                  <span>
                    <span className="block text-[13px] font-medium">{label}</span>
                    <span className="block text-[12px] text-[#8a8e98]">{hint}</span>
                  </span>
                  <span className="text-[20px] font-semibold tracking-[-0.02em]">{value}</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {[
            ["Worked example", "A real transcript and four drafts. Nothing is dialled."],
            ["Add a page of notes", "Handwriting in, three sharper questions out."],
            ["Open the studio", "The first build, every control labelled."],
          ].map(([title, hint]) => (
            <button
              key={title}
              className="rounded-[12px] border border-black/[0.08] bg-white p-4 text-left transition-colors hover:border-black/[0.16]"
            >
              <span className="block text-[13.5px] font-medium">{title}</span>
              <span className="mt-1 block text-[12.5px] leading-relaxed text-[#6a6e78]">{hint}</span>
            </button>
          ))}
        </div>

        <p className="mt-6 rounded-[12px] border border-black/[0.08] bg-white px-4 py-3 text-[12.5px] leading-relaxed text-[#6a6e78]">
          Telephony is not configured on this server, so no call is placed. Everything else here is real.
        </p>
      </main>
    </div>
  );
}

/* -------------------------------------------------------------------------
 * C. Stark editorial — Vercel + Resend
 * ---------------------------------------------------------------------- */

function DirectionC() {
  return (
    <div className="min-h-dvh bg-white text-[#171717]" style={{ fontFamily: "var(--font-geist)" }}>
      <header className="border-b border-black/[0.08]">
        <div className="mx-auto flex max-w-[1080px] items-center justify-between px-6 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-5 w-5 place-items-center bg-[#171717] text-[10px] font-semibold text-white">
              P
            </span>
            <span className="text-[13px] font-medium tracking-[-0.01em]">PostMate</span>
          </div>
          <nav className="hidden items-center gap-6 sm:flex">
            {["Home", "Interviews", "Inbox", "Journal"].map((l, i) => (
              <a
                key={l}
                className={`text-[13px] ${i === 0 ? "text-[#171717]" : "text-[#8f8f8f] hover:text-[#171717]"}`}
              >
                {l}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: BLUE }} />
            <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#8f8f8f]">Live</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1080px] px-6">
        <div className="border-b border-black/[0.08] py-10">
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#8f8f8f]">Tuesday 29 December</p>
          <h1 className="mt-3 max-w-[24ch] text-[40px] font-medium leading-[1.08] tracking-[-0.03em]">
            One call a day, and every draft traceable to what you said.
          </h1>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button className="h-9 rounded-[6px] bg-[#171717] px-3.5 text-[13px] font-medium text-white">
              Start a call in this browser
            </button>
            <button className="h-9 rounded-[6px] border border-black/[0.12] px-3.5 text-[13px] font-medium">
              Schedule tonight
            </button>
            <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-[#8f8f8f]">
              next call 19:00
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-black/[0.08] border-b border-black/[0.08] md:grid-cols-3 md:divide-x md:divide-y-0">
          {[
            ["Drafts waiting", "4", "in the inbox"],
            ["Grounded", "4 / 4", "passed the check"],
            ["Sources", "9", "your turns and your page"],
          ].map(([label, value, hint]) => (
            <div key={label} className="px-0 py-6 md:px-6 md:first:pl-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#8f8f8f]">{label}</p>
              <p className="mt-2 font-mono text-[28px] leading-none tracking-[-0.02em]">{value}</p>
              <p className="mt-2 text-[12.5px] text-[#8f8f8f]">{hint}</p>
            </div>
          ))}
        </div>

        <div className="border-b border-black/[0.08] py-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#8f8f8f]">No call needed</p>
          <ul className="mt-4 grid gap-px bg-black/[0.08] md:grid-cols-3">
            {[
              ["Worked example", "A real transcript, a real page, four drafts the pipeline wrote."],
              ["Add a page of notes", "Document AI parses handwriting; the agent asks about it."],
              ["Open the studio", "Recorder, translate, dictate, rank."],
            ].map(([title, hint]) => (
              <li key={title} className="bg-white p-4">
                <p className="text-[13.5px] font-medium">{title}</p>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#6b6b6b]">{hint}</p>
                <p className="mt-3 font-mono text-[11px] text-[#8f8f8f]">Open →</p>
              </li>
            ))}
          </ul>
        </div>

        <p className="py-6 font-mono text-[11px] uppercase leading-relaxed tracking-[0.04em] text-[#8f8f8f]">
          Telephony not configured · no call is placed · everything else is real
        </p>
      </main>

      <nav className="fixed inset-x-0 bottom-0 flex border-t border-black/[0.08] bg-white sm:hidden">
        {["Home", "Interviews", "Inbox", "Journal"].map((l, i) => (
          <a
            key={l}
            className={`flex-1 py-2.5 text-center font-mono text-[10px] uppercase tracking-[0.04em] ${
              i === 0 ? "text-[#171717]" : "text-[#8f8f8f]"
            }`}
          >
            {l}
          </a>
        ))}
      </nav>
    </div>
  );
}
