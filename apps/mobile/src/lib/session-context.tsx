import type { PublicUser } from "@agriex/shared";
import { createContext, type ReactNode, use, useEffect, useMemo, useState } from "react";
import { API_URL } from "./config";
import { secureTokenStore } from "./secure-token-store";
import { SessionClient } from "./session";

type Status = "restoring" | "signed-in" | "signed-out";

interface SessionValue {
  client: SessionClient;
  status: Status;
  user: PublicUser | null;
  signedIn(user: PublicUser): void;
  signOut(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useMemo(() => new SessionClient(API_URL, secureTokenStore), []);
  const [status, setStatus] = useState<Status>("restoring");
  const [user, setUser] = useState<PublicUser | null>(null);

  useEffect(() => {
    client
      .restore()
      .then(async (ok) => {
        if (!ok) return setStatus("signed-out");
        setUser((await client.call<{ user: PublicUser }>("/api/auth/me")).user);
        setStatus("signed-in");
      })
      .catch(() => setStatus("signed-out"));
  }, [client]);

  const value: SessionValue = {
    client,
    status,
    user,
    signedIn(u) {
      setUser(u);
      setStatus("signed-in");
    },
    async signOut() {
      await client.logout();
      setUser(null);
      setStatus("signed-out");
    },
  };
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionValue {
  const value = use(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
