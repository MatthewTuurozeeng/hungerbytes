import { useEffect, useState } from "react";
import { TOO_MANY_EVENT } from "../lib/api";
import { CloseButton } from "./CloseButton";

/**
 * Shown on any screen when the server's rate limit says to slow down (429):
 * what happened and how long to wait, counting down, so the person isn't left
 * guessing at a "connection problem". Nothing they typed is lost; it goes away
 * when the wait is over.
 */
export function SlowDown() {
  const [left, setLeft] = useState(0);

  useEffect(() => {
    const on = (e: Event) => setLeft(Math.max(1, Number((e as CustomEvent<number>).detail)));
    window.addEventListener(TOO_MANY_EVENT, on);
    return () => window.removeEventListener(TOO_MANY_EVENT, on);
  }, []);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  if (left <= 0) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md items-start gap-2 rounded-card border-[1.5px] border-warn bg-warn-tint p-3 text-body shadow-lg"
    >
      <div className="flex-1">
        <p className="font-bold text-warn">Too many requests in a short time</p>
        <p>Wait {left} s, then try again. Nothing you entered was lost.</p>
      </div>
      <CloseButton onClick={() => setLeft(0)} className="-my-2 -mr-2" />
    </div>
  );
}
