import { Navigate, Route, Routes } from "react-router";
import { S2Home } from "./S2Home";
import { S3Menu } from "./S3Menu";
import { S4Review } from "./S4Review";
import { S5Order } from "./S5Order";
import { S6Edit } from "./S6Edit";
import { S7Queue } from "./S7Queue";
import { S8History } from "./S8History";
import { S9HistoryOrder } from "./S9HistoryOrder";
import { StudentProvider } from "./StudentContext";

/** Student app (S2–S9): home, menu, review, PIN, edit, cancel, the virtual queue and order history. */
export default function Student() {
  return (
    <StudentProvider>
      <Routes>
        <Route index element={<S2Home />} />
        <Route path="menu" element={<S3Menu />} />
        <Route path="review" element={<S4Review />} />
        <Route path="order" element={<S5Order />} />
        <Route path="order/edit" element={<S6Edit />} />
        <Route path="queue" element={<S7Queue />} />
        <Route path="history" element={<S8History />} />
        <Route path="history/:id" element={<S9HistoryOrder />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </StudentProvider>
  );
}
