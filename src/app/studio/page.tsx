import { redirect } from "next/navigation";

/**
 * Brand voice used to be its own page. Its samples and profile now live on
 * Teach me (/learning), so old links land on the samples there.
 */
export default async function StudioPage({ searchParams }: { searchParams: Promise<{ creator?: string | string[] }> }) {
  const { creator } = await searchParams;
  const id = typeof creator === "string" && creator ? creator : null;
  redirect(id ? `/learning?creator=${encodeURIComponent(id)}#samples` : "/learning#samples");
}
