import { appIcon } from "@/lib/appIcon";

/** The sizes the manifest lists. Anything else is not found. */
const SIZES = new Set([192, 512]);

type Context = { params: Promise<{ size: string }> };

/** /app-icon/192 and /app-icon/512: the icons for installing the app to the Dock. */
export async function GET(_request: Request, { params }: Context) {
  const size = Number((await params).size);
  if (!SIZES.has(size)) return new Response("Not found", { status: 404 });
  return appIcon(size);
}
