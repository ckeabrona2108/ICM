import type { ContractSignatureStatus } from "@/lib/contract-verification-shared";

export function getVerificationStatusMeta(status: ContractSignatureStatus) {
  if (status === "approved") {
    return {
      label: "Верифицирован",
      tooltip: "Вы можете выпускать релизы.",
      className: "border-white/10 bg-white/[0.05] text-emerald-200"
    };
  }
  if (status === "pending") {
    return {
      label: "На проверке",
      tooltip: "Договор подписан и ожидает проверки администратором.",
      className: "border-white/10 bg-white/[0.05] text-amber-200"
    };
  }
  if (status === "rejected") {
    return {
      label: "Верификация отклонена",
      tooltip: "Пройдите верификацию заново.",
      className: "border-white/10 bg-white/[0.05] text-rose-200"
    };
  }
  if (status === "invalid_signature") {
    return {
      label: "Не верифицирован",
      tooltip: "После переноса данных подпись не найдена. Подпишите договор заново.",
      className: "border-white/10 bg-white/[0.05] text-rose-200"
    };
  }
  if (status === "update_required") {
    return {
      label: "Договор обновлён",
      tooltip: "Требуется ознакомиться с новой версией и подписать её повторно.",
      className: "border-white/10 bg-white/[0.05] text-amber-200"
    };
  }
  return {
    label: "Не верифицирован",
    tooltip: "Подпишите договор, чтобы выпускать релизы.",
    className: "border-white/15 bg-white/5 text-white/70"
  };
}
