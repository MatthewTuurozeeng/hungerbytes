import { StaffBar } from "../../ui/StaffBar";

/** Admin (A1). F3 placeholder; settings and export come in F13. */
export default function Admin() {
  return (
    <main className="screen-tablet">
      <StaffBar title="Admin" />
      <p className="text-muted">A1 settings are coming in F13.</p>
    </main>
  );
}
