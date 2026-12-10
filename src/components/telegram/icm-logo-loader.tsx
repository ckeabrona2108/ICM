import * as React from "react";

// The ice cream logo, animated: the blue circle opens, the cone drops in and lands with a little
// squash, sparkles pop, then (while loading) it gently floats. Two layers from public/brand:
// the circle is drawn here, tg-icecream.png is the cone cut out in the same frame as tg-logo.png.
// Honours prefers-reduced-motion.

const STYLES = `
.icm-logo { position: relative; flex-shrink: 0; }
.icm-logo__circle {
  position: absolute; left: 49.95%; top: 51.2%; width: 93.8%; height: 93.8%;
  border-radius: 9999px; background: radial-gradient(circle at 35% 30%, #3aa0ff 0%, #0788ff 55%, #0670dc 100%);
  transform: translate(-50%, -50%) scale(0);
  animation: icm-logo-circle 520ms cubic-bezier(.34,1.56,.64,1) forwards;
}
.icm-logo__glow {
  position: absolute; left: 49.95%; top: 51.2%; width: 93.8%; height: 93.8%; border-radius: 9999px;
  transform: translate(-50%, -50%); box-shadow: 0 0 0 0 rgba(7,136,255,.45); opacity: 0;
}
.icm-logo--loop .icm-logo__glow { animation: icm-logo-glow 1.8s ease-out 1s infinite; }
.icm-logo__cone {
  position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0;
  transform-origin: 50% 100%;
  animation: icm-logo-drop 700ms cubic-bezier(.2,.8,.2,1) 280ms forwards;
}
.icm-logo--loop .icm-logo__cone {
  animation: icm-logo-drop 700ms cubic-bezier(.2,.8,.2,1) 280ms forwards, icm-logo-float 2.4s ease-in-out 1.1s infinite;
}
.icm-logo__spark {
  position: absolute; width: 9%; height: 9%; opacity: 0; transform: scale(0);
  animation: icm-logo-spark 620ms ease-out forwards;
}
.icm-logo__spark::before, .icm-logo__spark::after {
  content: ""; position: absolute; left: 50%; top: 50%; background: #fff; border-radius: 2px; transform: translate(-50%, -50%);
}
.icm-logo__spark::before { width: 100%; height: 22%; }
.icm-logo__spark::after { width: 22%; height: 100%; }
@keyframes icm-logo-circle { to { transform: translate(-50%, -50%) scale(1); } }
@keyframes icm-logo-drop {
  0% { opacity: 0; transform: translateY(-38%) scale(.9, 1.08); }
  55% { opacity: 1; transform: translateY(2%) scale(1.07, .9); }
  75% { transform: translateY(-3%) scale(.97, 1.03); }
  100% { opacity: 1; transform: translateY(0) scale(1, 1); }
}
@keyframes icm-logo-float { 0%, 100% { transform: translateY(0) rotate(0deg); } 50% { transform: translateY(-4%) rotate(-2deg); } }
@keyframes icm-logo-glow { 0% { opacity: 1; box-shadow: 0 0 0 0 rgba(7,136,255,.45); } 100% { opacity: 0; box-shadow: 0 0 0 18px rgba(7,136,255,0); } }
@keyframes icm-logo-spark { 0% { opacity: 0; transform: scale(0) rotate(0deg); } 40% { opacity: 1; transform: scale(1.1) rotate(45deg); } 100% { opacity: 0; transform: scale(.4) rotate(90deg); } }
@media (prefers-reduced-motion: reduce) {
  .icm-logo__circle { animation: none; transform: translate(-50%, -50%) scale(1); }
  .icm-logo__cone, .icm-logo--loop .icm-logo__cone { animation: none; opacity: 1; }
  .icm-logo__spark, .icm-logo--loop .icm-logo__glow { display: none; }
}
`;

const SPARKS = [
  { left: "6%", top: "18%", delay: 760 },
  { left: "84%", top: "10%", delay: 860 },
  { left: "88%", top: "62%", delay: 960 }
];

export function IcmLogoLoader({ size = 120, loop = false }: { size?: number; loop?: boolean }) {
  return (
    <div className={`icm-logo${loop ? " icm-logo--loop" : ""}`} style={{ width: size, height: size }} aria-hidden>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      <div className="icm-logo__glow" />
      <div className="icm-logo__circle" />
      {/* eslint-disable-next-line @next/next/no-img-element -- static layer, sized by the frame */}
      <img className="icm-logo__cone" src="/brand/tg-icecream.png" alt="" draggable={false} />
      {SPARKS.map((spark) => (
        <span
          key={`${spark.left}-${spark.top}`}
          className="icm-logo__spark"
          style={{
            left: spark.left,
            top: spark.top,
            animationDelay: `${spark.delay}ms`
          }}
        />
      ))}
    </div>
  );
}
