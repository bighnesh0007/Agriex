import { type AlertsResponse, formatAlertWindow } from "@agriex/shared";
import { CloudRain, Snowflake, Sprout, ThermometerSun, TriangleAlert } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/server/api";

const ICONS = { rain_skip_irrigation: CloudRain, spray_window: Sprout, heat_stress: ThermometerSun, cold_risk: Snowflake } as const;

/** Rendered behind its own Suspense boundary: slow or failing weather never blocks the dashboard. */
export async function AlertsCard() {
  let data: AlertsResponse | null = null;
  try {
    data = await api<AlertsResponse>("/api/data/alerts", "/dashboard");
  } catch (err) {
    // api() signs the user back in via redirect(), which Next implements as a throw.
    unstable_rethrow(err);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Field alerts</CardTitle>
        <CardDescription>From the weather forecast for each of your fields. Updated every 3 hours.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {data === null ? <p className="text-sm text-muted-foreground">Alerts are unavailable right now.</p> : null}
        {data?.alerts.length === 0 ? <p className="text-sm text-muted-foreground">No alerts for the next few days.</p> : null}
        {data?.alerts.map((a) => {
          const Icon = ICONS[a.kind as keyof typeof ICONS] ?? TriangleAlert;
          return (
            <div key={`${a.fieldId}:${a.kind}:${a.startsAt}`} className="flex gap-3 rounded-lg border p-3">
              <Icon className={a.severity === "warning" ? "mt-0.5 size-5 shrink-0 text-destructive" : "mt-0.5 size-5 shrink-0 text-primary"} aria-hidden />
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{a.title}</p>
                  {a.fieldName ? <Badge variant="secondary">{a.fieldName}</Badge> : null}
                </div>
                <p className="text-sm text-muted-foreground">{formatAlertWindow(a)}</p>
                <p className="text-sm">{a.message}</p>
              </div>
            </div>
          );
        })}
        {data?.attribution.map((line) => (
          <p key={line} className="text-xs text-muted-foreground">
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
              {line}
            </a>
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
