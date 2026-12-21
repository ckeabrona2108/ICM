import { permanentRedirect } from "next/navigation";

/** The draft became the main page on 2026-12-21; old links to the draft land there. */
export default function MainV2Page() {
  permanentRedirect("/");
}
