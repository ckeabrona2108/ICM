"use client";

import { Check, Copy, Share2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";

interface TelegramWebApp {
  openTelegramLink?: (url: string) => void;
  HapticFeedback?: { notificationOccurred: (type: "error" | "success" | "warning") => void };
}

function getWebApp(): TelegramWebApp | undefined {
  return (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
}

// Brand colours: ice cream pink, logo blue, cone, cherry, white.
const COLORS = ["#ff4d94", "#0788ff", "#ffd38a", "#ff3b3b", "#ffffff", "#3aa0ff"];

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  spin: number;
  sway: number;
  shape: "rect" | "circle" | "strip";
}

/** Two bursts of confetti from the bottom corners, then a light shower; stops by itself. */
function useConfetti(canvasRef: React.RefObject<HTMLCanvasElement>) {
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = canvas.clientWidth * dpr;
      canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const pieces: Piece[] = [];
    const width = () => canvas.clientWidth;
    const height = () => canvas.clientHeight;
    const make = (x: number, y: number, angle: number, speed: number): Piece => ({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 6 + Math.random() * 7,
      color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? "#fff",
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.3,
      sway: Math.random() * Math.PI * 2,
      shape: (["rect", "circle", "strip"] as const)[Math.floor(Math.random() * 3)] ?? "rect"
    });
    const burst = (fromLeft: boolean) => {
      for (let i = 0; i < 90; i += 1) {
        const base = fromLeft ? -Math.PI / 3 : (-2 * Math.PI) / 3;
        pieces.push(make(fromLeft ? 0 : width(), height() * 0.85, base + (Math.random() - 0.5) * 0.7, 9 + Math.random() * 9));
      }
    };
    const shower = () => {
      for (let i = 0; i < 40; i += 1) pieces.push(make(Math.random() * width(), -20 - Math.random() * 200, Math.PI / 2, 1 + Math.random() * 2));
    };

    burst(true);
    burst(false);
    const timers = [window.setTimeout(shower, 350), window.setTimeout(() => (burst(true), burst(false)), 1300)];

    let frame = 0;
    const tick = () => {
      ctx.clearRect(0, 0, width(), height());
      for (let i = pieces.length - 1; i >= 0; i -= 1) {
        const p = pieces[i];
        if (!p) continue;
        p.vy += 0.22;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.sway += 0.08;
        p.x += p.vx + Math.sin(p.sway) * 0.6;
        p.y += p.vy;
        p.rotation += p.spin;
        if (p.y > height() + 40) {
          pieces.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        if (p.shape === "circle") {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === "strip") {
          ctx.fillRect(-p.size / 2, -p.size / 8, p.size, p.size / 4);
        } else {
          // A flat piece turning over: its height follows the spin.
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, (p.size / 1.5) * Math.abs(Math.cos(p.sway)));
        }
        ctx.restore();
      }
      if (pieces.length > 0 || frame < 120) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("resize", resize);
    };
  }, [canvasRef]);
}

const STYLES = `
@keyframes icm-cele-pop { 0% { opacity: 0; transform: scale(.6) rotate(-6deg); } 60% { opacity: 1; transform: scale(1.06) rotate(2deg); } 100% { transform: scale(1) rotate(0); } }
@keyframes icm-cele-up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
.icm-cele-cover { animation: icm-cele-pop 700ms cubic-bezier(.2,.8,.2,1) both; }
.icm-cele-up { animation: icm-cele-up 500ms ease-out both; }
@media (prefers-reduced-motion: reduce) { .icm-cele-cover, .icm-cele-up { animation: none; } }
`;

export function ReleaseCelebration({
  releaseId,
  title,
  artist,
  coverUrl,
  upc,
  smartLinkUrl
}: {
  releaseId: string;
  title: string;
  artist: string;
  coverUrl: string | null;
  upc: string | null;
  smartLinkUrl: string | null;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = React.useState(false);
  useConfetti(canvasRef);

  React.useEffect(() => {
    getWebApp()?.HapticFeedback?.notificationOccurred("success");
  }, []);

  const name = artist ? `${artist} — ${title}` : title;

  const copy = async () => {
    if (!smartLinkUrl) return;
    try {
      await navigator.clipboard.writeText(decodeURI(smartLinkUrl));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the link stays visible to copy by hand.
    }
  };

  const share = () => {
    if (!smartLinkUrl) return;
    const url = `https://t.me/share/url?url=${encodeURIComponent(smartLinkUrl)}&text=${encodeURIComponent(`Слушайте «${title}» 🎧`)}`;
    const webApp = getWebApp();
    if (webApp?.openTelegramLink) webApp.openTelegramLink(url);
    else if (navigator.share) void navigator.share({ title, url: smartLinkUrl }).catch(() => undefined);
    else window.open(url, "_blank", "noopener");
  };

  return (
    <div className="relative mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center py-8 text-center">
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[60] h-full w-full" aria-hidden />

      <div className="icm-cele-cover relative">
        <div className="absolute -inset-6 rounded-[40px] bg-[radial-gradient(circle,rgba(255,77,148,0.35),rgba(7,136,255,0.15)_55%,transparent_70%)] blur-xl" />
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- stored cover URL, any size
          <img
            src={coverUrl}
            alt={`Обложка «${title}»`}
            className="relative h-52 w-52 rounded-3xl border border-white/10 object-cover shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]"
          />
        ) : (
          <div className="relative flex h-52 w-52 items-center justify-center rounded-3xl border border-white/10 bg-white/[0.04] text-6xl">
            🎵
          </div>
        )}
      </div>

      <div className="icm-cele-up mt-8 space-y-2" style={{ animationDelay: "250ms" }}>
        <p className="text-[13px] font-semibold uppercase tracking-[0.22em] text-pink-300/90">Модерация пройдена</p>
        <h1 className="text-[28px] font-semibold leading-tight text-white">Релиз принят! 🎉</h1>
        <p className="text-[15px] text-white/70">{name}</p>
        {upc ? <p className="text-[12px] text-white/40">UPC {upc}</p> : null}
      </div>

      <p className="icm-cele-up mt-4 max-w-sm text-[14px] leading-6 text-white/55" style={{ animationDelay: "400ms" }}>
        Отправляем его на площадки — он появится там в день выхода. Самое время рассказать слушателям.
      </p>

      {smartLinkUrl ? (
        <div className="icm-cele-up mt-6 w-full space-y-3" style={{ animationDelay: "550ms" }}>
          <div className="truncate rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-[14px] text-white/80">
            {decodeURI(smartLinkUrl)}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void copy()}
              className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/[0.04] text-[14px] font-semibold text-white"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Скопировано" : "Скопировать"}
            </button>
            <button
              type="button"
              onClick={share}
              className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white text-[14px] font-semibold text-black"
            >
              <Share2 className="h-4 w-4" />
              Поделиться
            </button>
          </div>
        </div>
      ) : null}

      <div className="icm-cele-up mt-6 flex w-full flex-col gap-2" style={{ animationDelay: "700ms" }}>
        <Link
          href={`/dashboard/releases/${releaseId}`}
          className="flex h-12 items-center justify-center rounded-2xl border border-white/15 text-[14px] font-semibold text-white"
        >
          Открыть релиз
        </Link>
        <Link href="/dashboard/releases/new" className="py-2 text-[13px] text-white/50 underline underline-offset-4">
          Выпустить ещё один
        </Link>
      </div>
    </div>
  );
}
