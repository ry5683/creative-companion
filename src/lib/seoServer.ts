import { getProvider, type AIProvider } from "./ai/provider";
import { badRequest } from "./errors";
import { buildLabels } from "./prompts";
import { SEO_SYSTEM, blogPhotoIds, readSeo } from "./seo";
import { loadImages, parseJson } from "./service";
import { getProject, updateProject } from "./store";
import type { Project } from "./types";

/**
 * Writes a blog post's SEO pack (lib/seo.ts) in one short AI call: from the
 * post, the confirmed details and the post's own photos. Writing it again
 * replaces the old pack; the post itself and its approval are untouched.
 */
export async function writeSeo(projectId: string, options: { provider?: AIProvider } = {}): Promise<Project> {
  const project = await getProject(projectId);
  const blog = project.blog;
  if (!blog?.body.trim()) throw badRequest("Write the blog post first.");
  const labels = buildLabels(project);
  const shown = new Set(blogPhotoIds(project));
  const labelOf = new Map([...labels.photos].map(([label, id]) => [id, label]));
  const images = (await loadImages(project)).filter((image) => shown.has(labels.photos.get(image.label) ?? ""));
  const details = project.details
    .filter((d) => d.value.trim())
    .map((d) => `${d.label.trim() || "Detail"}: ${d.value.trim()}`)
    .join("\n");
  const provider = options.provider ?? (await getProvider());
  const reply = await provider.complete({
    kind: "seo",
    // A short judgment: the small model does it as well, for a fraction of the cost.
    size: "small",
    system: SEO_SYSTEM,
    user: [
      `CONFIRMED DETAILS\n${details || "(none)"}`,
      `THE BLOG POST\n# ${blog.title}\n\n${blog.body}`,
      images.length ? `PHOTOS (attached): ${images.map((i) => i.label).join(", ")}` : "PHOTOS: none",
    ].join("\n\n"),
    images,
    project,
    effort: "low",
  });
  const seo = readSeo(parseJson(reply), project, (label) => labels.photos.get(label));
  if (!seo) throw badRequest("I couldn't write the search details this time. Try again.");
  // Photos the AI skipped keep no description rather than a made-up one.
  for (const id of Object.keys(seo.alt)) if (!labelOf.has(id) || !shown.has(id)) delete seo.alt[id];
  return updateProject(projectId, (current) => {
    if (current.blog) current.blog.seo = seo;
  });
}
