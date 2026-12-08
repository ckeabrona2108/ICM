import { redirect } from "next/navigation";

/** The studio moved to its own section; old links from notifications still land there. */
export default function PartnerStudioRedirect() {
  redirect("/dashboard/studio");
}
