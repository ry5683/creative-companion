import { DEFAULT_CREATOR_ID, creatorOf, getCreator, listCreators } from "./creators";
import { getLearning } from "./learning";
import { buildReport, monthBounds, shiftMonth, type MonthlyReport } from "./monthlyReport";
import { buildResultsMonth, type ResultsMonth } from "./reportStory";
import { getStorage } from "./storage";
import { TONES } from "./tones";
import type { Project } from "./types";

/**
 * Gathers one creator's month for the monthly report (lib/monthlyReport.ts):
 * their learning log and their shoots. Read-only, and no AI call.
 */
export async function monthlyReportFor(creatorId: string, month: string, offsetMinutes = 0): Promise<MonthlyReport> {
  const creator = await getCreator(creatorId);
  const projects: Project[] = [];
  for (const project of await getStorage().listJson<Project>("projects")) {
    // Skip malformed documents so one bad shoot can't hide the report.
    if (project && typeof project.id === "string" && Array.isArray(project.details) && creatorOf(project) === creatorId && !project.sample) projects.push(project);
  }
  return buildReport({
    month,
    creatorId,
    creatorName: creator.name,
    learning: await getLearning(creatorId),
    projects,
    bounds: monthBounds(month, offsetMinutes),
    before: monthBounds(shiftMonth(month, -1), offsetMinutes),
    toneNames: TONES.map((t) => ({ id: t.id, name: t.name })),
  });
}

/** Whose report can be shown: the photographer and their client voices (testing profiles are left out). */
export async function reportVoices(): Promise<{ id: string; name: string; client: boolean }[]> {
  return (await listCreators()).filter((c) => !c.fictional).map((c) => ({ id: c.id, name: c.name, client: c.client === true }));
}

/**
 * How the month's posts did on the person's own accounts (posted through
 * the app), or null for a client's voice: their posts go out elsewhere.
 */
export async function monthlyResultsFor(creatorId: string, month: string, offsetMinutes = 0): Promise<ResultsMonth | null> {
  if (creatorId !== DEFAULT_CREATOR_ID) return null;
  const { publishedForReport } = await import("./social/publishServer");
  const { publishedAts, measured } = await publishedForReport();
  return buildResultsMonth({ measured, publishedAts, bounds: monthBounds(month, offsetMinutes), before: monthBounds(shiftMonth(month, -1), offsetMinutes) });
}
