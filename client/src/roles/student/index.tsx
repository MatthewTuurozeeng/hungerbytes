import { useNavigate } from "react-router";
import { useSession } from "../../lib/session";
import { Button } from "../../ui";

/** Student app (S2–S8). F3 placeholder for S2 Home; the menu and ordering come in F5–F6. */
export default function Student() {
  const { user, logout } = useSession();
  const navigate = useNavigate();
  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-screen font-bold">
          Hi, {user?.displayName.split(" ")[0]}
        </h1>
      </header>
      <p className="text-muted">Today's menu is coming soon.</p>
      <div className="flex-1" />
      <Button
        variant="tertiary"
        onClick={async () => {
          await logout();
          navigate("/login", { replace: true });
        }}
      >
        Log out
      </Button>
    </main>
  );
}
