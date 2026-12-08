import { redirect } from "next/navigation";

/** Insights is now the Usage section of the admin board. Old links still work. */
export default function InsightsPage() {
  redirect("/admin#usage");
}
