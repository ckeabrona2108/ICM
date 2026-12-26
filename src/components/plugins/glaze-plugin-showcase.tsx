import Image from "next/image";
import { ArrowUpRight, Check, ChevronDown } from "lucide-react";

import { SpotlightCard } from "@/components/plugins/spotlight-card";
import { GLAZE_PLUGINS } from "@/lib/glaze-plugins";
import { ctaClass } from "@/components/ui/cta";
import { cn } from "@/lib/utils";

export function GlazePluginShowcase({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-6", className)}>
      {GLAZE_PLUGINS.map((plugin, index) => {
        const reversed = index % 2 === 1;
        const sourcesCount = plugin.sources?.reduce((sum, group) => sum + group.items.length, 0) ?? 0;

        return (
          <SpotlightCard
            key={plugin.id}
            className="rounded-2xl border border-white/[0.09] bg-[#151516] transition-colors duration-200 [@media(hover:hover)]:hover:border-white/[0.14]"
          >
            <article id={plugin.id} className="grid items-center gap-6 p-4 sm:p-5 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:p-6">
              <div className={cn("relative", reversed && "lg:order-2")}>
                <div className="relative aspect-[16/10] overflow-hidden rounded-xl border border-white/[0.06] bg-[#05070d]">
                  <Image
                    src={plugin.image.src}
                    alt={`${plugin.name} — интерфейс плагина`}
                    fill
                    priority={index === 0}
                    sizes="(min-width: 1024px) 45vw, 100vw"
                    className="object-cover transition-transform duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)]:group-hover/spot:scale-[1.03]"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent_55%,rgba(5,7,13,0.55))]" />
                </div>
              </div>

              <div className={cn("flex flex-col px-1 pb-2 sm:px-2 lg:py-4", reversed && "lg:order-1 lg:pl-4")}>
                <h3 className="text-[26px] font-semibold tracking-[-0.02em] text-white sm:text-[30px]">{plugin.name}</h3>
                <p className="mt-1 text-[16px] text-white/65">{plugin.tagline}</p>
                <p className="mt-3 text-[13px] text-white/55">
                  {plugin.category} · {[...plugin.formats, ...plugin.platforms].join(" · ")}
                </p>
                <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/60">{plugin.description}</p>

                <ul className="mt-5 grid gap-x-5 gap-y-2.5 sm:grid-cols-2">
                  {plugin.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-[14px] leading-snug text-white/80">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-white/55" strokeWidth={2.2} />
                      {feature}
                    </li>
                  ))}
                </ul>

                {plugin.sources ? (
                  <details className="group/src mt-5 rounded-2xl border border-white/[0.07] bg-white/[0.02] open:bg-white/[0.03]">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] text-white/75 transition-colors hover:text-white [&::-webkit-details-marker]:hidden">
                      <span>
                        <span className="font-semibold text-white">Откуда качает:</span>{" "}
                        {plugin.sources[0].items.slice(0, 2).join(", ")} и ещё {sourcesCount - 2} площадок
                      </span>
                      <ChevronDown className="h-4 w-4 shrink-0 text-white/50 transition-transform duration-200 group-open/src:rotate-180" />
                    </summary>
                    <div className="space-y-3 px-4 pb-4">
                      {plugin.sources.map((group) => (
                        <div key={group.title}>
                          <p className="text-[12px] font-medium text-white/55">{group.title}</p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {group.items.map((item) => (
                              <span
                                key={item}
                                className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[12px] text-white/75"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                          {group.note ? <p className="mt-1.5 text-[11px] text-white/40">{group.note}</p> : null}
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}

                <div className="mt-6 flex flex-col items-start gap-3 border-t border-white/[0.07] pt-5 sm:flex-row sm:items-center sm:gap-5">
                  <a
                    href={plugin.purchaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={ctaClass("primary", "md", "!h-11 !rounded-xl !px-5")}
                  >
                    Купить {plugin.name}
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                  <p className="text-[13px] text-white/50">
                    Промокод <span className="font-medium text-white/70">ICMSTUDIO</span> — скидка 25%
                  </p>
                </div>
              </div>
            </article>
          </SpotlightCard>
        );
      })}
    </div>
  );
}
