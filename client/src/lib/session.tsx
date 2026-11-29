import type { Role } from "@hungerbytes/core";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, api } from "./api";

export interface User {
  id: string;
  username: string;
  displayName: string;
  studentId: string | null;
  role: Role;
  /** Still has the password they were handed. Absent in a user kept by an older version. */
  mustChangePassword?: boolean;
}

interface Session {
  /** undefined while the first /auth/me is loading; null when signed out. */
  user: User | null | undefined;
  login(username: string, password: string): Promise<User>;
  /** First login: replace the password they were handed. */
  choosePassword(password: string): Promise<void>;
  logout(): Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

/** Where each role lands after logging in (README section 5, layer 3). */
export const HOME: Record<Role, string> = {
  student: "/",
  counter: "/counter",
  kitchen: "/kitchen",
  admin: "/admin",
};

/**
 * The signed-in user, kept on the device (F14): with no connection the app
 * still opens as them, so a student can see their PIN. The server still
 * checks the session cookie on every call.
 */
const USER_KEY = "hb_user";
function remembered(): User | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? "null") as User | null;
  } catch {
    return null;
  }
}
function remember(user: User | null) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then((r) => {
        remember(r.user);
        setUser(r.user);
      })
      .catch((e: unknown) => {
        // No connection (not an answer from the server): carry on as the last user.
        if (!(e instanceof ApiError)) return setUser(remembered());
        // 401 means signed out; any other answer also shows the login page.
        remember(null);
        setUser(null);
      });
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const r = await api<{ user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    remember(r.user);
    setUser(r.user);
    return r.user;
  }, []);

  const choosePassword = useCallback(async (password: string) => {
    const r = await api<{ user: User }>("/auth/password", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    remember(r.user);
    setUser(r.user);
  }, []);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    remember(null);
    // Nothing of this user's stays on a shared phone.
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("hb_order:")) localStorage.removeItem(key);
    }
    setUser(null);
  }, []);

  return (
    <SessionContext.Provider value={{ user, login, choosePassword, logout }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside <SessionProvider>");
  return s;
}
