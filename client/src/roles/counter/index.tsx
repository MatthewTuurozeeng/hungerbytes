import { StaffBar } from "../../ui/StaffBar";

/** Counter desktop (C1–C5). F3 placeholder; the PIN flow comes in F8. */
export default function Counter() {
  return (
    <main className="screen-desk">
      <StaffBar title="Counter" />
      <p className="text-muted">C1 PIN entry is coming in F8.</p>
    </main>
  );
}
