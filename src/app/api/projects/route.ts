import { handle, readJson } from "@/lib/http";
import { createProject, listProjects } from "@/lib/store";

export const GET = handle(async () => Response.json({ projects: await listProjects() }));

export const POST = handle(async (request: Request) => {
  const body = await readJson(request);
  const project = await createProject(typeof body.name === "string" ? body.name : "");
  return Response.json({ project }, { status: 201 });
});
