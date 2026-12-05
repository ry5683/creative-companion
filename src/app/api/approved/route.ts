import { listApproved } from "@/lib/approved";
import { handle } from "@/lib/http";

/** Every approved post, newest first, for the Approved page and Home. */
export const GET = handle(async () => Response.json({ posts: await listApproved() }));
