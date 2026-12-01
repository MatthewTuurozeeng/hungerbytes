import {
  MENU_CATEGORIES,
  searchDishes,
  type MenuCategory,
  type MenuTodayItem,
} from "@hungerbytes/core";
import { useId, useRef, useState, type ReactNode } from "react";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";
import { MenuSections } from "./MenuSections";

/**
 * The menu to order from (S3, S6): a search box and a button for each section,
 * kept in view while scrolling. Two ways to find a dish, one at a time: typing
 * looks through the whole menu, and picking a section ends the search, so a
 * dish is never hidden by a choice made earlier. Dishes keep their places as
 * stock changes, so nothing moves under a thumb.
 */
export function MenuBrowser({
  items,
  row,
}: {
  items: MenuTodayItem[];
  row(item: MenuTodayItem): ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<MenuCategory | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const sections = MENU_CATEGORIES.filter((c) => items.some((i) => i.category === c));
  // A section whose last dish is taken off the menu is no longer a choice.
  const section = picked && sections.includes(picked) ? picked : null;
  const searching = query.trim() !== "";
  const { found, close } = searchDishes(items, query);
  const shown = searching ? found : section ? items.filter((i) => i.category === section) : items;

  /** The list is shorter now: start it from the top, not from halfway down the old one. */
  function backToTop() {
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView();
  }
  function search(text: string) {
    setQuery(text);
    setPicked(null);
    backToTop();
  }
  function pick(c: MenuCategory | null) {
    setQuery("");
    setPicked(c);
    backToTop();
  }

  if (items.length === 0) return null;
  return (
    <>
      <div ref={top} aria-hidden />
      <div className="sticky top-0 z-10 -mx-5 flex flex-col gap-2 border-b border-line bg-app px-5 py-2">
        <form
          role="search"
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            input.current?.blur(); // puts the phone's keyboard away
          }}
        >
          <label htmlFor={id} className="sr-only">
            Search the menu
          </label>
          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            aria-hidden
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
          {/* 16px, or iPhones zoom the page in when it is tapped. */}
          <input
            ref={input}
            id={id}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={query}
            maxLength={40}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              search("");
            }}
            placeholder="Search the menu"
            className="h-11 w-full rounded-button border-[1.5px] border-line-strong bg-surface pr-12 pl-10 text-[16px] placeholder:text-muted focus-visible:outline-2 focus-visible:outline-info [&::-webkit-search-cancel-button]:hidden"
          />
          {query !== "" && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                search("");
                input.current?.focus();
              }}
              className="absolute top-0 right-0 grid size-11 place-items-center rounded-button text-bar font-bold text-muted focus-visible:outline-2 focus-visible:outline-info"
            >
              ×
            </button>
          )}
        </form>
        <div
          role="group"
          aria-label="Menu sections"
          className="-mx-5 flex gap-1 overflow-x-auto px-5 py-0.5 [scrollbar-width:none]"
        >
          {[null, ...sections].map((c) => {
            const on = !searching && section === c;
            return (
              <button
                key={c ?? "all"}
                type="button"
                aria-pressed={on}
                onClick={() => pick(c)}
                className={`min-h-11 min-w-11 shrink-0 rounded-button border-[1.5px] px-2.5 text-caption font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-info ${
                  on ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
                }`}
              >
                {c ? CATEGORY_LABEL[c] : "All"}
              </button>
            );
          })}
        </div>
      </div>

      {searching && (
        <p role="status" className="text-caption text-muted">
          {found.length === 0
            ? `Nothing on today's menu matches "${query.trim()}".`
            : close
              ? `No exact match for "${query.trim()}". Closest on the menu:`
              : `${found.length} ${found.length === 1 ? "match" : "matches"} for "${query.trim()}"`}
        </p>
      )}
      {searching && found.length === 0 && (
        <button
          type="button"
          onClick={() => search("")}
          className="min-h-11 self-start text-body font-semibold text-info underline focus-visible:outline-2 focus-visible:outline-info"
        >
          Show the whole menu
        </button>
      )}
      <MenuSections items={shown} row={row} />
    </>
  );
}
