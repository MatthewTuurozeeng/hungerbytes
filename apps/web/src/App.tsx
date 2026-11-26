import { useEffect, useState } from "react";
import { api } from "./lib/api";
import { Button, Chip, DishRow } from "./ui";

// F0 placeholder. Replaced by the router and role sections in F3.
export function App() {
  const [apiOk, setApiOk] = useState<boolean | null>(null);

  useEffect(() => {
    api<{ ok: boolean }>("/health")
      .then((r) => setApiOk(r.ok))
      .catch(() => setApiOk(false));
  }, []);

  return (
    <main className="screen-phone">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-screen font-bold">
          Hunger<span className="text-brand">Bytes</span>
        </h1>
        {apiOk === null ? (
          <Chip tone="info">Checking API…</Chip>
        ) : apiOk ? (
          <Chip tone="good">API ok ✓</Chip>
        ) : (
          <Chip tone="warn">API down</Chip>
        )}
      </header>
      <p className="text-muted">Order online, get a PIN, pay at the counter.</p>
      <DishRow name="Jollof rice" price={15} state="add" />
      <DishRow name="Fried chicken" price={15} state="added" />
      <DishRow name="Banku" price={50} state="unaffordable" />
      <DishRow name="Waakye" price={18} state="soldout" />
      <div className="flex-1" />
      <Button full>See today's menu</Button>
    </main>
  );
}
