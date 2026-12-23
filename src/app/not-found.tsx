import type { Metadata } from "next";
import Link from "next/link";

import { hostBrand, labelAwareMetadata } from "@/lib/host-brand";

export async function generateMetadata(): Promise<Metadata> {
  const brand = await hostBrand();
  const metadata = await labelAwareMetadata({ title: "Страница не найдена", robots: { index: false, follow: false } });
  return brand ? { ...metadata, title: { absolute: `Страница не найдена — ${brand.brandName}` } } : metadata;
}

/** A missing page: on a label's address only the label's name and logo, none of ours. */
export default async function NotFound() {
  const brand = await hostBrand();
  const name = brand?.brandName ?? "ICECREAMMUSIC";
  const color = brand && /^#[0-9a-f]{6}$/iu.test(brand.accentColor) ? brand.accentColor : "#7c3aed";
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-black px-5 py-12 text-center text-white">
      {brand ? (
        brand.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={brand.logoUrl} alt={name} className="h-14 w-14 rounded-2xl object-cover" />
        ) : (
          <span className="grid h-14 w-14 place-items-center rounded-2xl text-[26px] font-bold" style={{ background: color }}>
            {name.slice(0, 1).toUpperCase()}
          </span>
        )
      ) : null}
      <p className="mt-6 text-[13px] uppercase tracking-[0.2em] text-white/40">Ошибка 404</p>
      <h1 className="mt-2 text-[28px] font-semibold">Такой страницы нет</h1>
      <p className="mt-2 max-w-sm text-[14px] text-white/55">Возможно, ссылка устарела или в адресе опечатка.</p>
      <Link href={brand ? "/dashboard" : "/"} className="mt-6 inline-flex h-11 items-center rounded-2xl bg-white px-5 text-[14px] font-semibold text-black">
        {brand ? `В кабинет ${name}` : "На главную"}
      </Link>
    </main>
  );
}
