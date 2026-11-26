"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const ERRORS: Record<string, string> = {
  invalid_request: "Check the number and try again.",
  rate_limited: "Too many attempts. Please wait a few minutes.",
  invalid_code: "That code didn't match. Try again or request a new one.",
};

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(ERRORS[data.error ?? ""] ?? "Something went wrong. Please try again.");
  return data;
}

export function LoginForm() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const e164 = `+91${phone.replace(/\D/g, "")}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (step === "phone") {
        await post("/api/auth/otp/request", { phone: e164 });
        setStep("code");
      } else {
        await post("/api/auth/otp/verify", { phone: e164, code });
        // Server re-validates `next`; this is only the happy path.
        router.replace(next?.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
        router.refresh();
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-xl">Sign in to Agriex</CardTitle>
        <CardDescription>{step === "phone" ? "We'll send a 6-digit code to your phone." : `Enter the code sent to ${e164}.`}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          {step === "phone" ? (
            <div className="grid gap-2">
              <Label htmlFor="phone">Mobile number</Label>
              <div className="flex items-center gap-2">
                <span className="rounded-md border bg-muted px-3 py-2 text-sm">+91</span>
                <Input id="phone" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} required />
              </div>
            </div>
          ) : (
            <div className="grid gap-2">
              <Label htmlFor="code">Code</Label>
              <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" value={code} onChange={(e) => setCode(e.target.value)} required autoFocus />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={pending}>
            {pending ? "Please wait…" : step === "phone" ? "Send code" : "Verify & sign in"}
          </Button>
          {step === "code" && (
            <Button type="button" variant="ghost" onClick={() => setStep("phone")}>
              Use a different number
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
