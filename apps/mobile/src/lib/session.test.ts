import { describe, expect, it, vi } from "vitest";
import { SessionClient, type TokenStore } from "./session";

function memoryStore(initial: string | null = null): TokenStore & { value: string | null } {
  const s = {
    value: initial,
    get: async () => s.value,
    set: async (t: string) => void (s.value = t),
    clear: async () => void (s.value = null),
  };
  return s;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const session = (n: number) => ({ user: { id: "u1" }, accessToken: `at${n}`, expiresIn: 600, refreshToken: `rt${n}`, refreshExpiresIn: 1 });

describe("SessionClient", () => {
  it("sends the native header and stores the refresh token from the body", async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) => json(200, session(1)));
    const store = memoryStore();
    await new SessionClient("http://api", store, fetchImpl as unknown as typeof fetch).verifyOtp("+919800000001", "123456");
    expect(store.value).toBe("rt1");
    const init = fetchImpl.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-agx-client"]).toBe("native");
  });

  it("refreshes once on 401 and retries with the new access token", async () => {
    const store = memoryStore("rt0");
    const seen: string[] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/auth/refresh")) return json(200, session(1));
      const auth = (init?.headers as Record<string, string>).authorization ?? "";
      seen.push(auth);
      return auth === "Bearer at1" ? json(200, { farms: [] }) : json(401, { error: "invalid_token" });
    });
    const client = new SessionClient("http://api", store, fetchImpl as typeof fetch);
    expect(await client.call("/api/core/farms")).toEqual({ farms: [] });
    expect(seen).toEqual(["", "Bearer at1"]);
    expect(store.value).toBe("rt1");
  });

  it("shares one refresh between concurrent 401s", async () => {
    let refreshes = 0;
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/auth/refresh")) {
        refreshes++;
        await new Promise((r) => setTimeout(r, 10));
        return json(200, session(refreshes));
      }
      const ok = (init?.headers as Record<string, string>).authorization === "Bearer at1";
      return ok ? json(200, {}) : json(401, { error: "invalid_token" });
    });
    const client = new SessionClient("http://api", memoryStore("rt0"), fetchImpl as typeof fetch);
    await Promise.all([client.call("/a"), client.call("/b"), client.call("/c")]);
    expect(refreshes).toBe(1);
  });

  it("clears the stored token when the server rejects it, but not on a network error", async () => {
    const rejected = memoryStore("rt0");
    await new SessionClient("http://api", rejected, async () => json(401, { error: "invalid_refresh_token" })).restore();
    expect(rejected.value).toBeNull();

    const offline = memoryStore("rt0");
    await new SessionClient("http://api", offline, async () => Promise.reject(new TypeError("Network request failed"))).restore();
    expect(offline.value).toBe("rt0");
  });

  it("lets FormData uploads set their own content type, and reads FastAPI detail errors", async () => {
    let sent: Record<string, string> = {};
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      sent = init?.headers as Record<string, string>;
      return json(503, { detail: "speech_to_text_not_configured" });
    });
    const client = new SessionClient("http://api", memoryStore(), fetchImpl as unknown as typeof fetch);
    const form = new FormData();
    form.append("crop", "paddy");
    await expect(client.call("/api/intelligence/voice/ask", { method: "POST", body: form })).rejects.toMatchObject({ status: 503, code: "speech_to_text_not_configured" });
    expect(sent["content-type"]).toBeUndefined();
  });

  it("maps API error codes to farmer-facing messages", async () => {
    const client = new SessionClient("http://api", memoryStore(), async () => json(429, { error: "rate_limited" }));
    await expect(client.requestOtp("+919800000001")).rejects.toThrow("Too many attempts");
  });
});
