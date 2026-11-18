import { DEFAULT_CREATOR_ID, getCreator } from "@/lib/creators";
import { handle, readJson } from "@/lib/http";
import { createProject, listProjects } from "@/lib/store";

export const GET = handle(async () => Response.json({ projects: await listProjects() }));

export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const creatorId = typeof body.creatorId === "string" ? body.creatorId : DEFAULT_CREATOR_ID;
  await getCreator(creatorId);
  const project = await createProject(typeof body.name === "string" ? body.name : "", creatorId);
  return Response.json({ project }, { status: 201 });
});
