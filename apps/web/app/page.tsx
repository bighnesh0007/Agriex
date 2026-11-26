import { Leaf, Map, ShieldCheck, Sprout } from "lucide-react";
import Link from "next/link";
import { HeroEffects } from "@/components/landing/hero-effects";
import { AnimatedShinyText } from "@/components/ui/animated-shiny-text";
import { Button } from "@/components/ui/button";

const FEATURES = [
  { icon: Leaf, title: "Diagnose from a photo", body: "Point the camera at a leaf. Get a likely cause, how sure we are, and what to do next." },
  { icon: Map, title: "Advice for your field", body: "Recommendations tied to your plot's boundary, soil and this season's weather — not generic tips." },
  { icon: Sprout, title: "A season roadmap", body: "Sowing to harvest as a calendar, with reminders sent the way you prefer to receive them." },
  { icon: ShieldCheck, title: "Honest, and your data stays yours", body: "When the AI isn't sure, an agronomist reviews it. Export or delete your data any time." },
];

export default function Home() {
  return (
    <main className="flex flex-1 flex-col">
      <section className="relative isolate overflow-hidden px-6 pt-24 pb-20 sm:pt-32">
        <div className="absolute inset-0 -z-10">
          <HeroEffects />
        </div>
        <div className="mx-auto max-w-3xl text-center">
          <div className="mx-auto mb-6 w-fit rounded-full border bg-card/70 px-4 py-1 text-sm backdrop-blur">
            <AnimatedShinyText>Built for the field, not the boardroom</AnimatedShinyText>
          </div>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Every field gets its own <span className="text-primary">agronomist</span>.
          </h1>
          <p className="mt-6 text-lg text-pretty text-muted-foreground">
            AI diagnosis, season roadmaps and open agricultural data — in your language, on any phone, even on a weak signal.
          </p>
          <div className="mt-10 flex justify-center gap-3">
            <Button asChild size="lg">
              <Link href="/login">Get started</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="#features">How it works</Link>
            </Button>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto grid w-full max-w-5xl gap-4 px-6 pb-24 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-xl border bg-card p-6">
            <Icon className="size-6 text-primary" aria-hidden />
            <h2 className="mt-4 font-medium">{title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
