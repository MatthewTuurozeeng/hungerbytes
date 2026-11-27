import { StaffBar } from "../../ui/StaffBar";
import { A1Export } from "./A1Export";
import { A1Menu } from "./A1Menu";
import { A1Settings } from "./A1Settings";

/** A1 · Admin: queue and expiry settings, the menu, and the timing log export. */
export default function Admin() {
  return (
    <main className="screen-tablet">
      <StaffBar title="Admin" />
      <A1Settings />
      <A1Menu />
      <A1Export />
    </main>
  );
}
