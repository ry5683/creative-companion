import { handle } from "@/lib/http";
import { makeKit } from "@/lib/kitServer";
import { refuseOnSample } from "@/lib/sampleShoot";

type Context = { params: Promise<{ id: string }> };

/** Makes a fresh post kit for the phone. An earlier link to the same shoot shows the new kit until it expires. */
export const POST = handle(async (_request: Request, { params }: Context) => {
  const { id } = await params;
  // The tour's sample never gets a link anyone could open.
  await refuseOnSample(id);
  return Response.json(await makeKit(id));
});
