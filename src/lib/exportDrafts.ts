import { currentPlanId } from "./billing/plan";
import { checkVoiceOf } from "./clientVoices";
import { hasMaterial } from "./drafts";
import { bestFirst, usualOutputs, writingNow, type AutoDraft } from "./exportReady";
import { mayPost } from "./okToPost";
import { PLANS } from "./plans";
import { isSample } from "./sampleShoot";
import { generateDraft } from "./service";
import { getSettings } from "./settings";
import { standingMake } from "./standingAsks";
import { getStorage } from "./storage";
import { getProject, updateProject } from "./store";
import type { AIProvider } from "./ai/provider";
import type { OutputKind, Project } from "./types";

/**
 * New exports, handled start to finish (server side). When the Lightroom
 * plugin stops a session, or the Resolve script finishes sending a timeline,
 * the lightroom route calls draftExport() after it answers. The companion:
 *
 * 1. picks the cover: the photo you marked best moves to the front;
 * 2. writes the story, then the posts your standing ask says for this kind
 *    of shoot (lib/standingAsks.ts), else the ones you usually make (usualOutputs);
 * 3. leaves them for your yes. Home shows "ready" with Approve all, or Look
 *    first when a name or number needs confirming (lib/exportReady.ts).
 *
 * It never approves, posts or sends anything, never writes over a post
 * that's already there, and costs nothing extra: these are the same drafts
 * the shoot page would write when you opened it, just written sooner. While
 * he writes, `autoDraft.state` is "writing" so the shoot page waits for him
 * instead of writing them a second time.
 *
 * Never throws: whatever goes wrong is kept on the shoot as "failed", and
 * the shoot page writes the posts the usual way when you open it.
 */
export async function draftExport(
  projectId: string,
  sessionId: string,
  options: { provider?: AIProvider } = {},
): Promise<AutoDraft | null> {
  try {
    const project = await getProject(projectId);
    if (!(await shouldDraft(project, sessionId))) return null;
    const kinds = await kindsFor(project);
    if (kinds.length === 0) return null;
    // Claimed first, so a second stop or the open shoot page doesn't start writing too.
    const started: AutoDraft = { state: "writing", sessionId, startedAt: new Date().toISOString() };
    let claimed = false;
    await updateProject(projectId, (p) => {
      if (writingNow(p.autoDraft) || p.carousel || p.blog || p.reel) return;
      claimed = true;
      p.autoDraft = started;
      p.make ??= kinds;
      const reordered = bestFirst(p.photos, p.sessions ?? []);
      if (reordered) {
        p.photos = reordered;
        started.coverPicked = true;
      }
    });
    if (!claimed) return null;
    return await write(projectId, kinds, started, options.provider);
  } catch (error) {
    console.warn(`[export drafts] couldn't start: ${(error as Error).message?.slice(0, 200)}`);
    return null;
  }
}

/** Only a real export that has nothing written yet, from someone who wants this, and a client who said posting is fine. */
async function shouldDraft(project: Project, sessionId: string): Promise<boolean> {
  const session = project.sessions?.find((s) => s.id === sessionId);
  if (!session?.endedAt) return false;
  if (isSample(project) || !mayPost(project) || project.photos.length === 0 || !hasMaterial(project)) return false;
  if (project.carousel || project.blog || project.reel) return false;
  if (project.autoDraft && (project.autoDraft.sessionId === sessionId || writingNow(project.autoDraft))) return false;
  return (await getSettings()).exportDrafts;
}

/** The posts you usually make, among the ones your plan makes. A shoot made with New shoot keeps what it asked for. */
async function kindsFor(project: Project): Promise<OutputKind[]> {
  const planOutputs = PLANS[await currentPlanId()].outputs;
  if (project.make?.length) return project.make.filter((kind) => planOutputs.includes(kind));
  // What you told him to always make for this kind of shoot (lib/standingAsks.ts) comes first.
  const standing = standingMake((await getSettings()).standing, project);
  if (standing) return standing.filter((kind) => planOutputs.includes(kind));
  const recent = (await getStorage().listJson<Project>("projects"))
    .filter((p) => p.id !== project.id && !p.sample)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => p.make);
  return usualOutputs(recent, project.sessions?.at(-1)?.source, planOutputs);
}

async function write(projectId: string, kinds: OutputKind[], started: AutoDraft, provider?: AIProvider): Promise<AutoDraft> {
  const wrote: OutputKind[] = [];
  let why: string | undefined;
  try {
    let project = await getProject(projectId);
    await checkVoiceOf(project);
    if (!project.narrative?.text.trim()) project = await generateDraft(projectId, "narrative", { provider });
    // The story is written first and cached with the photos (lib/ai/anthropic.ts), so the
    // posts that follow read the photos at a tenth of the price. They go out together.
    const results = await Promise.allSettled(
      kinds.map(async (kind) => {
        const now = await getProject(projectId);
        // Written meanwhile (the shoot page, or you): left as it is.
        if (now[kind]) return null;
        await generateDraft(projectId, kind, { provider });
        return kind;
      }),
    );
    for (const result of results) {
      if (result.status === "fulfilled" && result.value) wrote.push(result.value);
      else if (result.status === "rejected") why ??= (result.reason as Error).message;
    }
  } catch (error) {
    why = (error as Error).message;
  }
  const finished: AutoDraft = {
    ...started,
    state: wrote.length > 0 ? "ready" : "failed",
    finishedAt: new Date().toISOString(),
    wrote,
    ...(why ? { why: why.slice(0, 200) } : {}),
  };
  await updateProject(projectId, (p) => {
    p.autoDraft = finished;
  });
  if (why) console.warn(`[export drafts] ${wrote.length ? "partly written" : "failed"}: ${why.slice(0, 200)}`);
  return finished;
}
