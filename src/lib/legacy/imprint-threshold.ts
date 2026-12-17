import { thresholdValue } from "@/lib/imprint-policy";
import { optional, type LegacyDb } from "./db";
import { OWN_LABEL } from "./unlocks";

export const thresholdKey = OWN_LABEL.privilege + "_THRESHOLD";

export async function getImprintThreshold(db: LegacyDb): Promise<number> {
  const setting = await optional(() => db.platform_settings.findUnique({
    where: { key: thresholdKey }, select: { value_number: true }
  }));
  return thresholdValue.safeParse(Number(setting?.value_number)).data ?? OWN_LABEL.defaultThreshold;
}
