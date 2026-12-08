import { handle } from "@/lib/http";
import { refuseOnSample } from "@/lib/sampleShoot";
import { makeQuotePost } from "@/lib/testimonialServer";

type Context = { params: Promise<{ id: string }> };

/** Turns the client's kind words on this shoot into a quote post (lib/testimonialServer.ts). Replies with the new shoot. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  await refuseOnSample(id);
  return Response.json({ project: await makeQuotePost(id) }, { status: 201 });
});
