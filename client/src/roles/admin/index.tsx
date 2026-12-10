import { useEffect } from "react";
import { NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { StaffBar } from "../../ui/StaffBar";
import { A1Export } from "./A1Export";
import { A1Menu } from "./A1Menu";
import { A1People } from "./A1People";
import { A1Settings } from "./A1Settings";

/**
 * The admin's sections, most used first. Each has its own address, so Back,
 * a reload or a bookmark keeps the admin where they were.
 */
const SECTIONS = [
  { to: "/admin", label: "People", hint: "Accounts, top-ups" },
  { to: "/admin/menu", label: "Menu", hint: "Dishes, prices" },
  { to: "/admin/queue", label: "Queue settings", hint: "Come now, holds" },
  { to: "/admin/timing", label: "Timing log", hint: "CSV export" },
] as const;

/**
 * A1 · Admin. One section at a time, chosen from a row of tabs that stays at
 * the top while scrolling, instead of one long page: People, Menu, Queue
 * settings, Timing log.
 */
export default function Admin() {
  const { pathname } = useLocation();
  // A new section starts at its top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <main className="screen-tablet">
      <StaffBar title="Admin" />
      <nav
        aria-label="Admin sections"
        className="sticky top-0 z-30 -mx-9 bg-app/95 px-9 py-2 backdrop-blur-sm"
      >
        <ul className="grid grid-cols-2 gap-1 rounded-card border-[1.5px] border-line bg-surface p-1 sm:grid-cols-4">
          {SECTIONS.map((s) => (
            <li key={s.to}>
              <NavLink
                to={s.to}
                end
                className={({ isActive }) =>
                  `flex min-h-11 flex-col justify-center rounded-button px-3 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info ${
                    isActive ? "bg-ink text-on-dark" : "text-ink hover:bg-ink/5"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="text-body font-bold">{s.label}</span>
                    <span
                      className={`hidden truncate text-caption sm:block ${isActive ? "text-on-dark/80" : "text-muted"}`}
                    >
                      {s.hint}
                    </span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Routes>
        <Route index element={<A1People />} />
        <Route path="menu" element={<A1Menu />} />
        <Route path="queue" element={<A1Settings />} />
        <Route path="timing" element={<A1Export />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </main>
  );
}
