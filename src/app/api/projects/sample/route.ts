import { handle } from "@/lib/http";
import { deleteSampleShoots } from "@/lib/sampleShoot";

/**
 * Deletes a sample shoot left over from the first guided tour
 * (lib/sampleShoot.ts): the one in ?id=, or every one without it. Any other
 * shoot's id is ignored. Called by components/Walkthrough.tsx.
 */
export const DELETE = handle(async (request: Request) => {
  const id = new URL(request.url).searchParams.get("id") ?? undefined;
  return Response.json({ deleted: await deleteSampleShoots(id) });
});
