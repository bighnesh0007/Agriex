export interface FieldAlert {
  kind: "rain_skip_irrigation" | "spray_window" | "heat_stress" | "cold_risk" | (string & {});
  severity: "info" | "warning";
  fieldId: string;
  fieldName: string | null;
  startsAt: string; // ISO 8601 with offset
  endsAt: string;
  params: Record<string, number>;
  title: string;
  message: string;
}

export interface AlertsResponse {
  alerts: FieldAlert[];
  /** Licence condition of the weather data (Open-Meteo: CC BY 4.0) — must be shown. */
  attribution: string[];
}

/**
 * Farmers are in India, and the website renders on servers that may run in UTC,
 * so alert times are always shown in IST rather than "whatever the host uses".
 * Revisit when fields outside India exist (the data service knows each field's offset).
 */
export const APP_TIME_ZONE = "Asia/Kolkata";

export function formatAlertWindow(a: Pick<FieldAlert, "startsAt" | "endsAt">, locale = "en-IN"): string {
  const day = new Intl.DateTimeFormat(locale, { timeZone: APP_TIME_ZONE, weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(locale, { timeZone: APP_TIME_ZONE, hour: "numeric", minute: "2-digit" });
  const start = new Date(a.startsAt);
  const end = new Date(a.endsAt);
  const sameDay = day.format(start) === day.format(end);
  return sameDay ? `${day.format(start)}, ${time.format(start)}–${time.format(end)}` : `${day.format(start)} ${time.format(start)} – ${day.format(end)} ${time.format(end)}`;
}
