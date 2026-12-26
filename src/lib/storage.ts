import { DEFAULT_CALL_SCHEDULE, type CallRecord, type CallSchedule, type JournalEntry } from "./types";

const JOURNAL_KEY = "postmate_journal_v1";
const SCHEDULE_KEY = "postmate_call_schedule_v1";
const CALLS_KEY = "postmate_call_history_v1";

export function loadJournalEntries(): JournalEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(JOURNAL_KEY);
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
    window.localStorage.setItem(JOURNAL_KEY, JSON.stringify(entries.slice(0, 100)));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertJournalEntry(entries: JournalEntry[], next: JournalEntry): JournalEntry[] {
  const idx = entries.findIndex((e) => e.id === next.id);
  const updated =
    idx >= 0 ? entries.map((e, i) => (i === idx ? next : e)) : [next, ...entries];
  saveJournalEntries(updated);
  return updated;
}

export function deleteJournalEntry(entries: JournalEntry[], id: string): JournalEntry[] {
  const updated = entries.filter((e) => e.id !== id);
  saveJournalEntries(updated);
  return updated;
}

export function loadCallSchedule(): CallSchedule {
  if (typeof window === "undefined") return DEFAULT_CALL_SCHEDULE;
  try {
    const raw = window.localStorage.getItem(SCHEDULE_KEY);
    if (!raw) return DEFAULT_CALL_SCHEDULE;
    return { ...DEFAULT_CALL_SCHEDULE, ...(JSON.parse(raw) as Partial<CallSchedule>) };
  } catch {
    return DEFAULT_CALL_SCHEDULE;
  }
}

export function saveCallSchedule(schedule: CallSchedule): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCallHistory(): CallRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CALLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CallRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveCallHistory(calls: CallRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CALLS_KEY, JSON.stringify(calls.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}
