import { MENU_CATEGORIES, type MenuTodayItem } from "@hungerbytes/core";
import type { ReactNode } from "react";
import { CATEGORY_LABEL } from "../../ui/food/FoodImage";

/** The menu in sections (Food, Sides & extras, Drinks), each a list of rows. S3 and S6. */
export function MenuSections({
  items,
  row,
}: {
  items: MenuTodayItem[];
  row(item: MenuTodayItem): ReactNode;
}) {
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
            <h2 id={`menu-${category}`} className="pt-2 font-display text-bar font-bold">
              {CATEGORY_LABEL[category]}
            </h2>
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
