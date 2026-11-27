import { ERROR_MESSAGES, FALLBACK_ERROR, NATIVE_CLIENT_HEADER, type NativeSession, type PublicUser } from "@agriex/shared";

/** Where the refresh token lives. Keychain/Keystore in the app; a Map in tests. */
export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string): Promise<void>;
  clear(): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(ERROR_MESSAGES[code] ?? FALLBACK_ERROR);
  }
}

/**
 * Native sign-in session. The access token lives only in memory; the refresh
 * token only in the TokenStore. Calls that hit 401 refresh once and retry, and
 * concurrent 401s share a single refresh (a second refresh with the same token
 * would look like theft to the server and revoke the session).
 */
export class SessionClient {
  private accessToken: string | null = null;
  private refreshing: Promise<boolean> | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly store: TokenStore,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", [NATIVE_CLIENT_HEADER]: "native" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new ApiError(res.status, data.error ?? "request_failed");
    return data;
  }

  private async adopt(session: NativeSession): Promise<PublicUser> {
    this.accessToken = session.accessToken;
    await this.store.set(session.refreshToken);
    return session.user;
  }

  requestOtp(phone: string): Promise<unknown> {
    return this.post("/api/auth/otp/request", { phone });
  }

  async verifyOtp(phone: string, code: string): Promise<PublicUser> {
    return this.adopt(await this.post<NativeSession>("/api/auth/otp/verify", { phone, code }));
  }

  /** On app start: true if a stored refresh token still yields a session. */
  async restore(): Promise<boolean> {
    return (await this.store.get()) ? this.refresh() : false;
  }

  private refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      try {
        const refreshToken = await this.store.get();
        if (!refreshToken) return false;
        await this.adopt(await this.post<NativeSession>("/api/auth/refresh", { refreshToken }));
        return true;
      } catch (err) {
        // A definite rejection ends the session; a network failure keeps the token for next time.
        if (err instanceof ApiError && err.status === 401) await this.store.clear();
        this.accessToken = null;
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** Authenticated call through the gateway. Throws ApiError(401) when signed out. */
  async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const send = () =>
      this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        // FormData (audio uploads) must set its own multipart boundary, so no JSON content-type then.
        headers: { ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}), ...init.headers },
      });
    let res = await send();
    if (res.status === 401 && (await this.refresh())) res = await send();
    const data = (await res.json().catch(() => ({}))) as T & { error?: string; detail?: unknown };
    // Node services send { error }, FastAPI sends { detail }.
    if (!res.ok) throw new ApiError(res.status, data.error ?? (typeof data.detail === "string" ? data.detail : "request_failed"));
    return data;
  }

  async logout(): Promise<void> {
    const refreshToken = await this.store.get();
    this.accessToken = null;
    await this.store.clear();
    if (refreshToken) await this.post("/api/auth/logout", { refreshToken }).catch(() => undefined);
  }
}
