import { describe, expect, it } from "vitest";
import { blogBlocks, blogHtml, blogPlain, inlineRuns } from "@/lib/blogFormat";

describe("the blog post's formatting", () => {
  const body = "Opening line.\n\n## The vows\nThey wrote their own.\n\n- Rings\n- Readings\n\nA **bold** and *quiet* night.";

  it("reads headings, paragraphs and lists", () => {
    expect(blogBlocks(body)).toEqual([
      { type: "p", text: "Opening line." },
      { type: "h2", text: "The vows" },
      { type: "p", text: "They wrote their own." },
      { type: "ul", items: ["Rings", "Readings"] },
      { type: "p", text: "A **bold** and *quiet* night." },
    ]);
    expect(inlineRuns("A **bold** and *quiet* night.")).toEqual([
      { text: "A " },
      { text: "bold", bold: true },
      { text: " and " },
      { text: "quiet", italic: true },
      { text: " night." },
    ]);
  });

  it("makes HTML for a website editor, escaping anything that looks like code", () => {
    const html = blogHtml("Maya & Jordan", `${body}\n\n<script>alert(1)</script>`);
    expect(html).toContain("<h1>Maya &amp; Jordan</h1>");
    expect(html).toContain("<h2>The vows</h2>");
    expect(html).toContain("<ul><li>Rings</li><li>Readings</li></ul>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).not.toContain("<script>");
  });

  it("makes plain text without the markup", () => {
    expect(blogPlain("Title", body)).toContain("The vows\nThey wrote");
    expect(blogPlain("Title", body)).toContain("A bold and quiet night.");
  });
});
