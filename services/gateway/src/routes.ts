/**
 * The service registry. Adding a service is one entry here; `pnpm new:service`
 * prints the line to add. `public` routes skip the gateway's token check (the
 * auth service guards its own endpoints, e.g. /me).
 */
export interface Route {
  prefix: string;
  target: string;
  public: boolean;
}

export function routes(env: { AUTH_URL: string; CORE_URL: string; INTELLIGENCE_URL: string; DATA_URL: string }): Route[] {
  return [
    { prefix: "/api/auth", target: env.AUTH_URL, public: true },
    { prefix: "/api/core", target: env.CORE_URL, public: false },
    { prefix: "/api/intelligence", target: env.INTELLIGENCE_URL, public: false },
    { prefix: "/api/data", target: env.DATA_URL, public: false },
  ];
}
