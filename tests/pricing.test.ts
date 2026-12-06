import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pricing } from "@/components/landing/Pricing";
import { PLANS } from "@/lib/plans";

/** The landing page's plans read their prices from lib/plans.ts, so the page and the app never disagree. */
describe("the landing page's pricing", () => {
  it("shows every plan with its monthly and yearly price, and asks for early access while sign-ups are closed", () => {
    const html = renderToStaticMarkup(createElement(Pricing));
    for (const plan of Object.values(PLANS)) {
      expect(html).toContain(`>${plan.name}<`);
      if (plan.price.month > 0) {
        expect(html).toContain("$" + plan.price.month);
        expect(html).toContain("Billed $" + plan.price.year + " yearly");
      }
    }
    expect(html.match(/Request early access/g)).toHaveLength(3);
    expect(html).toContain("14 days of Studio");
  });
});
