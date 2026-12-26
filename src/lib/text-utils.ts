/**
 * Pure utility functions for PostMate: chunking for Mayura (≤1000 char limit),
 * SRT subtitle generation for local caption export, and grounded draft helpers.
 */

export function chunkTextForTranslation(text: string, maxChars = 900): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  const paragraphs = normalized.split(/\n{2,}/);
  let current = "";

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if ((current ? current.length + 2 : 0) + trimmed.length <= maxChars) {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    if (trimmed.length <= maxChars) {
      current = trimmed;
      continue;
    }

    // Split overly long paragraph by sentences
    const sentences = trimmed.match(/[^.!?\n]+[.!?]?\s*/g) ?? [trimmed];
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;

      if ((current ? current.length + 1 : 0) + s.length <= maxChars) {
        current = current ? `${current} ${s}` : s;
      } else {
        if (current) chunks.push(current);
        if (s.length <= maxChars) {
          current = s;
        } else {
          // Hard split long token runs
          for (let i = 0; i < s.length; i += maxChars) {
            chunks.push(s.slice(i, i + maxChars));
          }
          current = "";
        }
      }
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

function formatSrtTime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const ms = Math.round((totalSeconds - Math.floor(totalSeconds)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

/**
 * Generates a clean local .srt caption file from a draft post.
 * Clearly labeled as local client-side export (not Sarvam Content Studio API).
 */
export function generateSrtFromText(text: string, wordsPerCue = 9, wordsPerSecond = 2.6): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length === 0) return "";

  const cues: string[] = [];
  let cursor = 0;
  let index = 1;

  for (let i = 0; i < words.length; i += wordsPerCue) {
    const slice = words.slice(i, i + wordsPerCue);
    const duration = Math.max(1.8, slice.length / wordsPerSecond);
    const start = formatSrtTime(cursor);
    const end = formatSrtTime(cursor + duration);
    cues.push(`${index}\n${start} --> ${end}\n${slice.join(" ")}`);
    cursor += duration;
    index += 1;
  }

  return cues.join("\n\n") + "\n";
}

export function extractGroundingTerms(text: string, maxTerms = 6): string[] {
  const stop = new Set([
    "this", "that", "with", "from", "have", "been", "just", "mein", "mera", "meri",
    "aaj", "kya", "tha", "thi", "aur", "par", "nahi", "kiya", "karna", "wala", "bhi",
    "into", "about", "after", "before", "when", "then", "they", "them", "your", "more",
    "very", "really", "actually", "using", "kept", "made", "make", "like", "some",
  ]);
  const tokens = text
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !stop.has(t.toLowerCase()));

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    const key = t.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
    if (unique.length >= maxTerms) break;
  }
  return unique;
}
