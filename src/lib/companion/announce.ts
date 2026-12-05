/**
 * Reads a line out to screen readers right away, for moments that stop
 * what you were doing (like an approval held back by a typo). The
 * companion's bubble and card are seen, not heard, so this says it too.
 */
let region: HTMLElement | null = null;

export function announceNow(text: string): void {
  if (typeof document === "undefined") return;
  if (!region || !region.isConnected) {
    region = document.createElement("div");
    region.setAttribute("role", "alert");
    region.className = "sr-only";
    document.body.appendChild(region);
  }
  const el = region;
  // Cleared first so the same line, said twice, is read twice.
  el.textContent = "";
  window.setTimeout(() => {
    el.textContent = text;
  }, 50);
}
