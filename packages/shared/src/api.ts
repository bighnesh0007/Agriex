// Response shapes the clients rely on. Mirrors the services by hand for now —
// a generated contracts package is tracked as open work; until then a change to
// a service response must update this file in the same commit.

export interface PublicUser {
  id: string;
  phone: string | null;
  email: string | null;
  name: string | null;
  locale: string;
  roles: string[];
}

export interface WebSession {
  user: PublicUser;
  accessToken: string;
  expiresIn: number;
}

/** What auth returns to a client that sent `x-agx-client: native`. */
export interface NativeSession extends WebSession {
  refreshToken: string;
  refreshExpiresIn: number;
}

export interface FieldSummary {
  _id: string;
  name: string;
  currentCrop?: string;
}

export interface Farm {
  _id: string;
  name: string;
  fields: FieldSummary[];
}

export interface AdviceSource {
  title: string;
  publisher?: string | null;
  url?: string | null;
  kind: string;
  page?: number | null;
  /** The exact passage the answer relies on. */
  quote?: string | null;
}

export interface Advice {
  answer: string;
  /** Share of the answer quoted from sources — transparency, not a probability of being right. */
  grounding: number;
  /** @deprecated alias of grounding; remove once no client reads it. */
  confidence: number;
  sources: AdviceSource[];
  escalate_to_expert: boolean;
  escalation_reason?: string | null;
  model: string;
}

export const NATIVE_CLIENT_HEADER = "x-agx-client";

/** User-facing text for API error codes. */
export const ERROR_MESSAGES: Record<string, string> = {
  invalid_request: "Check the number and try again.",
  rate_limited: "Too many attempts. Please wait a few minutes.",
  invalid_code: "That code didn't match. Try again or request a new one.",
};
export const FALLBACK_ERROR = "Something went wrong. Please try again.";

/** A small demo farm near Bhubaneswar, used by both apps' "Add a demo farm". */
export function demoFarm() {
  const [lng, lat, d] = [85.82, 20.27, 0.001];
  return {
    name: "Demo farm",
    location: { lng, lat },
    fields: [{ name: "Plot A", currentCrop: "paddy", boundary: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] }],
  };
}
