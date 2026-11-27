"use client";

import { type Advice, demoFarm, LANGUAGES, type LanguageCode, VOICE_ERRORS, type VoiceAdvice } from "@agriex/shared";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Browser-side call through the same-origin /api proxy; retries once after a silent refresh. */
async function call(path: string, init: RequestInit): Promise<Response> {
  // FormData (audio) sets its own multipart content type.
  const go = () => fetch(path, { ...init, headers: { ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...init.headers } });
  let res = await go();
  if (res.status === 401 && (await fetch("/api/auth/refresh", { method: "POST" })).ok) res = await go();
  return res;
}

export function SignOut() {
  const router = useRouter();
  return (
    <Button
      variant="outline"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        router.replace("/login");
      }}
    >
      Sign out
    </Button>
  );
}

export function AddDemoFarm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await call("/api/core/farms", { method: "POST", body: JSON.stringify(demoFarm()) });
          router.refresh();
        })
      }
    >
      {pending ? "Adding…" : "Add a demo farm"}
    </Button>
  );
}

/** Browser speech synthesis is free; offer "Listen" only when this browser has a voice for the language. */
function useVoiceFor(tag: string): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const check = () => setHas(window.speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().startsWith(tag.slice(0, 2).toLowerCase())));
    check();
    window.speechSynthesis.addEventListener("voiceschanged", check);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", check);
  }, [tag]);
  return has;
}

export function AdviceForm() {
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [result, setResult] = useState<VoiceAdvice | Advice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const cropRef = useRef<HTMLInputElement>(null);
  const speechTag = LANGUAGES.find((l) => l.code === language)!.speech;
  const canListen = useVoiceFor(speechTag);

  async function show(res: Response) {
    if (res.ok) return setResult((await res.json()) as VoiceAdvice | Advice);
    const body = (await res.json().catch(() => ({}))) as { detail?: string };
    setError(VOICE_ERRORS[body.detail ?? ""] ?? "Couldn't get advice right now.");
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    start(async () => {
      setError(null);
      await show(await call("/api/intelligence/advice", { method: "POST", body: JSON.stringify({ crop: form.get("crop"), question: form.get("question"), locale: language }) }));
    });
  }

  async function toggleRecording() {
    if (recording) return recorder.current?.stop();
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setError("Microphone permission is needed to ask by voice.");
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 }); // small uploads on slow networks
    rec.ondataavailable = (ev) => chunks.push(ev.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      const type = (rec.mimeType || "audio/webm").split(";")[0]!;
      const body = new FormData();
      body.append("audio", new Blob(chunks, { type }), `question.${type.split("/")[1]}`);
      body.append("crop", cropRef.current?.value || "paddy");
      body.append("language", language);
      start(async () => show(await call("/api/intelligence/voice/ask", { method: "POST", body })));
    };
    recorder.current = rec;
    rec.start();
    setRecording(true);
    setTimeout(() => rec.state === "recording" && rec.stop(), 45_000); // one short question
  }

  function listen(answer: Advice) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(answer.answer);
    // An untranslated answer is English text; a Hindi voice would mangle it.
    u.lang = answer.translated ? speechTag : "en-IN";
    window.speechSynthesis.speak(u);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Language">
        {LANGUAGES.map((l) => (
          <Button key={l.code} type="button" size="sm" variant={l.code === language ? "default" : "outline"} role="radio" aria-checked={l.code === language} onClick={() => setLanguage(l.code)}>
            {l.label}
          </Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr] sm:gap-4">
        <div className="grid gap-2">
          <Label htmlFor="crop">Crop</Label>
          <Input id="crop" name="crop" defaultValue="paddy" required ref={cropRef} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="question">Question</Label>
          <Input id="question" name="question" placeholder="Brown spots on leaves after rain" required minLength={3} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || recording}>
          {pending ? "Thinking…" : "Ask"}
        </Button>
        <Button type="button" variant={recording ? "destructive" : "outline"} onClick={toggleRecording} disabled={pending} aria-pressed={recording}>
          {recording ? "Stop & send" : "🎙 Ask by voice"}
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div className="grid gap-2 rounded-lg border p-4">
          {"transcript" in result ? <p className="text-xs text-muted-foreground">You asked: “{result.transcript}”</p> : null}
          <div className="flex flex-wrap gap-2">
            {result.escalate_to_expert ? <Badge>sent to an agronomist</Badge> : <Badge variant="outline">from our guides</Badge>}
            {result.model !== "none" ? <Badge variant="secondary">{result.model}</Badge> : null}
            {!result.translated ? <Badge variant="outline">not translated</Badge> : null}
          </div>
          <p className="text-sm">{result.answer}</p>
          {canListen ? (
            <Button type="button" size="sm" variant="ghost" className="justify-self-start" onClick={() => listen(result)}>
              🔊 Listen
            </Button>
          ) : null}
          {result.sources.map((s) => (
            <blockquote key={`${s.title}:${s.page}`} className="border-l-2 border-primary pl-3 text-xs text-muted-foreground">
              “{s.quote}”
              <span className="mt-1 block">
                — {s.url ? <a href={s.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{s.title}</a> : s.title}
                {s.page ? `, p. ${s.page}` : ""}
                {s.publisher ? ` · ${s.publisher}` : ""}
              </span>
            </blockquote>
          ))}
        </div>
      )}
    </form>
  );
}
