/**
 * Which element scrolls the page.
 *
 * On computers it's the window, as usual. On phones (760px and narrower) the
 * page scrolls inside <body> instead (see "Phones: the page scrolls inside
 * the app" in globals.css). That keeps Safari's toolbar from shrinking and
 * growing as you scroll, which used to slide the bottom bar and your square
 * up and down with it. Anything that reads or sets the page's scroll goes
 * through here, so it works either way.
 */

/** The element whose scrollTop is the page's scroll position. */
export function pageScroller(): HTMLElement {
  const body = document.body;
  if (body) {
    const own = getComputedStyle(body).overflowY;
    if (own === "auto" || own === "scroll") return body;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** How far down the page is scrolled, in px. */
export function pageScrollY(): number {
  return pageScroller().scrollTop;
}

/** How far the page can scroll at most. */
export function pageMaxScroll(): number {
  const el = pageScroller();
  return Math.max(0, el.scrollHeight - el.clientHeight);
}

export function scrollPageTo(options: ScrollToOptions): void {
  pageScroller().scrollTo(options);
}

export function scrollPageBy(options: ScrollToOptions): void {
  pageScroller().scrollBy(options);
}

/**
 * Calls `fn` whenever the page scrolls (not a list or sheet inside it).
 * Listens in the capture phase, because a scrolling <body> doesn't send its
 * scroll event on to the window.
 */
export function onPageScroll(fn: () => void): () => void {
  const listener = (event: Event) => {
    const target = event.target;
    if (target === document || target === document.documentElement || target === document.body) fn();
  };
  window.addEventListener("scroll", listener, { capture: true, passive: true });
  return () => window.removeEventListener("scroll", listener, { capture: true });
}
