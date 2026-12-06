import { PLAN_IDS, PLANS, TRIAL_DAYS, monthsFreeYearly } from "@/lib/plans";

/**
 * The landing page's plans: Free, Creator and Studio side by side, read
 * from src/lib/plans.ts so the prices here always match the app.
 *
 * Monthly / Yearly is two radio buttons and a CSS rule (landing.css,
 * `.cc-land-pricing:has(...)`), so the page stays static with no script.
 * While sign-ups are invite-only, every plan's button asks for early access.
 */
export function Pricing() {
  return (
    <div className="cc-land-pricing">
      <fieldset className="cc-land-billing">
        <legend className="sr-only">Billing</legend>
        <input type="radio" name="cc-billing" id="cc-bill-month" value="month" />
        <label htmlFor="cc-bill-month">Monthly</label>
        <input type="radio" name="cc-billing" id="cc-bill-year" value="year" defaultChecked />
        <label htmlFor="cc-bill-year">Yearly, 2 months free</label>
      </fieldset>
      <div className="cc-land-plans">
        {PLAN_IDS.map((id) => {
          const plan = PLANS[id];
          const { month, year } = plan.price;
          return (
            <article key={id} className="cc-card cc-land-plan" data-plan={id}>
              <h3>{plan.name}</h3>
              <p className="cc-land-plan-tag">{plan.tagline}</p>
              {month === 0 ? (
                <p className="cc-land-price">
                  <b>$0</b> <span>forever</span>
                </p>
              ) : (
                <>
                  <p className="cc-land-price cc-land-yearly">
                    <b>${Math.round(year / 12)}</b>
                    <span>/mo</span>
                  </p>
                  <p className="cc-land-price cc-land-monthly">
                    <b>${month}</b>
                    <span>/mo</span>
                  </p>
                </>
              )}
              <p className="cc-land-billed">
                {month === 0 ? (
                  "No card needed"
                ) : (
                  <>
                    <span className="cc-land-yearly">
                      Billed ${year} yearly, {monthsFreeYearly(id)} months free
                    </span>
                    <span className="cc-land-monthly">Billed monthly, cancel any time</span>
                  </>
                )}
              </p>
              <ul>
                {plan.highlights.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <a href="#early-access" className={`cc-b ${id === "creator" ? "cc-b-pri" : ""}`}>
                Request early access
              </a>
            </article>
          );
        })}
      </div>
      <p className="cc-land-p cc-land-plans-note">
        Every new account starts with {TRIAL_DAYS} days of Studio, no card needed. After that you choose, and you keep
        everything you made. Studio&apos;s unlimited shoots have a fair-use cap of {PLANS.studio.shootsPerMonth} a month.
      </p>
    </div>
  );
}
