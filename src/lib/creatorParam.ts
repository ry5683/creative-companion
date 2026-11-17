import { DEFAULT_CREATOR_ID, assertCreatorId } from "./creators";

/** Reads ?creator= from a request URL, defaulting to the studio. */
export function creatorParam(request: Request): string {
  const value = new URL(request.url).searchParams.get("creator");
  return assertCreatorId(value || DEFAULT_CREATOR_ID);
}
