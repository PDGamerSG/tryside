"use client";
import { useEffect, useRef, useState } from "react";
import type { FitReport } from "@/contracts";
import { useLab } from "@/lab/store";

const LANGUAGES = { "en-IN": "English", "hi-IN": "हिन्दी", "bn-IN": "বাংলা", "ta-IN": "தமிழ்", "te-IN": "తెలుగు", "mr-IN": "मराठी", "gu-IN": "ગુજરાતી", "kn-IN": "ಕನ್ನಡ", "ml-IN": "മലയാളം", "pa-IN": "ਪੰਜਾਬੀ", "od-IN": "ଓଡ଼ିଆ" } as const;

interface Reply { question: string; answer: string; audio: { mime: string; base64: string } | null; error?: string }

/** Answers questions about this report, by voice or typing. Replies only use facts from the report. */
export function Ask() {
  const report = useLab((s) => s.report);
  const [voice, setVoice] = useState(false);
  const [language, setLanguage] = useState<keyof typeof LANGUAGES>("en-IN");
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<{ of: FitReport; reply: Reply } | null>(null);
  const [problem, setProblem] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then((s) => setVoice(Boolean(s.voice?.listen) && "MediaRecorder" in window)).catch(() => {});
    return () => recorder.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);
  if (!report) return null;

  const send = async (part: { text: string } | { audio: Blob }) => {
    setBusy(true);
    setProblem("");
    const form = new FormData();
    form.set("report", JSON.stringify(report));
    if ("text" in part) form.set("text", part.text);
    else form.set("audio", part.audio, "question.webm");
    form.set("language", language);
    form.set("speak", String(voice));
    try {
      const r = await fetch("/api/voice", { method: "POST", body: form });
      const body = (await r.json()) as Reply;
      if (!r.ok) throw new Error(body.error);
      setReply({ of: report, reply: body });
      setText("");
      if (body.audio) void new Audio(`data:${body.audio.mime};base64,${body.audio.base64}`).play().catch(() => {});
    } catch (e) {
      setProblem((e as Error).message || "That question could not be answered. Try again.");
    }
    setBusy(false);
  };

  const record = async () => {
    if (recording) { recorder.current?.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream), parts: Blob[] = [];
      recorder.current = rec;
      rec.ondataavailable = (e) => parts.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        // Browsers add codec details that speech services reject.
        void send({ audio: new Blob(parts, { type: rec.mimeType.split(";")[0] }) });
      };
      rec.start();
      setRecording(true);
      setTimeout(() => rec.state === "recording" && rec.stop(), 20_000);
    } catch {
      setProblem("The microphone is blocked. Allow it in your browser, or type instead.");
    }
  };

  const shown = reply?.of === report ? reply.reply : null;
  return (
    <section aria-labelledby="ask-h">
      <h2 id="ask-h" className="text-xl">Ask about this fit</h2>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send({ text: text.trim() }); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Which size can I sit in all day?" aria-label="Your question" className="h-12 min-w-0 flex-1 rounded-full bg-chalk px-5" />
        <button className="btn btn-ink" disabled={busy || !text.trim()}>Ask</button>
      </form>
      {voice && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className="btn btn-line" aria-pressed={recording} disabled={busy} onClick={record}>{recording ? "Stop and send" : "Speak instead"}</button>
          <select value={language} aria-label="Language" onChange={(e) => setLanguage(e.target.value as keyof typeof LANGUAGES)} className="h-12 rounded-full bg-chalk px-4 font-semibold">
            {Object.entries(LANGUAGES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
      )}
      <div aria-live="polite" className="mt-3 space-y-1">
        {busy && <p className="text-quiet">Checking the report…</p>}
        {problem && <p className="font-semibold text-fail">{problem}</p>}
        {!busy && shown && <><p className="text-quiet">{shown.question}</p><p className="text-lg font-semibold">{shown.answer}</p></>}
      </div>
    </section>
  );
}
