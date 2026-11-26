import { StaffBar } from "../../ui/StaffBar";

/** Kitchen tablet (K1). F3 placeholder; stock controls come in F5. */
export default function Kitchen() {
  return (
    <main className="screen-tablet">
      <StaffBar title="Kitchen" />
      <p className="text-muted">K1 stock controls are coming in F5.</p>
    </main>
  );
}
