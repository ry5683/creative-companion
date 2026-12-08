/**
 * The tour's goodbye to the sample shoot: everything on screen that belongs
 * to the sample breaks apart into little squares in your two colors, then a
 * square of the page's own color grows out from the middle and covers the
 * screen, so the page can reload fresh behind it. After the reload,
 * `playResetReveal()` shrinks that square away and the clean page shows.
 *
 * The reload is what makes the sample really gone everywhere on the page
 * (and in the installed app, which has no reload button of its own).
 */

/** Set just before the reload, so the fresh page knows to play the reveal. */
export const RESET_KEY = "cc-sample-reset";

const EASE = "cubic-bezier(.3,.7,.2,1)";

/** Breaks up everything linking to the sample shoot `id`, then covers the screen. */
export async function playSampleReset(id: string, reduced: boolean): Promise<void> {
  if (reduced) return;
  const root = document.createElement("div");
  root.className = "cc-reset";
  root.setAttribute("aria-hidden", "true");
  document.body.append(root);
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  // What shows the sample: its cards and links (Home's review button, Approved's rows).
  const shown = [...document.querySelectorAll<HTMLElement>(`a[href="/projects/${id}"]`)]
    .map((link) => link.closest<HTMLElement>("li") ?? link)
    .filter((el, i, all) => all.indexOf(el) === i && el.getBoundingClientRect().width > 0);
  const colors = ["var(--you)", "var(--comp)", "var(--ink)"];
  for (const el of shown) {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) continue;
    // A burst of squares from the card, drifting up and out as it fades.
    const count = Math.min(26, 8 + Math.round((r.width * r.height) / 4000));
    for (let i = 0; i < count; i++) {
      const size = 6 + Math.random() * 9;
      const bit = document.createElement("i");
      bit.className = "cc-reset-bit";
      Object.assign(bit.style, {
        left: `${r.left + Math.random() * r.width}px`,
        top: `${r.top + Math.random() * r.height}px`,
        width: `${size}px`,
        height: `${size}px`,
        background: colors[i % colors.length],
      });
      root.append(bit);
      const dx = (Math.random() - 0.5) * 160;
      const dy = -40 - Math.random() * 120;
      bit.animate(
        [
          { transform: "scale(.2) rotate(0deg)", opacity: 0 },
          { transform: `translate(${dx * 0.3}px, ${dy * 0.3}px) scale(1) rotate(${dx}deg)`, opacity: 1, offset: 0.25 },
          { transform: `translate(${dx}px, ${dy}px) scale(.4) rotate(${dx * 2}deg)`, opacity: 0 },
        ],
        { duration: 900 + Math.random() * 500, delay: Math.random() * 250, easing: EASE, fill: "both" },
      );
    }
    el.animate(
      [
        { opacity: 1, transform: "none", filter: "blur(0)" },
        { opacity: 0, transform: "scale(.94)", filter: "blur(6px)" },
      ],
      { duration: 650, easing: "ease-in", fill: "forwards" },
    );
  }
  await wait(shown.length ? 1300 : 200);

  // A square of the page's color grows from the middle and covers everything.
  const cover = document.createElement("div");
  cover.className = "cc-reset-cover";
  cover.innerHTML = '<span class="cc-reset-mark"><i></i><i></i><i></i></span>';
  root.append(cover);
  await cover.animate(
    [
      { clipPath: "inset(50% 50% 50% 50% round 24px)" },
      { clipPath: "inset(0% 0% 0% 0% round 0px)" },
    ],
    { duration: 650, easing: EASE, fill: "forwards" },
  ).finished;
  await wait(350);
}

/** After the reload: the cover from playSampleReset() shrinks away, showing the fresh page. */
export async function playResetReveal(reduced: boolean): Promise<void> {
  if (reduced) return;
  const root = document.createElement("div");
  root.className = "cc-reset";
  root.setAttribute("aria-hidden", "true");
  const cover = document.createElement("div");
  cover.className = "cc-reset-cover";
  cover.innerHTML = '<span class="cc-reset-mark"><i></i><i></i><i></i></span>';
  root.append(cover);
  document.body.append(root);
  await new Promise((resolve) => setTimeout(resolve, 250));
  await cover.animate(
    [
      { clipPath: "inset(0% 0% 0% 0% round 0px)" },
      { clipPath: "inset(50% 50% 50% 50% round 24px)" },
    ],
    { duration: 700, easing: EASE, fill: "forwards" },
  ).finished;
  root.remove();
}
