import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { useSession } from "../lib/session";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { BrandName } from "./BrandName";

/**
 * Header for counter, kitchen and admin screens: title, any screen controls,
 * "Staff: Ben", Log out.
 */
export function StaffBar({ title, children }: { title: string; children?: ReactNode }) {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  return (
    <header className="bar flex-wrap gap-3">
      <h1 className="font-display text-bar font-bold">
        <BrandName />
        <span className="text-muted"> · {title}</span>
      </h1>
      <div className="flex flex-wrap items-center gap-3">
        {children}
        {user && <Chip tone="info">Staff: {user.displayName}</Chip>}
        <Button
          variant="secondary"
          onClick={async () => {
            await logout();
            navigate("/login", { replace: true });
          }}
        >
          Log out
        </Button>
      </div>
    </header>
  );
}
