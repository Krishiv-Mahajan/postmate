# The 90 second demo — shot list and narration

Record at 1080p. No music under the call audio. One on-screen caption strip for the whole video stating whether the call is live, a rehearsal, or a browser session, with the date and the attempt id. If the call is a rehearsal, the strip says rehearsal and the narration says it out loud.

| # | Time | Shot | Narration |
|---|---|---|---|
| 1 | 0:00–0:08 | Title card over the Home screen. | "PostMate phones you at nine, asks what you actually did, and writes the post from your own words." |
| 2 | 0:08–0:22 | Photograph a handwritten page in the app. Blocks appear beside the page with layout tags visible. | "Before the call, a photo of my notes. Sarvam's Document AI reads the handwriting and gives the agent a digest and three questions." |
| 3 | 0:22–0:42 | Cut to the phone, audio up. The agent asks about the thing on the page. You answer. | "It calls me. And it opens with the thing I actually wrote down, not 'how was your day'." |
| 4 | 0:42–0:55 | The interview row flips to connected: duration, transcript turns, language tag. | "Two minutes later the interview is in the app, with the transcript in the language I actually spoke." |
| 5 | 0:55–1:15 | Post inbox. Drafts with the grounded badge. Open "where this came from" on the first draft, then scroll to the cut list. | "Every draft is built only from my words. This sentence came from turn two. And this is what it left out, so nothing disappears quietly." |
| 6 | 1:15–1:30 | Spoken preview plays, Roman Hindi appears beside it, then Copy with the line that nothing posts itself. | "Listen to it, get it in Roman Hindi, copy it. PostMate never posts for you." |

## What to say if a judge asks the hard question

- **"Is that a real call?"** Yes, or the caption says otherwise. The attempt id is on screen and the interview row came from a webhook, not from a form.
- **"What stops it making things up?"** Code, not a prompt. Every token in a draft must exist in the transcript or the page; numbers are checked separately; a failure is retried once then shown as blocked. The cut list comes from the same diff.
- **"Why do the drafts read like my sentences?"** Because they are. Zero insertions means the model may select, order and trim, never rewrite. That is the promise, and the README says so in those words.
- **"What is not built?"** Auto-posting, dubbing, captioned clips, the weekly recap, and a voice-note editor in the new UI. Each one is named in the README.

## Recording checklist

1. `npm run build && PORT=3100 npm start` — the app, live mode, key in `.env.local` only.
2. Phone on speaker, screen recorder capturing both the call audio and the desktop.
3. Capture the attempt id from the interview row for the caption strip.
4. Rehearse the cut list moment: the judge should see one draft sentence and its source line at the same time.
5. Do not speed up the call audio. The pauses are the proof it is a conversation.
