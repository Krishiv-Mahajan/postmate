"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square, Upload } from "lucide-react";
import type { ApiMode, InterviewPrompt } from "@/lib/types";

interface VoicePromptRecorderProps {
  prompt: InterviewPrompt;
  value: string;
  languageCode: string;
  modeBadge?: ApiMode;
  onChangeText: (text: string) => void;
  onTranscribed: (text: string, mode: ApiMode, durationSeconds: number) => void;
  onError: (msg: string) => void;
}

export function VoicePromptRecorder({
  prompt,
  value,
  languageCode,
  modeBadge,
  onChangeText,
  onTranscribed,
  onError,
}: VoicePromptRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const elapsedRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function sendAudioForTranscription(blob: Blob, filename: string, durationSeconds: number) {
    setIsUploading(true);
    try {
      const form = new FormData();
      form.append("file", blob, filename);
      form.append("languageCode", languageCode);

      const res = await fetch("/api/transcribe", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Transcription failed.");
      }
      onTranscribed(data.transcript ?? "", data.mode === "live" ? "live" : "demo", durationSeconds);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not transcribe audio.");
    } finally {
      setIsUploading(false);
    }
  }

  function stopRecording() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  }

  async function startRecording() {
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onError("Microphone recording is not supported in this browser. You can upload an audio clip or type below.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      elapsedRef.current = 0;
      setElapsed(0);

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const finalDuration = elapsedRef.current;
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: mimeType || "audio/webm" });
        if (blob.size > 0) {
          void sendAudioForTranscription(blob, `${prompt.id}.webm`, finalDuration);
        }
      };

      recorder.start();
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setElapsed(elapsedRef.current);
        if (elapsedRef.current >= prompt.maxSeconds) {
          stopRecording();
        }
      }, 1000);
    } catch {
      onError("Microphone permission denied. Allow mic access or load a synthetic sample to test the flow.");
    }
  }

  const remaining = Math.max(0, prompt.maxSeconds - elapsed);

  return (
    <div className="rounded-2xl border border-cream-border bg-cream/60 p-4 transition-colors hover:border-marigold/60">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-marigold-deep">
              {prompt.label}
            </span>
            {modeBadge && (
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
                  modeBadge === "live"
                    ? "bg-sage-tint text-sage"
                    : "bg-marigold-tint text-marigold-deep"
                }`}
              >
                {modeBadge === "live" ? "Saaras Live" : "Demo"}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-semibold text-navy">{prompt.question}</p>
          <p className="mt-0.5 text-xs text-muted">{prompt.hint}</p>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void sendAudioForTranscription(file, file.name, 0);
                e.target.value = "";
              }
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isRecording || isUploading}
            title="Upload short audio clip (≤30s)"
            aria-label={`Upload audio for ${prompt.label}`}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-cream-border bg-paper text-navy-soft transition hover:border-navy hover:text-navy disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
          </button>

          {!isRecording ? (
            <button
              type="button"
              onClick={startRecording}
              disabled={isUploading}
              aria-label={`Record answer for ${prompt.label}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-navy px-3.5 text-xs font-semibold text-cream transition hover:bg-navy-soft disabled:opacity-50"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Transcribing
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5 text-marigold" />
                  Record ({prompt.maxSeconds}s)
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              aria-pressed="true"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-rust px-3.5 font-mono text-xs font-semibold text-paper transition hover:opacity-90"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop · {remaining}s
            </button>
          )}
        </div>
      </div>

      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChangeText(e.target.value)}
        placeholder="Transcript appears here after recording—or type directly in English/Hinglish…"
        aria-label={`${prompt.label} transcript`}
        className="mt-3 w-full resize-y rounded-xl border border-cream-border bg-paper px-3 py-2 text-sm leading-relaxed text-navy placeholder:text-muted/70 focus:border-marigold"
      />
    </div>
  );
}
