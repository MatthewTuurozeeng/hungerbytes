import { MENU_CATEGORIES, type MenuTodayItem } from "@hungerbytes/core";
import type { ReactNode } from "react";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";

/** The menu in sections (Food, Sides & extras, Drinks), each a list of rows. S2, S3 and S6. */
export function MenuSections({
  items,
  row,
  level = 2,
}: {
  items: MenuTodayItem[];
  row(item: MenuTodayItem): ReactNode;
  /** 3 when the sections sit under another heading (S2's "Today's menu"). */
  level?: 2 | 3;
}) {
  const H = level === 3 ? "h3" : "h2";
  return (
    <>
      {MENU_CATEGORIES.map((category) => {
        const inSection = items.filter((i) => i.category === category);
        if (inSection.length === 0) return null;
        return (
          <section
            key={category}
            aria-labelledby={`menu-${category}`}
            className="flex flex-col gap-3"
          >
            <H id={`menu-${category}`} className="pt-2 font-display text-bar font-bold">
              {CATEGORY_LABEL[category]}
            </H>
            <ul className="flex flex-col gap-3" aria-label={CATEGORY_LABEL[category]}>
              {inSection.map((item) => (
                <li key={item.id}>{row(item)}</li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
