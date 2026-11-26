import type { Role } from "@hungerbytes/core";
import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { HOME, useSession } from "./lib/session";
import { S1Login } from "./login/S1Login";

// Each role is its own chunk, so students never download staff code (section 5, layer 4).
const Student = lazy(() => import("./roles/student"));
const Counter = lazy(() => import("./roles/counter"));
const Kitchen = lazy(() => import("./roles/kitchen"));
const Admin = lazy(() => import("./roles/admin"));

function Loading() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-muted" role="status">
      Loading…
    </div>
  );
}

/**
 * Signed out → login. Wrong role → that user's own home, e.g. a student who
 * types /counter is sent back to /. The server checks roles again on every call.
 */
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user } = useSession();
  const location = useLocation();
  if (user === undefined) return <Loading />;
  if (user === null) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.role !== role) return <Navigate to={HOME[user.role]} replace />;
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

function LoginRoute() {
  const { user } = useSession();
  if (user === undefined) return <Loading />;
  if (user) return <Navigate to={HOME[user.role]} replace />;
  return <S1Login />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route
          path="/counter/*"
          element={
            <RequireRole role="counter">
              <Counter />
            </RequireRole>
          }
        />
        <Route
          path="/kitchen/*"
          element={
            <RequireRole role="kitchen">
              <Kitchen />
            </RequireRole>
          }
        />
        <Route
          path="/admin/*"
          element={
            <RequireRole role="admin">
              <Admin />
            </RequireRole>
          }
        />
        <Route
          path="/*"
          element={
            <RequireRole role="student">
              <Student />
            </RequireRole>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
