"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Browser-side call through the same-origin /api proxy; retries once after a silent refresh. */
async function call(path: string, init: RequestInit): Promise<Response> {
  const go = () => fetch(path, { ...init, headers: { "content-type": "application/json", ...init.headers } });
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
          const [lng, lat] = [85.82, 20.27];
          const d = 0.001;
          await call("/api/core/farms", {
            method: "POST",
            body: JSON.stringify({
              name: "Demo farm",
              location: { lng, lat },
              fields: [{ name: "Plot A", currentCrop: "paddy", boundary: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] }],
            }),
          });
          router.refresh();
        })
      }
    >
      {pending ? "Adding…" : "Add a demo farm"}
    </Button>
  );
}

interface Advice {
  answer: string;
  confidence: number;
  escalate_to_expert: boolean;
  model: string;
}

export function AdviceForm() {
  const [result, setResult] = useState<Advice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    start(async () => {
      setError(null);
      const res = await call("/api/intelligence/advice", { method: "POST", body: JSON.stringify({ crop: form.get("crop"), question: form.get("question") }) });
      if (!res.ok) return setError("Couldn't get advice right now.");
      setResult((await res.json()) as Advice);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-[10rem_1fr] sm:gap-4">
        <div className="grid gap-2">
          <Label htmlFor="crop">Crop</Label>
          <Input id="crop" name="crop" defaultValue="paddy" required />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="question">Question</Label>
          <Input id="question" name="question" placeholder="Brown spots on leaves after rain" required minLength={3} />
        </div>
      </div>
      <Button type="submit" disabled={pending} className="justify-self-start">
        {pending ? "Thinking…" : "Ask"}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && (
        <div className="grid gap-2 rounded-lg border p-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">confidence {Math.round(result.confidence * 100)}%</Badge>
            {result.escalate_to_expert && <Badge>sent to an agronomist</Badge>}
            <Badge variant="secondary">{result.model}</Badge>
          </div>
          <p className="text-sm">{result.answer}</p>
        </div>
      )}
    </form>
  );
}
