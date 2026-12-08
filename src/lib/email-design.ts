/**
 * The look of every email Creative Companion sends, matched to the sign-in
 * screen: the cream ground, one rounded card with the mark at its top, the
 * Bricolage headline, a muted tagline and the full-width companion button.
 *
 * Two kinds of email use it:
 * - The sign-in emails, which Supabase sends. They are Go templates
 *   (`{{ .TokenHash }}` and friends) built here, written to
 *   docs/email-templates/ and sent to Supabase by
 *   `node scripts/email-templates.mjs` (see docs/email-templates/README.md).
 * - The emails the app sends itself through Resend (testers' feedback and
 *   server error alerts, see lib/email.ts).
 *
 * Built for mail apps, not browsers: tables for layout, every style inline,
 * the mark as a PNG (Gmail and Outlook show no SVG) with its name as alt
 * text, web fonts only where the mail app loads them (Apple Mail, iOS Mail)
 * with system fonts elsewhere, and a dark version for mail apps that honor
 * prefers-color-scheme.
 *
 * No HTML comments, so no Outlook conditional comments: Supabase runs its
 * templates through Go's html/template, which removes them. Outlook for
 * Windows shows the card full width as a result, which still reads well.
 *
 * Self-contained (no imports) so the script can load it with plain Node.
 */

/** The app's light and dark tokens (globals.css), as plain hex for mail apps. */
export const EMAIL_COLORS = {
  light: {
    ground: "#f4f1ea",
    surface: "#fffdf8",
    line: "#ddd8cd",
    ink: "#191816",
    muted: "#6a675f",
    // --comp-strong: white text on it passes 4.6:1. The top of the button is
    // lightened as the app's .cc-b-go gradient is.
    button: "#12827a",
    buttonTop: "#419b95",
    onButton: "#ffffff",
  },
  dark: {
    ground: "#121210",
    surface: "#1b1a18",
    line: "#33312c",
    ink: "#f3f0e8",
    muted: "#a6a299",
    button: "#2bb8ac",
    buttonTop: "#55c6bd",
    onButton: "#0d1f1d",
  },
} as const;

const L = EMAIL_COLORS.light;
const D = EMAIL_COLORS.dark;

const SANS = "'Instrument Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const DISPLAY = "'Bricolage Grotesque','Instrument Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace";

/** Where the mark and the fonts are served from, under the site's address. */
export const EMAIL_ASSETS = {
  mark: "/email/mark.png",
  markDark: "/email/mark-dark.png",
  display: "/email/fonts/bricolage-grotesque-700.woff2",
  sans: "/email/fonts/instrument-sans.woff2",
} as const;

/** The mark is drawn at 3x for sharp screens. */
export const MARK_SIZE = 56;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * A part of the card, below the headline. Text is HTML already: escape
 * anything that came from a person before passing it in.
 */
export type EmailBlock =
  | { kind: "text"; html: string }
  | { kind: "button"; label: string; href: string }
  /**
   * A code to type in. It is one unbroken run of digits that a tap or a
   * double-click selects whole (mail apps strip scripts, so the email itself
   * can't have a working Copy button). `copyHref`, when given, adds a link to
   * a page on the site that does have one (app/sign-in/code).
   */
  | { kind: "code"; label: string; code: string; copyHref?: string }
  | { kind: "panel"; html: string }
  /** A picture across the card, such as the first photo of a post. `src` must be an https link; `alt` is escaped here. */
  | { kind: "image"; src: string; alt: string }
  | { kind: "fallback"; href: string };

export interface EmailContent {
  /** The browser-tab title and the screen reader's name for the email. */
  title: string;
  /** The line a mail app shows beside the subject in the inbox. */
  preheader: string;
  heading: string;
  /** The muted line under the heading, as on the sign-in screen. */
  tagline?: string;
  blocks: EmailBlock[];
  /** Under the card: why this email came. HTML. */
  footnote: string;
  /**
   * The site's address with no trailing slash, for the mark, the fonts and
   * the privacy link: `{{ .SiteURL }}` in a Supabase template. Without it the
   * mark and links are left out and the email still reads well.
   */
  site?: string;
}

const block = (b: EmailBlock): string => {
  switch (b.kind) {
    case "text":
      return `<tr><td class="cc-muted" style="padding:0 0 18px;font:15px/1.55 ${SANS};color:${L.muted}">${b.html}</td></tr>`;
    case "panel":
      return (
        `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">` +
        `<tr><td class="cc-ground cc-line cc-ink" bgcolor="${L.ground}" style="background:${L.ground};border:1px solid ${L.line};border-radius:14px;padding:14px 16px;font:14.5px/1.5 ${SANS};color:${L.ink}">${b.html}</td></tr></table></td></tr>`
      );
    case "image":
      return (
        `<tr><td style="padding:0 0 18px"><img src="${escapeHtml(b.src)}" width="376" alt="${escapeHtml(b.alt)}" ` +
        `style="display:block;width:100%;max-width:376px;height:auto;border:0;border-radius:14px;outline:none;text-decoration:none"></td></tr>`
      );
    case "code":
      return (
        `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">` +
        `<tr><td class="cc-ground cc-line cc-muted" bgcolor="${L.ground}" style="background:${L.ground};border:1px solid ${L.line};border-radius:14px;padding:14px 16px;font:14px/1.45 ${SANS};color:${L.muted}">${b.label}` +
        // user-select:all makes one tap select the whole code where the mail app allows it; nowrap keeps it one word.
        `<div class="cc-ink" style="margin-top:6px;font:600 30px/1.2 ${MONO};letter-spacing:4px;white-space:nowrap;-webkit-user-select:all;user-select:all;color:${L.ink}">${b.code}</div>` +
        (b.copyHref
          ? `<a class="cc-ink" href="${b.copyHref}" target="_blank" style="display:inline-block;margin-top:8px;padding:4px 0;font:600 14px/1.3 ${SANS};color:${L.ink};text-decoration:underline">Copy the code</a>`
          : "") +
        `</td></tr></table></td></tr>`
      );
    case "button":
      // A table cell carries the color so Outlook for Windows, which ignores
      // padding and gradients on links, still shows a solid button. The small
      // square before the label is the app button's.
      return (
        `<tr><td style="padding:4px 0 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate">` +
        `<tr><td class="cc-btn" align="center" bgcolor="${L.button}" style="background-color:${L.button};background-image:linear-gradient(180deg,${L.buttonTop},${L.button} 70%);border-radius:13px;mso-padding-alt:14px 18px">` +
        `<a class="cc-btn-a" href="${b.href}" target="_blank" style="display:block;padding:15px 18px;font:600 16px/1.2 ${SANS};color:${L.onButton};text-decoration:none;border-radius:13px">` +
        `<span class="cc-btn-sq" style="display:inline-block;width:9px;height:9px;border-radius:2.5px;background:${L.onButton};vertical-align:middle;margin-top:-2px;mso-hide:all">&#8203;</span>&nbsp;&nbsp;${b.label}</a>` +
        `</td></tr></table></td></tr>`
      );
    case "fallback":
      return (
        `<tr><td class="cc-muted" style="padding:0;font:13px/1.5 ${SANS};color:${L.muted}">Button not working? Copy this link into your browser:<br>` +
        `<a class="cc-ink" href="${b.href}" target="_blank" style="word-break:break-all;color:${L.ink};text-decoration:underline">${b.href}</a></td></tr>`
      );
  }
};

/** Dark mode for mail apps that honor it (Apple Mail, iOS Mail, Outlook for Mac, Outlook.com via [data-ogsc]). */
function darkCss(): string {
  const rules = [
    `.cc-body,.cc-ground{background:${D.ground}!important}`,
    `.cc-card{background:${D.surface}!important;border-color:${D.line}!important}`,
    `.cc-line{border-color:${D.line}!important}`,
    `.cc-ink{color:${D.ink}!important}`,
    `.cc-muted{color:${D.muted}!important}`,
    `.cc-btn{background:${D.button}!important;background-image:linear-gradient(180deg,${D.buttonTop},${D.button} 70%)!important}`,
    `.cc-btn-a{color:${D.onButton}!important}`,
    `.cc-btn-sq{background:${D.onButton}!important}`,
    `.cc-mark-l{display:none!important}`,
    `.cc-mark-d{display:block!important;max-height:none!important;overflow:visible!important}`,
  ];
  const ogsc = rules.map((r) => `[data-ogsc] ${r.replace(/,/g, ",[data-ogsc] ")}`);
  return `@media (prefers-color-scheme:dark){${rules.join("")}}${ogsc.join("")}`;
}

function head(c: EmailContent): string {
  // Inside @media so Outlook for Windows, which ignores @media, never sees a
  // web font: when it does, it shows every line in Times.
  const fonts = c.site
    ? `@media screen{@font-face{font-family:'Bricolage Grotesque';font-style:normal;font-weight:700;src:url(${c.site}${EMAIL_ASSETS.display}) format('woff2')}` +
      `@font-face{font-family:'Instrument Sans';font-style:normal;font-weight:400 700;src:url(${c.site}${EMAIL_ASSETS.sans}) format('woff2')}}`
    : "";
  return (
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">` +
    `<title>${c.title}</title>` +
    `<style>${fonts}:root{color-scheme:light dark;supported-color-schemes:light dark}` +
    `body{margin:0;padding:0}a{color:inherit}` +
    `@media (max-width:520px){.cc-card{padding:24px 20px!important}.cc-h1{font-size:25px!important}}${darkCss()}</style>` +
    `</head>`
  );
}

function mark(site: string): string {
  const img = (src: string, cls: string, hidden: boolean) =>
    `<img class="${cls}" src="${site}${src}" width="${MARK_SIZE}" height="${MARK_SIZE}" alt="Creative Companion" ` +
    `style="display:${hidden ? "none" : "block"};width:${MARK_SIZE}px;height:${MARK_SIZE}px;border:0;outline:none;text-decoration:none${hidden ? ";max-height:0;overflow:hidden;mso-hide:all" : ""}">`;
  return `<tr><td style="padding:0 0 16px">${img(EMAIL_ASSETS.mark, "cc-mark-l", false)}${img(EMAIL_ASSETS.markDark, "cc-mark-d", true)}</td></tr>`;
}

/** A whole email: the card on the ground, as the sign-in screen. */
export function renderEmail(c: EmailContent): string {
  const tagline = c.tagline
    ? `<tr><td class="cc-muted" style="padding:0 0 10px;font:16px/1.45 ${SANS};color:${L.muted}">${c.tagline}</td></tr>`
    : "";
  const privacy = c.site
    ? `<a class="cc-muted" href="${c.site}/privacy" target="_blank" style="color:${L.muted};text-decoration:underline">How your data is handled</a> · `
    : "";
  return (
    `<!DOCTYPE html>\n<html lang="en" xmlns="http://www.w3.org/1999/xhtml">${head(c)}\n` +
    `<body class="cc-body" style="margin:0;padding:0;background:${L.ground};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">\n` +
    `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${L.ground}">${c.preheader}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>\n` +
    `<table class="cc-ground" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${L.ground}" style="background:${L.ground};border-collapse:collapse"><tr><td align="center" style="padding:40px 16px 36px">\n` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:440px;border-collapse:separate">\n` +
    `<tr><td class="cc-card" bgcolor="${L.surface}" style="background:${L.surface};border:1px solid ${L.line};border-radius:22px;padding:32px 32px 30px">\n` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">\n` +
    (c.site ? mark(c.site) : "") +
    `\n<tr><td class="cc-ink cc-h1" style="padding:0 0 6px;font:700 28px/1.12 ${DISPLAY};letter-spacing:-0.5px;color:${L.ink}"><h1 style="margin:0;font:inherit;letter-spacing:inherit;color:inherit">${c.heading}</h1></td></tr>\n` +
    tagline +
    `\n<tr><td style="padding:0 0 8px;font-size:0;line-height:0">&nbsp;</td></tr>\n` +
    c.blocks.map(block).join("\n") +
    `\n</table></td></tr>\n` +
    `<tr><td class="cc-muted" align="center" style="padding:20px 12px 0;font:12.5px/1.55 ${SANS};color:${L.muted}">${c.footnote}</td></tr>\n` +
    `<tr><td class="cc-muted" align="center" style="padding:12px 12px 0;font:12.5px/1.55 ${SANS};color:${L.muted}">${privacy}Creative Companion</td></tr>\n` +
    `</table>\n</td></tr></table>\n</body></html>\n`
  );
}

/* The sign-in emails, as Supabase templates. ---------------------------- */

/** One Supabase email: where it goes in the dashboard and the API, and what it says. */
export interface AuthTemplate {
  /** The file in docs/email-templates/. */
  file: string;
  /** Its name under Authentication > Email Templates. */
  dashboardName: string;
  /** The Management API's name for it (mailer_subjects_<key>, mailer_templates_<key>_content). */
  apiKey: string;
  subject: string;
  /** When Supabase sends it to this app's users. */
  sentWhen: string;
  html: string;
}

const SITE = "{{ .SiteURL }}";
/** The token_hash link style works in any browser, not only the one that asked. /auth/confirm accepts these types. */
export const confirmLink = (type: "email" | "invite" | "recovery" | "email_change") =>
  `${SITE}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}`;

/**
 * The magic-link email's "Copy the code" link: a page with a real Copy
 * button (app/sign-in/code). The code and address go after the #, so they
 * never reach the server or its logs (lib/signInCode readCodeLink).
 */
export const copyCodeLink = `${SITE}/sign-in/code#c={{ .Token }}&e={{ .Email }}`;

/** Bold, in the ink color, inside muted text. */
const strong = (html: string) => `<strong class="cc-ink" style="color:${L.ink}">${html}</strong>`;

const IGNORE = "If you didn't ask for this, you can ignore this email. Nobody can get in without the link.";
const TAG = "Right beside you, every shoot.";

function auth(t: Omit<AuthTemplate, "html"> & { content: Omit<EmailContent, "site" | "title"> }): AuthTemplate {
  const { content, ...rest } = t;
  return { ...rest, html: renderEmail({ ...content, title: t.subject, site: SITE }) };
}

export const AUTH_TEMPLATES: AuthTemplate[] = [
  auth({
    file: "magic-link.html",
    dashboardName: "Magic Link",
    apiKey: "magic_link",
    subject: "Your Creative Companion sign-in link",
    sentWhen: "Every sign-in from the sign-in screen and the Lightroom plugin.",
    content: {
      preheader: "Tap to sign in. The link works once and expires in an hour.",
      heading: "Sign in to Creative Companion",
      tagline: TAG,
      blocks: [
        { kind: "text", html: "Tap the button to sign in. The link works once and expires in an hour, and you can open it on any device, such as your phone." },
        { kind: "button", label: "Sign in", href: confirmLink("email") },
        {
          kind: "code",
          label: "Using the installed app or the Lightroom plugin? Enter this code:",
          code: "{{ .Token }}",
          copyHref: copyCodeLink,
        },
        { kind: "fallback", href: confirmLink("email") },
      ],
      footnote: IGNORE,
    },
  }),
  auth({
    file: "invite.html",
    dashboardName: "Invite user",
    apiKey: "invite",
    subject: "You're invited to Creative Companion",
    sentWhen: "When you invite someone from the Supabase dashboard (Authentication > Users > Invite user).",
    content: {
      preheader: "An account is ready for you while Creative Companion is in trial.",
      heading: "You're invited to Creative Companion",
      tagline: TAG,
      blocks: [
        {
          kind: "text",
          html: "An account is ready for you while Creative Companion is in trial. Your companion turns each shoot you export from Lightroom or Resolve into posts that sound like you, ready to review in a couple of minutes.",
        },
        { kind: "button", label: "Accept the invite", href: confirmLink("invite") },
        { kind: "fallback", href: confirmLink("invite") },
      ],
      footnote: "The link works once. If you weren't expecting this, you can ignore this email.",
    },
  }),
  auth({
    file: "confirm-signup.html",
    dashboardName: "Confirm signup",
    apiKey: "confirmation",
    subject: "Confirm your email for Creative Companion",
    sentWhen: "Only if sign-ups are ever opened: accounts are invite-only now, so this is not sent.",
    content: {
      preheader: "One tap to confirm your email and sign in.",
      heading: "Confirm your email",
      tagline: TAG,
      blocks: [
        { kind: "text", html: "Tap the button to confirm this is your email. You'll be signed in right away. The link works once." },
        { kind: "button", label: "Confirm my email", href: confirmLink("email") },
        { kind: "fallback", href: confirmLink("email") },
      ],
      footnote: "If you didn't sign up, you can ignore this email.",
    },
  }),
  auth({
    file: "change-email.html",
    dashboardName: "Change Email Address",
    apiKey: "email_change",
    subject: "Confirm your new email for Creative Companion",
    sentWhen: "When an account's email address is changed.",
    content: {
      preheader: "Confirm the change to your sign-in email.",
      heading: "Confirm your new email",
      tagline: TAG,
      blocks: [
        { kind: "text", html: `Tap the button to change the email you sign in with from ${strong("{{ .Email }}")} to ${strong("{{ .NewEmail }}")}. The link works once.` },
        { kind: "button", label: "Confirm the change", href: confirmLink("email_change") },
        { kind: "fallback", href: confirmLink("email_change") },
      ],
      footnote: "If you didn't ask for this, you can ignore this email and your email stays the same.",
    },
  }),
  auth({
    file: "reset-password.html",
    dashboardName: "Reset Password",
    apiKey: "recovery",
    subject: "Your Creative Companion sign-in link",
    sentWhen: "Only on a password reset. Creative Companion has no passwords, so this signs you in instead.",
    content: {
      preheader: "There's no password to reset: tap to sign in instead.",
      heading: "Sign in to Creative Companion",
      tagline: TAG,
      blocks: [
        { kind: "text", html: "Creative Companion doesn't use passwords, so there's nothing to reset. Tap the button to sign in instead. The link works once." },
        { kind: "button", label: "Sign in", href: confirmLink("recovery") },
        { kind: "fallback", href: confirmLink("recovery") },
      ],
      footnote: IGNORE,
    },
  }),
  auth({
    file: "reauthentication.html",
    dashboardName: "Reauthentication",
    apiKey: "reauthentication",
    subject: "Your Creative Companion code",
    sentWhen: "When an account change asks you to confirm it's you.",
    content: {
      preheader: "Your code to confirm it's you.",
      heading: "Confirm it's you",
      tagline: TAG,
      blocks: [
        { kind: "text", html: "Enter this code in Creative Companion to confirm the change." },
        { kind: "code", label: "Your code:", code: "{{ .Token }}" },
      ],
      footnote: "If you didn't ask for a code, you can ignore this email.",
    },
  }),
];

/* Emails the app sends itself. ------------------------------------------ */

/**
 * Plain text, typed by a person or written by the app, as an email in the
 * app's look. Every character is escaped; blank lines start a new paragraph.
 */
export function plainTextEmail({ subject, text, site }: { subject: string; text: string; site?: string }): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => escapeHtml(p).replace(/\n/g, "<br>"));
  // Cut before escaping, so an entity is never split.
  const first = text.trim().replace(/\s+/g, " ");
  return renderEmail({
    title: escapeHtml(subject),
    preheader: escapeHtml(first.length > 120 ? `${first.slice(0, 117)}…` : first),
    heading: escapeHtml(subject),
    blocks: paragraphs.map((html, i) =>
      i === 0 ? { kind: "panel" as const, html } : { kind: "text" as const, html },
    ),
    footnote: "Sent by Creative Companion to its founder.",
    site: site?.replace(/\/+$/, ""),
  });
}
