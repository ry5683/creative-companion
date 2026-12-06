import { redirect } from "next/navigation";

/**
 * Review used to be its own page. Home now lists every shoot waiting for
 * you, so old links and bookmarks land there.
 */
export default function ReviewPage() {
  redirect("/#waiting");
}
