import { SIGNED_OUT_CODE, type Live } from "@hungerbytes/core";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "./session";

/**
 * The live connection (F4). One WebSocket per tab while signed in, to /api/live.
 *
 * - Reconnects on its own, waiting 1 s, then 2 s, then 5 s between tries.
 * - Shows "Reconnecting…" while it is down (but not on the very first connect).
 * - Sends a heartbeat every 20 s; no answer within 10 s means the line is dead
 *   (e.g. Wi-Fi dropped without closing the socket), so it reconnects.
 * - Going offline closes the socket at once; coming back online retries at once.
 */

export type LiveStatus = "connecting" | "open" | "reconnecting";

export const BACKOFF_MS = [1000, 2000, 5000];
const HEARTBEAT_EVERY_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 10_000;

type Listener = (m: Live) => void;

interface LiveContext {
  status: LiveStatus;
  subscribe(listener: Listener): () => void;
}

const Ctx = createContext<LiveContext | null>(null);

function liveUrl() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/api/live`;
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  // Nothing live until they have chosen their own password.
  const userId = user?.mustChangePassword ? undefined : user?.id;
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const listeners = useRef(new Set<Listener>());

  useEffect(() => {
    if (!userId) return;

    let ws: WebSocket | null = null;
    let attempt = 0;
    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let pongTimer: ReturnType<typeof setTimeout> | undefined;

    const clearTimers = () => {
      clearTimeout(retryTimer);
      clearInterval(heartbeat);
      clearTimeout(pongTimer);
    };

    const scheduleRetry = () => {
      if (stopped) return;
      clearTimers();
      setStatus("reconnecting");
      const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt++;
      retryTimer = setTimeout(open, wait);
    };

    function open() {
      if (stopped) return;
      clearTimers();
      const socket = new WebSocket(liveUrl());
      ws = socket;

      socket.onopen = () => {
        attempt = 0;
        setStatus("open");
        heartbeat = setInterval(() => {
          if (socket.readyState !== WebSocket.OPEN) return;
          socket.send("ping");
          pongTimer = setTimeout(
            () => socket.close(4000, "heartbeat timeout"),
            HEARTBEAT_TIMEOUT_MS,
          );
        }, HEARTBEAT_EVERY_MS);
      };

      socket.onmessage = (e) => {
        const data = String(e.data);
        if (data === "pong") {
          clearTimeout(pongTimer);
          return;
        }
        try {
          const message = JSON.parse(data) as Live;
          listeners.current.forEach((l) => l(message));
        } catch {
          // Ignore anything that is not a live message.
        }
      };

      socket.onclose = (e) => {
        // The admin turned the account off or reset its password: ask who is signed in again.
        if (e.code === SIGNED_OUT_CODE) return location.reload();
        if (ws === socket) scheduleRetry();
      };
    }

    const goOffline = () => ws?.close(4001, "offline");
    const goOnline = () => {
      if (ws?.readyState === WebSocket.OPEN) return;
      attempt = 0;
      open();
    };
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);

    open();

    return () => {
      stopped = true;
      clearTimers();
      setStatus("connecting");
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
      ws?.close(1000, "signed out");
      ws = null;
    };
  }, [userId]);

  const subscribe = useCallback((listener: Listener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);
  const value = useMemo(() => ({ status, subscribe }), [status, subscribe]);

  return (
    <Ctx.Provider value={value}>
      {userId && status === "reconnecting" && <ReconnectingBanner />}
      {userId && <NoticeToast />}
      {children}
    </Ctx.Provider>
  );
}

/** Shows `notice` messages for a few seconds. */
function NoticeToast() {
  const [text, setText] = useState<string | null>(null);
  useLive((m) => {
    if (m.t === "notice") setText(m.text);
  });
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => setText(null), 6000);
    return () => clearTimeout(t);
  }, [text]);
  if (!text) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-50 flex justify-center p-4"
    >
      <span className="card max-w-md text-body shadow">{text}</span>
    </div>
  );
}

function ReconnectingBanner() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-50 flex justify-center p-2 motion-safe:animate-pulse"
    >
      <span className="rounded-chip bg-warn-tint px-3 py-1 text-caption font-semibold text-warn shadow">
        Reconnecting…
      </span>
    </div>
  );
}

/**
 * Listen to live messages. The handler may change between renders; the latest one is used.
 *
 *   const { status } = useLive((m) => { if (m.t === "stock") setStock(m.items); });
 */
export function useLive(onMessage?: Listener): { status: LiveStatus } {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLive must be used inside <LiveProvider>");
  const handler = useRef(onMessage);
  useEffect(() => {
    handler.current = onMessage;
  });
  const { subscribe } = ctx;
  useEffect(() => subscribe((m) => handler.current?.(m)), [subscribe]);
  return { status: ctx.status };
}
