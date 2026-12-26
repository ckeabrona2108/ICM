import { redirect } from "next/navigation";

/** The section is closed; old links lead to the analytics, where the AI review lives. */
export default function AiRecommendationsPage() {
  redirect("/dashboard/statistics");
}
