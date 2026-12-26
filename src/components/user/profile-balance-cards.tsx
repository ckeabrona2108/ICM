import { formatAiTokenAmount } from "@/lib/ai-studio";
import { formatRubCurrency } from "@/lib/currency-format";

export function ProfileBalanceCards({
  royaltyBalance,
  royaltyBalanceError,
  aiTokenBalance,
  monthlyBonusTokens
}: {
  royaltyBalance: number | null;
  royaltyBalanceError: string | null;
  aiTokenBalance: number;
  monthlyBonusTokens: number;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <BalanceCard
        label="Роялти"
        value={royaltyBalance == null ? "—" : formatRubCurrency(royaltyBalance)}
        hint={royaltyBalanceError ?? "Доход от дистрибуции и выплат"}
      />
      <BalanceCard
        label="AI-токены"
        value={formatAiTokenAmount(aiTokenBalance)}
        hint="Отдельный баланс для генераций"
      />
      <BalanceCard
        label="Бонус в месяц"
        value={formatAiTokenAmount(monthlyBonusTokens)}
        hint="Начисляется по активной подписке"
      />
    </div>
  );
}

function BalanceCard({
  label,
  value,
  hint
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-2xl border border-white/[0.09] bg-[#151516] p-4">
      <p className="text-[13px] text-white/55">{label}</p>
      <p className="mt-1 text-[20px] font-semibold text-white">{value}</p>
      <p className="mt-1 text-[13px] text-white/[0.58]">{hint}</p>
    </div>
  );
}
