// Auth: loads GET /me once, hands login off to the SSO flow, and signs out.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactElement, ReactNode } from "react";

import { getMe, logout as apiLogout, startLogin } from "../api/auth";
import type { Me } from "../api/types";
import { useToast } from "./toast";

export interface AuthValue {
  /** null while the session is loading. */
  me: Me | null;
  login: () => void;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const GUEST: Me = { authenticated: false, import: false };

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const [me, setMe] = useState<Me | null>(null);
  const { show } = useToast();

  // A failed sign-in comes back as ?auth_error=1: say so once and take the
  // parameter out of the URL, so a reload does not repeat the news.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("auth_error")) return;
    params.delete("auth_error");
    const search = params.toString();
    window.history.replaceState(
      {},
      "",
      window.location.pathname + (search === "" ? "" : `?${search}`),
    );
    show("Die Anmeldung hat nicht geklappt. Hast du Zugang zu Cooking?");
  }, [show]);

  const refresh = useCallback(async () => {
    try {
      setMe(await getMe());
    } catch {
      // The endpoint answers 200 for guests; anything else is a broken
      // connection and should not leave the app in a loading state.
      setMe(GUEST);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMe()
      .then((next) => {
        if (!cancelled) setMe(next);
      })
      .catch(() => {
        if (!cancelled) setMe(GUEST);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(() => {
    startLogin(window.location.pathname + window.location.search);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiLogout();
    } finally {
      setMe(GUEST);
    }
  }, []);

  const value = useMemo(
    () => ({ me, login, logout, refresh }),
    [me, login, logout, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (value === null) throw new Error("useAuth needs an AuthProvider");
  return value;
}
