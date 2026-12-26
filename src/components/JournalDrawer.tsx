"use client";

import React, { useEffect, useState } from "react";
import { BookOpen, Download, Search, Trash2, X } from "lucide-react";
import type { JournalEntry } from "@/lib/types";

interface JournalDrawerProps {
  open: boolean;
  entries: JournalEntry[];
  onClose: () => void;
  onSelect: (entry: JournalEntry) => void;
  onDelete: (id: string) => void;
}

export function JournalDrawer({ open, entries, onClose, onSelect, onDelete }: JournalDrawerProps) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "ready" | "copied">("all");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const filtered = entries.filter((entry) => {
    if (statusFilter !== "all" && entry.status !== statusFilter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      entry.title.toLowerCase().includes(q) ||
      entry.transcript.toLowerCase().includes(q) ||
      entry.drafts.some((d) => d.content.toLowerCase().includes(q))
    );
  });

  function exportAllJson() {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `postmate-journal-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-navy/35 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Local Draft Journal"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-cream-border bg-cream shadow-2xl">
        <div className="flex items-center justify-between border-b border-cream-border px-5 py-4">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-marigold-deep" />
            <h2 className="font-serif text-xl font-semibold text-navy">Draft Journal</h2>
            <span className="rounded-full bg-cream-deep px-2 py-0.5 font-mono text-xs text-navy-soft">
              {entries.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {entries.length > 0 && (
              <button
                type="button"
                onClick={exportAllJson}
                className="inline-flex items-center gap-1 rounded-full border border-cream-border bg-paper px-3 py-1 text-xs font-medium text-navy hover:border-navy"
              >
                <Download className="h-3.5 w-3.5" />
                Export
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close journal"
              className="rounded-full p-1.5 text-navy-soft hover:bg-cream-deep"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-3 border-b border-cream-border px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search transcripts or drafts…"
              className="w-full rounded-xl border border-cream-border bg-paper py-2 pl-9 pr-3 text-sm text-navy placeholder:text-muted/70"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["all", "draft", "ready", "copied"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition ${
                  statusFilter === status
                    ? "bg-navy text-cream"
                    : "bg-cream-deep text-navy-soft hover:bg-cream-border"
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-cream-border p-6 text-center text-sm text-muted">
              No saved entries match yet. Generate drafts in the studio and click &ldquo;Save to Journal&rdquo;.
            </div>
          ) : (
            filtered.map((entry) => (
              <article
                key={entry.id}
                className="studio-card rounded-2xl p-4 transition hover:border-marigold/70"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(entry);
                      onClose();
                    }}
                    className="flex-1 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium uppercase ${
                          entry.mode === "live"
                            ? "bg-sage-tint text-sage"
                            : "bg-marigold-tint text-marigold-deep"
                        }`}
                      >
                        {entry.mode}
                      </span>
                      <span className="font-mono text-[10px] uppercase text-muted">
                        {entry.status}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-semibold text-navy line-clamp-1">
                      {entry.title}
                    </h3>
                    <p className="mt-1 text-xs text-muted line-clamp-2">{entry.transcript}</p>
                    <p className="mt-2 font-mono text-[10px] text-muted">
                      {new Date(entry.updatedAt).toLocaleString()} · {entry.drafts.length} drafts
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(entry.id)}
                    aria-label={`Delete journal entry ${entry.title}`}
                    className="rounded-lg p-1.5 text-muted hover:bg-rust-tint hover:text-rust"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
        <div className="border-t border-cream-border px-5 py-3 text-xs text-muted">
          Stored privately in your browser&apos;s <code className="font-mono">localStorage</code>. Nothing is posted or synced to any cloud.
        </div>
      </div>
    </div>
  );
}
