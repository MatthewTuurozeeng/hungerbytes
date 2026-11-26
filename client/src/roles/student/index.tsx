import { Navigate, Route, Routes } from "react-router";
import { S2Home } from "./S2Home";
import { S3Menu } from "./S3Menu";
import { S4Review } from "./S4Review";
import { S5Order } from "./S5Order";
import { StudentProvider } from "./StudentContext";

/** Student app (S2–S8). F6: home, menu with cart, review, and the PIN. */
export default function Student() {
  return (
    <StudentProvider>
      <Routes>
        <Route index element={<S2Home />} />
        <Route path="menu" element={<S3Menu />} />
        <Route path="review" element={<S4Review />} />
        <Route path="order" element={<S5Order />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </StudentProvider>
  );
}
