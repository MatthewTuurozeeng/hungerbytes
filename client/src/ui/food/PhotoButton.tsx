import type { MenuCategory } from "@hungerbytes/core";
import { useState } from "react";
import { FoodImage } from "./FoodImage";

/**
 * The dish's picture, which opens the camera or the photo library. The photo is
 * cropped square and made small on the device before it is sent.
 */
export function PhotoButton({
  item,
  onPhoto,
}: {
  item: { id: string; name: string; category: MenuCategory; imageUrl: string | null };
  onPhoto(file: File): Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <label
      className={`relative cursor-pointer rounded-[12px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-info ${busy ? "opacity-60" : ""}`}
      title={`Photo of ${item.name}`}
    >
      <FoodImage
        id={item.id}
        name={item.name}
        category={item.category}
        imageUrl={item.imageUrl}
        className="size-12"
      />
      <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-ink text-[11px] text-on-dark">
        {busy ? (
          "…"
        ) : (
          <svg
            viewBox="0 0 24 24"
            className="size-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            aria-hidden
          >
            <path d="M4 8h3l2-3h6l2 3h3v11H4Z" strokeLinejoin="round" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        )}
      </span>
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label={`Change the photo of ${item.name}`}
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          await onPhoto(file);
          setBusy(false);
        }}
      />
    </label>
  );
}
