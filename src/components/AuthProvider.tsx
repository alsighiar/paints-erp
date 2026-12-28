"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { setOfflineCacheScope } from "@/src/lib/offline-store";

export type SessionUser = {
  id: string;
  tenantId: string;
  tenantName: string;
  branchId: string | null;
  branchName: string | null;
  name: string;
  email: string;
  role: "ADMIN" | "ACCOUNTANT" | "CASHIER" | "STOREKEEPER" | "AUDITOR";
  currencyCode: string;
  idleTimeoutMinutes: number;
};

type AuthContextValue = {
  user: SessionUser | null;
  loading: boolean;
  logout: (reason?: string) => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  logout: async () => {},
  refresh: async () => {},
});

export function useSessionUser() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.status === 401) {
        setOfflineCacheScope(null);
        setUser(null);
        router.replace("/login");
        return;
      }
      const json = (await res.json()) as { ok: boolean; data?: SessionUser };
      if (json.ok && json.data) {
        setOfflineCacheScope(`${json.data.tenantId}:${json.data.id}`);
        setUser(json.data);
      }
    } catch {
      // Keep current state when offline
    } finally {
      setLoading(false);
    }
  }, [router]);

  const logout = useCallback(
    async (reason?: string) => {
      try {
        await fetch("/api/auth/logout", { method: "POST" });
      } catch {
        // ignore network errors during logout
      }
      setOfflineCacheScope(null);
      setUser(null);
      router.replace(reason ? `/login?reason=${encodeURIComponent(reason)}` : "/login");
    },
    [router],
  );

  useEffect(() => {
    void loadUser();
  }, [loadUser]);

  // Idle Auto-Logout timer
  useEffect(() => {
    if (!user) return;
    const timeoutMs = Math.max(5, user.idleTimeoutMinutes || 30) * 60 * 1000;
    let timer = window.setTimeout(() => {
      void logout("idle");
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void logout("idle");
      }, timeoutMs);
    };

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, logout]);

  return (
    <AuthContext.Provider value={{ user, loading, logout, refresh: loadUser }}>
      {children}
    </AuthContext.Provider>
  );
}
