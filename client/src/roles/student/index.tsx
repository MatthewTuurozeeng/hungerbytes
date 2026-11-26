import { Navigate, Route, Routes } from "react-router";
import { S2Home } from "./S2Home";
import { S3Menu } from "./S3Menu";

/** Student app (S2–S8). F5: home and menu; ordering comes in F6. */
export default function Student() {
  return (
    <Routes>
      <Route index element={<S2Home />} />
      <Route path="menu" element={<S3Menu />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
