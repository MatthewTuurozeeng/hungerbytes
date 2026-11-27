import { Component, type ReactNode } from "react";

/**
 * F15: if a screen fails while drawing, show a plain message and a way back
 * instead of a blank page. Nothing about an order is lost: it is on the server
 * (and the open order on the phone), so reloading picks up where it was.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error("Screen failed", error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-app p-8 text-center">
        <h1 className="font-display text-screen font-bold">Something went wrong on this screen</h1>
        <p className="max-w-sm text-body text-muted">
          Your order and balance are safe. Reload to carry on where you were.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="min-h-11 rounded-button bg-ink px-5 font-bold text-on-dark"
        >
          Reload
        </button>
      </main>
    );
  }
}
