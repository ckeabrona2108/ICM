"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowRight, X } from "lucide-react";

import { CAREER_LEVELS, levelTitle } from "@/lib/legacy/levels";
import { OWN_LABEL } from "@/lib/legacy/unlocks";
import { RARITY_STYLES } from "@/lib/legacy/rarity";
import type { NotificationRow } from "@/lib/legacy/store";
import type { OwnerType } from "@/lib/legacy/types";
import type { LegacyView } from "@/lib/legacy/view";

import { LegacyEmblem, LevelEmblem } from "./emblem";
import styles from "./celebration.module.css";

export type LegacyNotification = Omit<NotificationRow, "createdAt"> & { createdAt: string };
const number = new Intl.NumberFormat("ru-RU");

function chime() {
  if (typeof AudioContext === "undefined" || !navigator.userActivation?.hasBeenActive) return;
  const audio = new AudioContext();
  void audio.resume().then(() => {
    [523.25, 659.25, 783.99].forEach((frequency, index) => {
      const note = audio.createOscillator();
      const volume = audio.createGain();
      const at = audio.currentTime + 0.075 * index;
      note.type = "sine";
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0.001, at);
      volume.gain.exponentialRampToValueAtTime(0.075, at + 0.035);
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.24);
      note.connect(volume).connect(audio.destination);
      note.start(at);
      note.stop(at + 0.25);
      if (index === 2) note.onended = () => { void audio.close(); };
    });
  }).catch(() => { void audio.close(); });
}

function describe(notification: LegacyNotification, view: LegacyView, ownerType: OwnerType) {
  const { kind, payload } = notification;
  const card = kind === "unlock"
    ? view.achievements.find((candidate) => candidate.id === payload.achievementId && candidate.status === "unlocked")
    : undefined;
  const summaryIds = kind === "summary" && Array.isArray(payload.achievements) ? new Set(payload.achievements) : null;
  const summaryCards = summaryIds ? view.achievements.filter((candidate) => candidate.status === "unlocked" && summaryIds.has(candidate.id)) : [];
  if ((kind === "unlock" && !card) || (kind === "summary" && !summaryCards.length)) return null;

  const ownLabel = [card, ...summaryCards].find((item) => item?.id === OWN_LABEL.achievementIds[ownerType]);
  const level = Number(kind === "level" ? payload.level : payload.levelAfter) || view.level.level;
  const rank = CAREER_LEVELS.find((item) => item.level === level);
  const historical = payload.historical === true;
  const xp = card?.xp ?? (kind === "summary" ? summaryCards.reduce((sum, item) => sum + item.xp, 0) : 0);
  return {
    card: card ?? ownLabel,
    level,
    xp,
    historical,
    ownLabel,
    summaryCards: summaryCards.filter((item) => !item.private && item !== ownLabel).slice(0, 4),
    eyebrow: card?.rarityLabel ?? (kind === "level" ? "Новый уровень" : "Карьерная история"),
    title: card?.title ?? (kind === "level" ? (rank ? levelTitle(rank, ownerType) : view.level.title)
      : historical ? "Твоя история уже началась" : "Новые достижения"),
    text: card?.description ?? (kind === "level" ? `Открыт уровень ${level}.`
      : historical ? "Мы восстановили достижения за предыдущие годы." : `Открыто достижений: ${summaryCards.length}.`),
    color: ownLabel ? RARITY_STYLES.LEGENDARY.colors[0] : card ? RARITY_STYLES[card.rarity].colors[0] : ownerType === "PARTNER" ? "#ad99ff" : "#f4b9da"
  };
}

export function LegacyCelebration({ notifications, ownerType, view, onSeen }: {
  notifications: LegacyNotification[];
  ownerType: OwnerType;
  view: LegacyView;
  onSeen: (ids: string[]) => void;
}) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const dialog = useRef<HTMLDialogElement>(null);
  const callback = useRef(onSeen);
  const played = useRef(new Set<string>());
  useEffect(() => { callback.current = onSeen; }, [onSeen]);
  const next = notifications.find((item) => !closed.has(item.id));
  const nextId = next?.id;
  const content = next ? describe(next, view, ownerType) : null;
  const canShow = Boolean(content);
  const modal = next?.kind !== "unlock" || Boolean(next && next.priority >= 2);
  const animate = view.preferences.animations;

  const dismiss = useCallback(() => {
    if (!nextId) return;
    setClosed((previous) => new Set(previous).add(nextId));
    callback.current([nextId]);
  }, [nextId]);

  useEffect(() => {
    if (!nextId) return;
    if (!canShow) {
      dismiss();
      return;
    }
    const element = modal ? dialog.current : null;
    if (element && !element.open) element.showModal();
    if (view.preferences.sounds && !played.current.has(nextId)) {
      played.current.add(nextId);
      chime();
    }
    const timeout = modal ? undefined : window.setTimeout(dismiss, 5000);
    return () => {
      if (element?.open) element.close();
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [nextId, canShow, modal, dismiss, view.preferences.sounds]);

  if (!content || !next) return null;
  const { card, xp, title, text, summaryCards, level, color, eyebrow } = content;
  const visual = card ? <LegacyEmblem title={card.title} icon={card.icon} rarity={card.rarity} size={modal ? 150 : 56} still />
    : <LevelEmblem level={level} ownerType={ownerType} size={134} still />;
  const accent = {
    "--legacy-ceremony-accent": color,
    "--legacy-ceremony-glow": card ? RARITY_STYLES[card.rarity].glow : color
  } as CSSProperties;

  if (!modal) return (
    <aside key={next.id} role="status" data-motion={animate} className={styles.toast} style={accent}>
      {visual}
      <div className="min-w-0 flex-1">
        <p className={styles.eyebrow}>{eyebrow} достижение</p>
        <p className={styles.toastTitle}>{title}</p>
        {xp > 0 ? <span className={styles.xp}>+{number.format(xp)} XP</span> : null}
        <div className={styles.progress}>
          <span>Уровень {view.level.level}</span>
          <progress aria-label="Прогресс текущего уровня" value={view.level.progress} max={1} />
        </div>
      </div>
      <button type="button" className={styles.close} onClick={dismiss} aria-label="Закрыть уведомление"><X size={18} /></button>
    </aside>
  );

  return (
    <dialog
      key={next.id}
      ref={dialog}
      data-motion={animate}
      data-legendary={card?.rarity === "LEGENDARY"}
      className={styles.dialog}
      style={accent}
      aria-labelledby="legacy-ceremony-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
    >
      <div className={styles.panel}>
        <button type="button" className={styles.close} onClick={dismiss} aria-label="Пропустить поздравление"><X size={20} /></button>
        <div className={styles.stage} aria-hidden="true">
          <div className={styles.rings} />
          <div className={styles.halo} />
          {Array.from({ length: 10 }, (_, index) => (
            <i key={index} className={styles.spark} style={{ "--angle": `${index * 36}deg`, "--delay": `${index * 40}ms` } as CSSProperties} />
          ))}
          <div className={styles.reveal}>{visual}</div>
        </div>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h2 id="legacy-ceremony-title">{title}</h2>
          <p className={styles.description}>{text}</p>
          {content.ownLabel ? <p className={styles.eyebrow}>Новая профессиональная возможность разблокирована<br />Custom Imprint</p> : null}
          {summaryCards.length > 0 ? <div className={styles.earned}>{summaryCards.map((item) =>
            <LegacyEmblem key={item.id} icon={item.icon} rarity={item.rarity} size={40} title={item.title} still />
          )}</div> : null}
          {xp > 0 ? <p className={styles.xp}>+{number.format(xp)} XP</p> : null}
          <div className={styles.progress}>
            <span>Уровень {view.level.level}</span>
            <progress aria-label="Прогресс текущего уровня" value={view.level.progress} max={1} />
            <span>{number.format(view.level.xp)} XP</span>
          </div>
          <button type="button" onClick={dismiss} className={styles.continue}>Продолжить <ArrowRight size={17} /></button>
        </div>
      </div>
    </dialog>
  );
}
