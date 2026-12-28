import { Badge } from "@/components/ui/badge";
import { getStatusTone } from "@/lib/format";
import { getReleaseStatusDescriptor, TRANSFERRED_LABEL } from "@/lib/release-status-ui";

export function StatusBadge({ status, paid, transferred }: { status: string; paid?: boolean; transferred?: boolean }) {
  if (transferred) return <Badge variant="success">{TRANSFERRED_LABEL}</Badge>;
  const releaseStatus = getReleaseStatusDescriptor(status, paid);
  if (releaseStatus) {
    return <Badge variant={releaseStatus.variant}>{releaseStatus.label}</Badge>;
  }

  const tone = getStatusTone(status);

  if (tone === "success") return <Badge variant="success">{status}</Badge>;
  if (tone === "warning") return <Badge variant="warning">{status}</Badge>;
  if (tone === "danger") return <Badge variant="danger">{status}</Badge>;

  return <Badge variant="muted">{status}</Badge>;
}
