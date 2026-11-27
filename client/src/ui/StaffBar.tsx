import { useNavigate } from "react-router";
import { useSession } from "../lib/session";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { BrandName } from "./BrandName";

/** Header for counter, kitchen and admin screens: title, "Staff: Ben", Log out. */
export function StaffBar({ title }: { title: string }) {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  return (
    <header className="bar gap-3">
      <h1 className="font-display text-bar font-bold">
        <BrandName />
        <span className="text-muted"> · {title}</span>
      </h1>
      <div className="flex items-center gap-3">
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
