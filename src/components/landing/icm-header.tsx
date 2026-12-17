import { IcmHeaderClient, type IcmHeaderProps } from "@/components/landing/icm-header-client";

export function IcmHeader(props: IcmHeaderProps) {
  return <IcmHeaderClient {...props} showPartners={process.env.PARTNERS_V2_ENABLED === "true"} />;
}
