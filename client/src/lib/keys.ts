import { useEffect, useRef } from "react";

/**
 * Listen to key presses anywhere on the page, e.g. the counter's Enter, Esc,
 * F3 and F5. The handler may change between renders; the latest one is used.
 */
export function useKeys(handler: (e: KeyboardEvent) => void) {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => ref.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
