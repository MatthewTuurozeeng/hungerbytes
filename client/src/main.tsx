import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/space-grotesk/700.css";
import "./ui/theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LiveProvider } from "./lib/live";
import { registerServiceWorker } from "./lib/serviceWorker";
import { SessionProvider } from "./lib/session";
import { AppRouter } from "./router";
import { ErrorBoundary } from "./ui/ErrorBoundary";
import { SlowDown } from "./ui/SlowDown";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <SessionProvider>
        <LiveProvider>
          <AppRouter />
          <SlowDown />
        </LiveProvider>
      </SessionProvider>
    </ErrorBoundary>
  </StrictMode>,
);

registerServiceWorker();
