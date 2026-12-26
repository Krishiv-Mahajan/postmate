/**
 * Turns a parsed handwritten page into what the voice agent may know before it
 * dials: a short digest plus three questions. The full page text never leaves
 * the server; only this digest rides along in `agent_variables`, because the
 * documented API gives that map no stated size limit.
 */

const STOPWORDS = new Set([
  "this","that","with","from","have","been","just","mein","mera","meri","aaj","kya","tha","thi","aur","par",
  "nahi","kiya","karna","wala","bhi","into","about","after","before","when","then","they","them","your",
  "more","very","really","actually","using","kept","made","make","like","some","today","kal","bahut","sab",
  "the","and","for","was","were","are","its","it's","you","his","her","their","there","here","what","which",
]);

export interface NotesDigest {
  digest: string;
  askAbout: string[];
  characters: number;
}

const GENERIC_QUESTIONS = [
  "What did you actually work on today?",
  "What was the hard part?",
  "What did you learn?",
];

export function buildNotesDigest(text: string, maxChars = 800): NotesDigest {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return { digest: "", askAbout: [...GENERIC_QUESTIONS], characters: 0 };

  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  const kept: string[] = [];
  let length = 0;
  for (const sentence of sentences) {
    if (length + sentence.length + 1 > maxChars) break;
    kept.push(sentence);
    length += sentence.length + 1;
  }
  const digest = (kept.join(" ") || cleaned.slice(0, maxChars)).trim();

  const counts = new Map<string, number>();
  for (const token of cleaned.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? []) {
    if (token.length < 4 || STOPWORDS.has(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  const topics = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([token]) => token);

  const askAbout = topics.length
    ? [
        `You wrote about ${topics[0]} - what actually happened there?`,
        topics[1] ? `What did ${topics[1]} cost you, and what did you learn?` : "What did that cost you, and what did you learn?",
        topics[2] ? `What would you tell someone stuck on ${topics[2]}?` : "What would you tell someone stuck on the same thing?",
      ]
    : [...GENERIC_QUESTIONS];

  return { digest, askAbout, characters: digest.length };
}
