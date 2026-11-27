/**
 * "HungerBytes" with "Bytes" in the brand orange. It is the logo, so it is
 * one image to screen readers, and (as a logotype) it is exempt from the
 * text-contrast rule (WCAG 1.4.3).
 */
export function BrandName() {
  return (
    <span role="img" aria-label="HungerBytes">
      Hunger<span className="text-brand">Bytes</span>
    </span>
  );
}
