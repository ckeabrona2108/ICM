"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";

import { PartnerShowcase, ShowcaseService } from "@/components/partner-showcase/partner-showcase";
import type { PassportBadge } from "@/lib/legacy/passport";
import { buildSetupProfile, buildSetupService, type SetupAnswers } from "@/lib/partner-setup";
import type { readShowcasePreview } from "@/lib/partner-showcase";
import type { Profile } from "@/lib/partner-showcase-schema";
import styles from "./partner-setup.module.css";

export type SetupPreview = {
  existing: Awaited<ReturnType<typeof readShowcasePreview>>;
  siteUrl: string;
  published: boolean;
  awards: PassportBadge[];
};

type View = "inline" | "mobile" | "desktop" | "full";

export function PartnerLiveShowcase({ data, draft, answers, view, change }: {
  data?: SetupPreview; draft?: Profile | null; answers: SetupAnswers; view: View; change: (view: View) => void;
}) {
  const [frame, setFrame] = useState<Document | null>(null);
  const [slug, setSlug] = useState("");
  // The frame never scrolls on its own: it is as tall as the showcase and the sheet around it
  // scrolls, so there is one scroll area. The desktop view is drawn 1280 px wide and scaled to fit.
  const [height, setHeight] = useState(600);
  const [scale, setScale] = useState(1);
  const sheet = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const desktop = view === "desktop";

  useEffect(() => {
    const box = content.current;
    const win = frame?.defaultView as (Window & typeof globalThis) | null | undefined;
    if (!box || !win) return;
    const observer = new win.ResizeObserver(() => setHeight(Math.max(320, Math.ceil(box.getBoundingClientRect().height))));
    observer.observe(box);
    return () => observer.disconnect();
  }, [frame]);

  useEffect(() => {
    const box = sheet.current;
    if (!box) return;
    const fit = () => setScale(desktop ? Math.min(1, box.clientWidth / 1280) : 1);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [desktop]);
  const original = data?.existing;
  const profile = buildSetupProfile(answers, { slug: original?.partnerSlug ?? "", prior: draft ?? null, accountEmail: null });
  const works = answers.details?.portfolio ?? [];
  const services = answers.services.map((service, index) => ({
    ...buildSetupService(service, index, answers.workMode), id: service.id, archived: false, hidden: false
  }));
  const showcase = {
    profile,
    partnerSlug: original?.partnerSlug ?? "",
    studioUrl: original?.studioUrl ?? null,
    services: [...(original?.services ?? []), ...services].sort((a, b) => a.position - b.position),
    portfolio: [
      ...(original?.portfolio ?? []).filter((item) => !works.some((work) => work.url === item.url)),
      ...works.filter((item) => item.title && item.rightsConfirmed).map((item, index) => ({ ...item, id: "new-" + index }))
    ]
  };
  const selected = showcase.services.find((item) => item.slug === slug);

  // The actual public component needs its own viewport for responsive media queries.
  // Never put partner input in srcDoc. The portal renders it as ordinary React props.
  function initialize(doc: Document | null) {
    if (!doc) return;
    for (const style of document.querySelectorAll('style, link[rel="stylesheet"]')) {
      doc.head.appendChild(style.cloneNode(true));
    }
    const fixes = doc.createElement("style");
    // Full-screen sections would grow with the frame and never let it shrink again.
    fixes.textContent = "html,body{overflow:hidden!important;overscroll-behavior:auto!important;min-height:0!important;height:auto!important;margin:0}.min-h-screen{min-height:0!important}";
    doc.head.appendChild(fixes);
    doc.body.style.fontFamily = getComputedStyle(document.body).fontFamily;
    // The site styles forbid scroll chaining, so a wheel over the frame would go nowhere:
    // hand it to the sheet around the frame.
    doc.addEventListener("wheel", (event) => {
      const box = sheet.current;
      if (!box || event.ctrlKey) return;
      event.preventDefault();
      box.scrollBy({ left: event.deltaX, top: event.deltaY * (event.deltaMode === 1 ? 40 : 1) });
    }, { passive: false });
    setFrame(doc);
  }

  function navigate(event: MouseEvent) {
    const link = (event.target as Element).closest("a");
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#service/") || href === "#home") {
      setSlug(href === "#home" ? "" : href.slice(9));
      sheet.current?.scrollTo({ top: 0 });
    } else if (href.startsWith("#")) {
      const target = frame?.getElementById(href.slice(1));
      if (target && sheet.current) sheet.current.scrollTo({ top: target.getBoundingClientRect().top * scale, behavior: "smooth" });
    }
  }

  return <aside className={styles.preview} data-view={view} aria-label="Предпросмотр витрины">
    <header>
      {(["mobile", "desktop", "full"] as const).map((mode) => (
        <button key={mode} type="button" aria-pressed={mode === view} onClick={() => change(mode)}>
          {{ mobile: "Телефон", desktop: "Компьютер", full: "На весь экран" }[mode]}
        </button>
      ))}
      {view !== "inline" && <button type="button" onClick={() => change("inline")}>Закрыть</button>}
    </header>
    {data?.siteUrl && <p className="mb-3 break-all text-sm text-white/70">
      {data.published
        ? <a href={data.siteUrl} target="_blank" rel="noopener noreferrer" className="underline">{data.siteUrl}</a>
        : "После публикации · " + data.siteUrl}
    </p>}
    <div ref={sheet} className={styles.sheet}>
      <div style={{ height: height * scale }}>
        <iframe title="Витрина для клиентов" srcDoc='<!doctype html><html lang="ru"><head></head><body></body></html>'
          scrolling="no" onLoad={(event) => initialize(event.currentTarget.contentDocument)}
          style={{ height, width: desktop ? 1280 : "100%", transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: "0 0" }} />
      </div>
      {frame && createPortal(<div ref={content} onClickCapture={navigate} onAuxClickCapture={navigate} onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); change("inline"); }
      }}>
        {selected
          ? <ShowcaseService preview showcase={showcase} service={selected} siteUrl="#home" serviceUrl={"#service/" + selected.slug} />
          : <PartnerShowcase preview showcase={showcase} legacyAwards={data?.awards} siteUrl="#home" serviceHref={(id) => "#service/" + id} />}
      </div>, frame.body)}
    </div>
  </aside>;
}
