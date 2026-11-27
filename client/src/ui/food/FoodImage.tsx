import type { MenuCategory } from "@hungerbytes/core";
import { useState } from "react";
import { FoodArt } from "./FoodArt";

/**
 * A dish's picture: the kitchen's photo when there is one, otherwise its
 * illustration. Decorative (the name is always shown next to it), so no alt text.
 */
export function FoodImage({
  id,
  name,
  category,
  imageUrl,
  className = "",
}: {
  id: string;
  name: string;
  category: MenuCategory;
  imageUrl: string | null;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <div
      className={`shrink-0 overflow-hidden rounded-[12px] ${category === "drink" ? "bg-[#EAF2F7]" : "bg-plate"} ${className}`}
    >
      {imageUrl && !broken ? (
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : (
        <FoodArt id={id} name={name} category={category} className="size-full" />
      )}
    </div>
  );
}

export const CATEGORY_LABEL: Record<MenuCategory, string> = {
  main: "Food",
  side: "Sides & extras",
  drink: "Drinks",
  takeout: "Takeout",
};
