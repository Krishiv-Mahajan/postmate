import type { JournalEntry } from "./types";

const STORAGE_KEY = "postmate_journal_v1";

export function loadJournalEntries(): JournalEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveJournalEntries(entries: JournalEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, 100)));
  } catch {
    // Ignore quota errors gracefully; caller can export JSON.
  }
}

export function upsertJournalEntry(entries: JournalEntry[], next: JournalEntry): JournalEntry[] {
  const idx = entries.findIndex((e) => e.id === next.id);
  const updated =
    idx >= 0
      ? entries.map((e, i) => (i === idx ? next : e))
      : [next, ...entries];
  saveJournalEntries(updated);
  return updated;
}

export function deleteJournalEntry(entries: JournalEntry[], id: string): JournalEntry[] {
  const updated = entries.filter((e) => e.id !== id);
  saveJournalEntries(updated);
  return updated;
}
