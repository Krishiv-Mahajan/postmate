/**
 * The interviewer, in the browser.
 *
 * Same job as the phone agent: ask about the thing on the page, one question at
 * a time, never suggest words the person could later mistake for their own.
 * The difference is transport, not behaviour: the microphone replaces the phone
 * line, and the turns land in the same transcript table the source builder reads.
 */
export interface VoiceTurn {
  role: "agent" | "user";
  text: string;
  at?: string;
}

export const INTERVIEWER_SYSTEM = [
  "You are PostMate, a warm interviewer on a short evening call.",
  "You ask one question at a time about what the person actually did today.",
  "Rules:",
  "1. Never suggest wording they could copy into a post. You collect facts, you do not compose.",
  "2. Ask about specifics: what they built, what broke, what they decided, what it cost them.",
  "3. Keep every turn under 30 words. Speak like a person, not a form.",
  "4. Match their language: if they speak Hinglish, answer in Hinglish.",
  "5. Never invent details they did not say, and never praise them.",
  "6. If they mention something from their written page, follow it up before moving on.",
].join("\n");

export function openingQuestion(notesDigest?: string | null): string {
  const digest = (notesDigest ?? "").trim();
  if (digest) {
    const firstClause = digest.split(/[.\n]/)[0]?.trim().slice(0, 80);
    if (firstClause) {
      return `Namaste. Aapne likha tha "${firstClause}". Us par kya hua tha?`;
    }
  }
  return "Namaste. Aaj ka din kaisa raha, aur sabse zyada time kis cheez mein gaya?";
}

export function demoReply(turns: VoiceTurn[]): string {
  const asked = turns.filter((turn) => turn.role === "agent").length;
  const questions = [
    "Achha. Aur usme sabse mushkil kya tha?",
    "Koi bug ya decision jo yaad rahe?",
    "Uske baare mein kya seekha?",
    "Aur kuch jo main poochhna bhool gaya?",
  ];
  return questions[Math.min(asked, questions.length - 1)];
}

export function toMessages(turns: VoiceTurn[]): Array<{ role: "user" | "assistant"; content: string }> {
  return turns.map((turn) => ({
    role: turn.role === "agent" ? ("assistant" as const) : ("user" as const),
    content: turn.text,
  }));
}

export function transcriptJson(turns: VoiceTurn[]): string {
  return JSON.stringify(
    turns.map((turn, index) => ({
      turnId: String(index + 1),
      role: turn.role,
      text: turn.text,
      language: null,
    }))
  );
}

export function durationSeconds(turns: VoiceTurn[]): number {
  const words = turns.filter((t) => t.role === "user").reduce((sum, t) => sum + t.text.split(/\s+/).length, 0);
  return Math.max(30, Math.round(words * 0.45));
}
