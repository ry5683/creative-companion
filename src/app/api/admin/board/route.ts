import { connection } from "next/server";
import { handle } from "@/lib/http";
import { loadBoard } from "@/lib/admin/server";

/** The founder's admin board (lib/admin): people, plans, usage and costs. Counts only, never anyone's work. */
export const GET = handle(async (request: Request) => {
  await connection();
  const asked = Number(new URL(request.url).searchParams.get("days") ?? 28);
  const days = Number.isInteger(asked) && asked >= 1 && asked <= 365 ? asked : 28;
  return Response.json({ board: await loadBoard(days) }, { headers: { "Cache-Control": "no-store" } });
});
