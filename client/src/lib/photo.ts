import { MAX_PHOTO_BYTES } from "@hungerbytes/core";
import { ApiError } from "./api";

const SIDE = 640;

/**
 * Turn a camera photo into a small square JPEG for the menu: cropped to the
 * centre, 640 × 640, and under the server's size limit. Phone photos are
 * several MB; this makes them about 60–120 KB.
 */
async function shrinkPhoto(file: File): Promise<Blob> {
  // createImageBitmap applies the photo's rotation (EXIF), so it isn't sideways.
  const bitmap = await createImageBitmap(file);
  const crop = Math.min(bitmap.width, bitmap.height);
  const side = Math.min(SIDE, crop);
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no_canvas");
  ctx.drawImage(
    bitmap,
    (bitmap.width - crop) / 2,
    (bitmap.height - crop) / 2,
    crop,
    crop,
    0,
    0,
    side,
    side,
  );
  bitmap.close();

  for (const quality of [0.82, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
  }
  throw new Error("photo_too_big");
}

/**
 * Add a dish with its photo, in one request: the dish only reaches students'
 * menus together with its picture. Throws an ApiError if the server refuses it.
 */
export async function addDishWithPhoto<T>(
  dish: Record<string, string | number | boolean>,
  file: File,
  path: string,
): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(dish)) form.set(k, String(v));
  form.set("photo", await shrinkPhoto(file), "dish.jpg");
  // No content-type header: the browser sets the multipart boundary itself.
  const res = await fetch(`/api${path}`, {
    method: "POST",
    credentials: "same-origin",
    body: form,
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, typeof body.error === "string" ? body.error : "error", body);
  }
  return body as T;
}

/** Send a dish photo to the kitchen's or the admin's route. Returns its updated list. */
export async function uploadPhoto<T>(path: string, file: File): Promise<T> {
  const body = await shrinkPhoto(file);
  const res = await fetch(`/api${path}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "image/jpeg" },
    body,
  });
  if (!res.ok) throw new Error(`upload_failed_${res.status}`);
  return (await res.json()) as T;
}
