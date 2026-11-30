/**
 * The blog post's text (light Markdown: ## headings, - lists, **bold**,
 * *italic*) as blocks for the preview, and as HTML for pasting into a
 * website editor with its formatting. Pure: used by the browser and tests.
 */

export type BlogBlock = { type: "h2" | "h3" | "p"; text: string } | { type: "ul"; items: string[] };

export function blogBlocks(body: string): BlogBlock[] {
  const blocks: BlogBlock[] = [];
  for (const chunk of body.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    if (lines.every((l) => /^[-*•]\s+/.test(l))) {
      blocks.push({ type: "ul", items: lines.map((l) => l.replace(/^[-*•]\s+/, "")) });
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(lines[0]);
    if (heading) {
      blocks.push({ type: heading[1].length <= 2 ? "h2" : "h3", text: heading[2] });
      const rest = lines.slice(1).join(" ");
      if (rest) blocks.push({ type: "p", text: rest });
      continue;
    }
    blocks.push({ type: "p", text: lines.join(" ") });
  }
  return blocks;
}

/** Inline **bold** and *italic*, as runs for rendering without HTML. */
export type Run = { text: string; bold?: boolean; italic?: boolean };

export function inlineRuns(text: string): Run[] {
  const runs: Run[] = [];
  const pattern = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) runs.push({ text: text.slice(last, match.index) });
    runs.push(match[1] !== undefined ? { text: match[1], bold: true } : { text: match[2], italic: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) runs.push({ text: text.slice(last) });
  return runs;
}

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function inlineHtml(text: string): string {
  return inlineRuns(text)
    .map((r) => (r.bold ? `<strong>${escape(r.text)}</strong>` : r.italic ? `<em>${escape(r.text)}</em>` : escape(r.text)))
    .join("");
}

/** The post as HTML, for pasting into WordPress, Squarespace or Showit with its headings intact. */
export function blogHtml(title: string, body: string): string {
  const parts = [`<h1>${escape(title)}</h1>`];
  for (const block of blogBlocks(body)) {
    if (block.type === "ul") parts.push(`<ul>${block.items.map((i) => `<li>${inlineHtml(i)}</li>`).join("")}</ul>`);
    else parts.push(`<${block.type}>${inlineHtml(block.text)}</${block.type}>`);
  }
  return parts.join("\n");
}

/** The same post as plain text, for places that don't take formatting. */
export function blogPlain(title: string, body: string): string {
  return `${title}\n\n${body.replace(/^#{1,3}\s+/gm, "").replace(/\*\*([^*]+)\*\*|\*([^*]+)\*/g, "$1$2")}`;
}
