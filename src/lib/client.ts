/** Browser-side helpers: calling the API and preparing photos for upload. */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "NETWORK", "Could not reach the app server. Is it still running?");
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // handled below
  }
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    // Hosted: the session ended (signed out elsewhere, expired). Go sign in again.
    const ended = error?.code === "SIGN_IN_REQUIRED" || error?.code === "SIGNED_OUT_IDLE";
    if (response.status === 401 && ended && window.location.pathname !== "/sign-in") {
      // A full page load on purpose, so nothing from the ended session stays in memory.
      window.location.href = error?.code === "SIGNED_OUT_IDLE" ? "/sign-in?reason=idle" : "/sign-in";
    }
    throw new ApiError(
      response.status,
      error?.code ?? "UNKNOWN",
      error?.message ?? `The request failed (${response.status}).`,
    );
  }
  return body as T;
}

export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/**
 * Shrinks a photo in the browser before upload and re-encodes it as JPEG.
 * Re-encoding through a canvas also drops embedded metadata such as GPS
 * location and camera serial numbers.
 */
export async function resizeImage(file: Blob, maxEdge = 1568, quality = 0.85): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot resize images.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare that photo."))),
      "image/jpeg",
      quality,
    );
  });
}

export async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
}

export function downloadText(fileName: string, value: string): void {
  const url = URL.createObjectURL(new Blob([value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
