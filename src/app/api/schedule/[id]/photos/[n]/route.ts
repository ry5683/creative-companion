import { handle } from "@/lib/http";
import { postPhoto } from "@/lib/social/publishServer";

type Context = { params: Promise<{ id: string; n: string }> };

/** One photo of a scheduled post, as it will go out: for its preview, or `?download=1` to post it by hand. */
export const GET = handle(async (request: Request, { params }: Context) => {
  const { id, n } = await params;
  return postPhoto(id, n, new URL(request.url).searchParams.get("download") === "1");
});
