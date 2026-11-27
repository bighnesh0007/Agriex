import type { Farm, PublicUser } from "@agriex/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/server/api";
import { AlertsCard } from "./alerts-card";
import { AddDemoFarm, AdviceForm, SignOut } from "./client";

export const metadata: Metadata = { title: "Dashboard" };

interface Me {
  user: PublicUser;
}
interface Farms {
  farms: Farm[];
}

export default function DashboardPage() {
  return (
    <main className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-10">
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-muted" />}>
        <Dashboard />
      </Suspense>
      <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-muted" />}>
        <AlertsCard />
      </Suspense>
    </main>
  );
}

async function Dashboard() {
  // Each call goes through the gateway: auth (Node) and core (Node) here, intelligence (Python) from the form.
  const [{ user }, { farms }] = await Promise.all([api<Me>("/api/auth/me", "/dashboard"), api<Farms>("/api/core/farms", "/dashboard")]);

  return (
    <>
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Namaste{user.name ? `, ${user.name}` : ""}</h1>
          <p className="text-sm text-muted-foreground">
            {user.phone} · {user.roles.map((r) => <Badge key={r} variant="secondary" className="ml-1">{r}</Badge>)}
          </p>
        </div>
        <SignOut />
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Your farms</CardTitle>
          <CardDescription>Served by the core service (Node).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {farms.length === 0 ? <p className="text-sm text-muted-foreground">No farms yet.</p> : null}
          {farms.map((f) => (
            <div key={f._id} className="rounded-lg border p-3">
              <p className="font-medium">{f.name}</p>
              <p className="text-sm text-muted-foreground">{f.fields.map((x) => `${x.name}${x.currentCrop ? ` (${x.currentCrop})` : ""}`).join(", ") || "No fields mapped"}</p>
            </div>
          ))}
          <AddDemoFarm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ask about your crop</CardTitle>
          <CardDescription>Served by the intelligence service (Python). Answers quote their sources; questions our guides don&apos;t cover go to an agronomist.</CardDescription>
        </CardHeader>
        <CardContent>
          <AdviceForm />
        </CardContent>
      </Card>
    </>
  );
}
