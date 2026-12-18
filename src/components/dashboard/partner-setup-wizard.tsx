"use client";

import { PartnerAddressField } from "./partner-address-field";
import {
  PartnerLiveShowcase,
  type SetupPreview,
} from "./partner-live-showcase";
import { PartnerSurvey } from "./partner-survey";
import {
  appearanceWarning,
  PartnerAppearancePreview,
} from "./partner-appearance";
import { PartnerDetailsStep } from "./partner-details-step";
import { LegacyEmblem } from "@/components/legacy/emblem";
import { getAchievement } from "@/lib/legacy/catalog";
import { PartnerIntro, RecordArt } from "./partner-intro";
import {
  REQUIRED_STEPS,
  setupPath,
  type Survey,
  type ExperienceDraft,
} from "@/lib/partner-experience";
import {
  partnerDetailsSchema,
  type PartnerDetails,
} from "@/lib/partner-showcase-schema";
import * as React from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Plus,
  Trash2,
  Globe2,
  Mic2,
  Headphones,
  RotateCcw,
} from "lucide-react";

import { PartnerConnectChannels } from "./partner-connect-channels";
import { PartnerShowcasePhotoField } from "@/components/dashboard/partner-showcase-photo-field";
import {
  ONBOARDING_ARTIST_OPTIONS,
  ONBOARDING_RELEASE_OPTIONS,
} from "@/lib/partner-onboarding";
import {
  SETUP_SERVICE_TEMPLATES,
  SETUP_EXPERIENCE,
  SETUP_GENRES,
  suggestBio,
  suggestSummary,
  telegramLink,
  vkLink,
  templatesFor,
  type SetupAnswers,
  type SetupServiceTemplate,
} from "@/lib/partner-setup";
import {
  SHOWCASE_ACCENTS,
  SPECIALTIES,
  type Profile,
} from "@/lib/partner-showcase-schema";
import { TEAM_TELEGRAM_URL } from "@/lib/team-contact";
import styles from "./partner-setup.module.css";

type WorkMode = "online" | "offline" | "hybrid";
type ServiceDraft = SetupServiceTemplate & { on: boolean; price: string };

const STEPS = [
  "Бренд",
  "Направления",
  "Опрос",
  "Услуги",
  "Витрина",
  "Каналы связи",
  "Контакты",
  "Кабинет",
  "Студия",
  "Портфолио",
  "График",
  "Дистрибуция",
  "Файлы",
  "Partner Legacy",
  "Итоги",
];
const titles = [
  "Расскажи о своём бренде",
  "Чем ты занимаешься?",
  "Давай познакомимся поближе",
  "Что у тебя можно заказать?",
  "Так тебя увидят твои клиенты",
  "Где клиенты будут тебе писать?",
  "Описание и контакты",
  "Сделай пространство своим",
  "Покажи, где создаётся музыка",
  "Покажи свои лучшие работы",
  "Когда ты работаешь?",
  "Помогай музыке находить слушателей",
  "Твои проекты — без лишних ограничений хранения",
  "Твоя работа становится твоим наследием",
  "Вот каким стало твоё пространство",
];
const hints = [
  "Эти данные появятся на витрине после публикации. Можно указать имя, псевдоним или название компании.",
  "Выбери одно или несколько направлений. По ним мы предложим услуги и настроим следующие шаги.",
  "По ответам подберём рекомендации в кабинете. Они останутся приватными и не повлияют на достижения.",
  "Предложения основаны на выбранных направлениях. Отметь нужные услуги и укажи свои цены и сроки. Примеры можно заменить.",
  "Выбери фотографии для публичной страницы. Оформление личного кабинета останется прежним.",
  "Клиенты пишут в Telegram или VK, а ты отвечаешь прямо из кабинета. Не готов сейчас — пропусти, подключить можно в любой момент.",
  "Описание предложено по открытым данным бренда. Проверь, что увидят клиенты.",
  "Только для тебя. Сохрани выбранное оформление здесь, чтобы применить его в кабинете.",
  "Добавь информацию о помещении, оборудовании и условиях записи.",
  "Ссылки на треки и клипы, которые ты сделал. Клиенты послушают их прямо на витрине.",
  "Клиенты увидят, в какие дни и часы ты на связи. Если напишут ночью, бот сам ответит, когда ты вернёшься. Не хочешь указывать — пропусти.",
  "Мы предложили этот шаг по твоим ответам о выпуске музыки. Информация останется в кабинете.",
  "Используй Telegram и VK для общения с клиентами. Большие музыкальные проекты, исходники и WAV-файлы передавай через ссылки на привычные облачные хранилища.",
  "Каждый завершённый заказ, выпущенный релиз и значимый профессиональный результат становится частью твоей истории в ICECREAMMUSIC.",
  "Выбери раздел, чтобы изменить его. Витрина не публикуется автоматически.",
];
const WORK_MODES: Array<{ id: WorkMode; label: string }> = [
  { id: "online", label: "Онлайн" },
  { id: "offline", label: "В студии" },
  { id: "hybrid", label: "Онлайн и в студии" },
];
const priceLabels = {
  fixed: "За услугу",
  from: "Цена от",
  hourly: "За час",
  quote: "По договорённости",
  free: "Бесплатно",
};
const field = styles.field;
const area = styles.area;

function Chips<T extends string>({
  options,
  selected,
  onToggle,
}: {
  options: ReadonlyArray<{ id: T; label: string }>;
  selected: readonly T[];
  onToggle: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const on = selected.includes(option.id);
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(option.id)}
            className={styles.chip}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const asOptions = <T extends string>(values: readonly T[]) =>
  values.map((value) => ({ id: value, label: value }));

function Question({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div>
        <p className="text-base font-semibold text-white">{title}</p>
        {hint ? (
          <p className="mt-1 text-[15px] leading-6 text-[#b8bac9]">{hint}</p>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function priceOf(service: ServiceDraft): number | null {
  const amount = Number(service.price.replace(/\s+/gu, "").replace(",", "."));
  return Number.isFinite(amount) && amount > 0
    ? Math.round(amount * 100) / 100
    : null;
}

export function PartnerSetupWizard({
  previewData,
  legacy,
  partnerId,
  brandName,
  accountSlug,
  initialSpecialties,
  draft,
  existingServices,
  initialArtists,
  initialReleases,
  saved,
  previousSurvey,
  initialDetails,
}: {
  previewData?: SetupPreview;
  saved: ExperienceDraft | null;
  previousSurvey?: Survey;
  initialDetails: PartnerDetails;
  /** Kept for the page's props; Legacy has its own page («Карьера партнёра») now. */
  legacy?: {
    xp: number;
    level: string;
    earned: string[];
    threshold: number;
  } | null;
  partnerId: string;
  brandName: string;
  /** The partner's address now: name.icecreammusic.net. */
  accountSlug?: string;

  initialSpecialties: string[];
  existingServices: { slug: string; title: string }[];
  initialArtists: string | null;
  initialReleases: string | null;
  /** What the showcase already has, so a second pass starts from it rather than from scratch. */
  draft?: Profile | null;
}) {
  const contacts = draft?.contacts ?? [];
  const pick = (test: (value: string) => boolean) => contacts.find(test) ?? "";
  const hasSavedDraft = React.useRef(Boolean(saved));
  const laterKey = `icm-partner-setup-later:${partnerId}`;
  const [mounted, setMounted] = React.useState(false);
  const [open, setOpen] = React.useState(true);
  const [channelStarted, setChannelStarted] = React.useState(false);
  const [slide, go] = React.useState(-1);
  // Which way the last move went, so a step slides in from the side the partner is heading to.
  const [direction, setDirection] = React.useState<"next" | "back">("next");
  const [survey, setSurvey] = React.useState<Survey>(
    saved?.survey ??
      previousSurvey ?? {
        artists: initialArtists ?? undefined,
        releases: initialReleases ?? undefined,
      },
  );
  const [step, setStep] = React.useState(
    saved && setupPath(saved.specialties, survey).includes(saved.step)
      ? saved.step
      : 1,
  );
  const [details, setDetails] = React.useState<PartnerDetails>(
    saved?.details ?? initialDetails,
  );
  const [country, setCountry] = React.useState(
    saved?.country ?? draft?.country ?? "",
  );
  const [languages, setLanguages] = React.useState(
    saved?.languages ?? draft?.languages.join(", ") ?? "Русский",
  );
  const [links, setLinks] = React.useState(
    saved?.links ?? draft?.socialLinks.join("\n") ?? "",
  );
  const [submitForReview, setSubmit] = React.useState(false);
  const [review, setReview] = React.useState("");
  const [preview, setPreview] = React.useState<
    "inline" | "mobile" | "desktop" | "full"
  >("inline");
  const [connected, setConnected] = React.useState("Не подключены · можно позже в настройках");
  React.useEffect(() => {
    if (step !== 14) return;
    fetch("/api/partner/connect/channels")
      .then((r) => r.json())
      .then((data) =>
        setConnected(
          data.channels
            ?.filter((item: { status: string }) => item.status === "connected")
            .map((item: { provider: string }) => item.provider)
            .join(", ") || "Не подключены · можно позже в настройках",
        ),
      )
      .catch(() => setConnected("Не удалось проверить"));
  }, [step]);
  const [state, setState] = React.useState<"form" | "saving" | "done">("form");
  const [error, setError] = React.useState<string | null>(null);

  const [name, setName] = React.useState(saved?.name ?? brandName);
  const [address, setAddress] = React.useState(draft?.requestedAddress || accountSlug || "");
  const [city, setCity] = React.useState(saved?.city ?? draft?.city ?? "");
  const [workMode, setWorkMode] = React.useState<WorkMode>(
    saved?.workMode ?? draft?.workMode ?? "hybrid",
  );
  const [specialties, setSpecialties] = React.useState<string[]>(
    saved?.specialties ??
      initialSpecialties.filter((item) =>
        (SPECIALTIES as readonly string[]).includes(item),
      ),
  );
  const path = setupPath(specialties, survey);
  const index = path.indexOf(step);
  const artists =
    ONBOARDING_ARTIST_OPTIONS.find((item) => item === survey.artists) ?? null;
  const releases =
    ONBOARDING_RELEASE_OPTIONS.find((item) => item === survey.releases) ?? null;
  const [experience, setExperience] = React.useState<string | null>(
    saved
      ? saved.experience
      : (SETUP_EXPERIENCE.find((x) => x === draft?.experience) ?? null),
  );
  const [genres, setGenres] = React.useState<string[]>(
    saved?.genres ?? draft?.genres ?? [],
  );
  const [services, setServices] = React.useState<ServiceDraft[]>(
    saved?.services ?? [],
  );
  const [logoUrl, setLogoUrl] = React.useState(
    saved?.logoUrl ?? draft?.logoUrl ?? "",
  );
  const [coverUrl, setCoverUrl] = React.useState(
    saved?.coverUrl ?? draft?.coverUrl ?? "",
  );
  const [editedSummary, setSummary] = React.useState(
    saved ? saved.editedSummary : draft?.summary || undefined,
  );
  const [editedBio, setBio] = React.useState(
    saved ? saved.editedBio : draft?.bio || undefined,
  );
  const summary =
    editedSummary ?? suggestSummary(specialties, city.trim()).slice(0, 200);
  const bio =
    editedBio ??
    suggestBio({
      brandName: name.trim(),
      specialties,
      genres,
      city: city.trim(),
      workMode,
      artistsPerMonth: artists,
      experience,
    });
  const panel = React.useRef<HTMLDivElement>(null);
  const dialog = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    if (mounted && open) dialog.current?.showModal();
  }, [mounted, open]);
  React.useEffect(() => {
    panel.current?.scrollTo(0, 0);
    panel.current?.focus({ preventScroll: true });
  }, [step, state, mounted]);
  const [telegram, setTelegram] = React.useState(() => {
    const link = pick((value) => /^https:\/\/t\.me\//u.test(value));
    return (
      saved?.telegram ?? (link ? `@${link.slice("https://t.me/".length)}` : "")
    );
  });
  const [contactEmail, setContactEmail] = React.useState(
    saved?.contactEmail ??
      pick((v) => v.includes("@") && !v.startsWith("http")),
  );
  const [vk, setVk] = React.useState(() => {
    const link = pick((value) => /^https:\/\/vk\.com\//u.test(value));
    return saved?.vk ?? (link ? link.slice("https://".length) : "");
  });
  const [phone, setPhone] = React.useState(
    saved?.phone ?? pick((v) => /^\+?[0-9]/u.test(v)),
  );
  const serialized = JSON.stringify({
    name,
    city,
    country,
    languages,
    links,
    workMode,
    specialties,
    genres,
    experience,
    logoUrl,
    coverUrl,
    editedSummary,
    editedBio,
    telegram,
    contactEmail,
    phone,
    vk,
    survey,
    details,
    services,
    step,
  });
  const [status, setStatus] = React.useState("Черновик");
  const queue = React.useRef(Promise.resolve(true));
  const persist = React.useCallback((body: string) => {
    queue.current = queue.current.then(async () => {
      setStatus("Сохраняем…");
      const res = await fetch("/api/partner/setup/draft", {
        method: "PUT",
        body,
        headers: { "Content-Type": "application/json" },
        keepalive: body.length < 30000,
      }).catch(() => null);
      setStatus(res?.ok ? "Черновик сохранён" : "Не сохранено · повторить");
      return Boolean(res?.ok);
    });
    return queue.current;
  }, []);
  React.useEffect(() => {
    if (!open || slide !== -1 || state !== "form" || !mounted) return;
    const timer = setTimeout(() => void persist(serialized), 550);
    function flush() {
      clearTimeout(timer);
      void persist(serialized);
    }
    window.addEventListener("pagehide", flush);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
    };
  }, [serialized, persist, slide, state, mounted, open]);
  const customCount = React.useRef(0);

  React.useEffect(() => {
    go(0);
    setMounted(true);
    const params = new URLSearchParams(window.location.search);
    if (
      params.get("setup") !== "1" &&
      !hasSavedDraft.current &&
      window.localStorage.getItem(laterKey)
    )
      setOpen(false);
  }, [laterKey]);

  React.useEffect(() => {
    if (!open || !mounted) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open, mounted]);

  // The service list follows the specialties: new ones bring their usual services, the partner's edits stay.
  React.useEffect(() => {
    setServices((current) => {
      const templates = templatesFor(specialties).filter(
        (item) => !existingServices.some((saved) => saved.slug === item.id),
      );
      const kept = templates.map(
        (template) =>
          current.find((item) => item.id === template.id) ?? {
            ...template,
            on: false,
            price: "",
          },
      );
      return [
        ...kept,
        ...current.filter((item) => item.id.startsWith("custom-")),
      ];
    });
  }, [specialties, existingServices]);

  function toggle<T extends string>(list: T[], value: T): T[] {
    return list.includes(value)
      ? list.filter((item) => item !== value)
      : [...list, value];
  }

  function patch(index: number, changes: Partial<ServiceDraft>) {
    setServices((list) =>
      list.map((item, i) => (i === index ? { ...item, ...changes } : item)),
    );
  }

  function check(): string | null {
    const warning = appearanceWarning(dialog.current);
    if (warning) return warning;
    if (step === 0 && name.trim().length < 2)
      return "Введите название студии, лейбла или своё имя.";
    if (step === 1 && !specialties.length)
      return "Выберите хотя бы одно направление.";
    if (
      step === 3 &&
      services.some((service) => service.on && service.title.trim().length < 2)
    )
      return "Укажите название у каждой услуги.";
    if (step === 3 && services.filter((item) => item.on).length > 20)
      return "За один раз можно добавить до 20 услуг.";
    if (
      step === 3 &&
      services.some(
        (item) =>
          item.on &&
          !["quote", "free"].includes(item.priceType) &&
          (!priceOf(item) || Number(priceOf(item)) > 100000000),
      )
    )
      return "Укажите цену от 0,01 до 100 000 000 ₽ или выберите «По договорённости».";
    if (
      step === 3 &&
      services.some(
        ({ on, revisions }) =>
          on &&
          revisions !== undefined &&
          (!Number.isInteger(revisions) || revisions < 0 || revisions > 500),
      )
    )
      return "Число правок должно быть целым от 0 до 500.";
    if (dialog.current?.querySelector("[data-uploading=true]"))
      return "Дождись загрузки фотографии.";
    const key =
      step === 8
        ? "studio"
        : step === 9
          ? "portfolio"
          : step === 10
            ? "schedule"
            : null;
    if (key) {
      const valid = partnerDetailsSchema.safeParse({ [key]: details[key] });
      if (!valid.success) return valid.error.issues[0]?.message;
    }
    if (step === 6) {
      if (summary.trim().length < 3) return "Напишите пару слов о себе.";
      if (telegram.trim() && !telegramLink(telegram))
        return "Укажите Telegram как @ник или ссылку t.me.";
      if (vk.trim() && !vkLink(vk))
        return "Укажите VK как ссылку vk.com/имя.";
      if (
        submitForReview &&
        !telegram.trim() &&
        !vk.trim() &&
        !contactEmail.trim() &&
        !phone.trim()
      )
        return "Оставьте хотя бы один контакт.";
    }
    return null;
  }

  function next() {
    const problem = check();
    setError(problem);
    if (problem) return;
    setDirection("next");
    if (index < path.length - 1) setStep(path[index + 1]);
    else void save();
  }

  function back(target: number) {
    const warning = appearanceWarning(dialog.current);
    if (warning) return setError(warning);
    if (dialog.current?.querySelector("[data-uploading=true]"))
      return setError("Дождись загрузки фото.");
    setError(null);
    setDirection(path.indexOf(target) < index ? "back" : "next");
    setStep(target);
  }

  const answers: SetupAnswers = {
    brandName: name.trim(),
    // The same name as now means no change of address.
    requestedAddress: accountSlug && address !== accountSlug ? address : "",
    city: city.trim(),
    workMode,
    specialties: SPECIALTIES.filter((s) => specialties.includes(s)),
    artistsPerMonth: artists,
    releasesPerMonth: releases,
    experience: SETUP_EXPERIENCE.find((x) => x === experience) ?? null,
    genres: SETUP_GENRES.filter((x) => genres.includes(x)),
    survey,
    submitForReview,
    details: {
      ...details,
      studio: path.includes(8) ? details.studio : undefined,
    },
    country,
    languages: languages
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    socialLinks: links
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    replacePublicFields: true,
    services: services
      .filter((service) => service.on)
      .map((service) => ({
        id: service.id,
        title: service.title.trim(),
        category: service.category,
        summary: service.summary,
        priceType: service.priceType,
        amount: priceOf(service),
        turnaround: service.turnaround,
        currency: service.currency,
        requirements: service.requirements,
        included: service.included,
        revisions: service.revisions ?? null,
      })),
    logoUrl,
    coverUrl,
    summary: summary.trim(),
    bio: bio.trim(),
    telegram: telegram.trim(),
    email: contactEmail.trim(),
    phone: phone.trim(),
    vk: vk.trim(),
  };

  async function save() {
    setState("saving");
    setError(null);
    await queue.current;
    const response = await fetch("/api/partner/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(answers),
    }).catch(() => null);
    const result = await response?.json().catch(() => null);
    if (!response?.ok) {
      setState("form");
      setError(result?.error ?? "Не удалось сохранить. Попробуйте ещё раз.");
      return;
    }
    window.localStorage.removeItem(laterKey);
    setReview(result?.reviewStatus);
    setState("done");
  }

  async function later() {
    const warning = appearanceWarning(dialog.current);
    if (warning) return setError(warning);
    if (slide === -1 && !(await persist(serialized))) {
      setError("Черновик не сохранён. Проверь поля или соединение.");
      return;
    }
    window.localStorage.setItem(laterKey, "1");
    setOpen(false);
  }

  function finish(href?: string) {
    setOpen(false);
    // One full page load instead of push + refresh: two router actions at once can crash
    // the Next 14 router ("Rendered more hooks"), and the cabinet needs fresh server data anyway.
    window.location.assign(href ?? "/dashboard/partner");
  }

  if (!mounted || !open) return null;

  const body = (() => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-7">
            <label className={styles.label}>
              Название витрины
              <input
                className={field}
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ваше имя, студия или лейбл"
              />
            </label>
            {accountSlug ? (
              <PartnerAddressField name="setupAddress" current={accountSlug} value={address}
                pendingAddress={draft?.requestedAddress} onChange={setAddress} />
            ) : null}
            <PartnerShowcasePhotoField
              name="brandLogo"
              label="Публичный логотип"
              shape="square"
              value={logoUrl}
              onImages={(x) => setLogoUrl(x[0] ?? "")}
            />
            <label className={styles.label}>
              Страна
              <input
                className={field}
                maxLength={80}
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </label>
            <label className={styles.label}>
              Город <small>по желанию</small>
              <input
                className={field}
                value={city}
                maxLength={80}
                onChange={(event) => setCity(event.target.value)}
                placeholder="Например, Калининград"
              />
            </label>
            <label className={styles.label}>
              Языки общения через запятую
              <input
                className={field}
                maxLength={500}
                value={languages}
                onChange={(e) => setLanguages(e.target.value)}
              />
            </label>
            <Question title="Как ты работаешь?">
              <div className={styles.modes}>
                {WORK_MODES.map(({ id, label }, index) => {
                  const Icon = [Globe2, Mic2, Headphones][index];
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={workMode === id}
                      onClick={() => setWorkMode(id)}
                    >
                      <Icon size={22} aria-hidden />
                      {label}
                    </button>
                  );
                })}
              </div>
            </Question>
          </div>
        );
      case 1:
        return (
          <div className={styles.roles}>
            {SPECIALTIES.map((value) => {
              const on = specialties.includes(value);
              const examples = SETUP_SERVICE_TEMPLATES[value].map(
                (item) => item.title,
              );
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSpecialties(toggle(specialties, value))}
                >
                  <span className={styles.tick}>
                    {on && <Check size={16} aria-hidden />}
                  </span>
                  <span>
                    {value}
                    <small>
                      {examples.join(" · ") || "Добавьте свою услугу вручную"}
                    </small>
                    {value === "Студия звукозаписи" && (
                      <small>Откроется раздел «Моя студия»</small>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        );
      case 2:
      case 11:
        return (
          <PartnerSurvey
            value={survey}
            change={setSurvey}
            distribution={step === 11}
          />
        );
      case 8:
      case 9:
      case 10:
        return (
          <PartnerDetailsStep
            step={step === 8 ? "studio" : step === 9 ? "portfolio" : "schedule"}
            value={details}
            onChange={setDetails}
            brandName={name}
            city={city}
            services={services.filter((x) => x.on)}
            existingServices={existingServices}
            onTurnaround={(id, turnaround) =>
              patch(
                services.findIndex((x) => x.id === id),
                { turnaround },
              )
            }
          />
        );
      case 14:
        return (
          <div className={styles.review}>
            <PartnerAppearancePreview brand={name} />
            {path
              .filter((n) => ![12, 13, 14].includes(n))
              .map((n) => (
                <button key={n} onClick={() => back(n)}>
                  {STEPS[n]}
                  <span>
                    {(
                      {
                        0: name,
                        1: specialties.join(", "),
                        2: "Приватно",
                        3:
                          existingServices.length +
                          services.filter((x) => x.on).length,
                        4: summary,
                        5: connected,
                        6: [telegram, vk, phone, contactEmail]
                          .filter(Boolean)
                          .join(" · "),
                        7: "Проверить оформление",
                        8: details.studio?.title,
                        9: details.portfolio?.length,
                        10: details.schedule?.timezone,
                        11: "Приватно",
                      } as Record<number, string | number | undefined>
                    )[n] || "Можно настроить позже"}
                  </span>
                  <ArrowRight size={16} />
                </button>
              ))}
            <label>
              <input
                type="checkbox"
                checked={submitForReview}
                onChange={(e) => setSubmit(e.target.checked)}
              />{" "}
              Отправить витрину на модерацию после сохранения
            </label>
          </div>
        );
      case 3:
        return (
          <div className="space-y-4">
            {existingServices.length > 0 && (
              <p className={styles.note}>
                Уже добавлено услуг — {existingServices.length}. Их цены и сроки
                сохранятся. Изменить их можно в разделе «Витрина и услуги».
              </p>
            )}
            {existingServices.length > 0 && (
              <ul className={styles.saved}>
                {existingServices.map((item) => (
                  <li key={item.slug}>
                    <Check size={18} aria-hidden />
                    {item.title}
                  </li>
                ))}
              </ul>
            )}
            {services.map((service, index) => {
              const custom = service.id.startsWith("custom-");
              const source = SPECIALTIES.find((value) =>
                SETUP_SERVICE_TEMPLATES[value].some(
                  (item) => item.id === service.id,
                ),
              );
              const priced = !["quote", "free"].includes(service.priceType);
              return (
                <section className={styles.service} key={service.id}>
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={service.on}
                      onClick={() => patch(index, { on: !service.on })}
                      className="flex min-h-11 items-center gap-3 text-left font-semibold"
                    >
                      <span className={styles.tick}>
                        {service.on && <Check size={16} aria-hidden />}
                      </span>
                      <span className="break-words [overflow-wrap:anywhere]">
                        {service.title || "Новая услуга"}
                        <small>{source ?? "Своя услуга"}</small>
                      </span>
                    </button>
                    {custom && (
                      <button
                        type="button"
                        aria-label="Удалить услугу"
                        className="p-3"
                        onClick={() =>
                          setServices(services.filter((_, i) => i !== index))
                        }
                      >
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                  {service.on && (
                    <>
                      <div className={styles.terms}>
                        <label className={styles.label}>
                          Стоимость
                          <select
                            className={field}
                            value={service.priceType}
                            onChange={(event) =>
                              patch(index, {
                                priceType: event.target
                                  .value as ServiceDraft["priceType"],
                              })
                            }
                          >
                            {Object.entries(priceLabels).map(([id, label]) => (
                              <option key={id} value={id}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        {priced && (
                          <label className={styles.label}>
                            Цена, {service.currency ?? "RUB"}
                            <input
                              inputMode="decimal"
                              className={field}
                              value={service.price}
                              aria-label={`Цена: ${service.title}`}
                              onChange={(event) =>
                                patch(index, { price: event.target.value })
                              }
                            />
                          </label>
                        )}
                        <label className={styles.label}>
                          Срок
                          <input
                            className={field}
                            value={service.turnaround}
                            placeholder="Например, 3 дня"
                            maxLength={120}
                            onChange={(event) =>
                              patch(index, { turnaround: event.target.value })
                            }
                          />
                        </label>
                      </div>
                      <details open={custom}>
                        <summary>Название, описание, валюта и условия</summary>
                        <label className={styles.label}>
                          Название
                          <input
                            className={field}
                            value={service.title}
                            maxLength={120}
                            onChange={(event) =>
                              patch(index, { title: event.target.value })
                            }
                          />
                        </label>
                        <label className={styles.label}>
                          Описание
                          <textarea
                            className={area}
                            rows={2}
                            value={service.summary}
                            maxLength={240}
                            onChange={(event) =>
                              patch(index, { summary: event.target.value })
                            }
                          />
                        </label>
                        <label className={styles.label}>
                          Валюта
                          <select
                            className={field}
                            value={service.currency ?? "RUB"}
                            onChange={(e) =>
                              patch(index, {
                                currency: e.target
                                  .value as ServiceDraft["currency"],
                              })
                            }
                          >
                            {["RUB", "USD", "EUR"].map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                        </label>
                        <label className={styles.label}>
                          Что входит в стоимость
                          <input
                            className={field}
                            maxLength={2000}
                            value={service.included ?? ""}
                            onChange={(e) =>
                              patch(index, { included: e.target.value })
                            }
                          />
                        </label>
                        <label className={styles.label}>
                          Условия работы
                          <input
                            className={field}
                            maxLength={2000}
                            value={service.requirements ?? ""}
                            onChange={(e) =>
                              patch(index, { requirements: e.target.value })
                            }
                          />
                        </label>
                        <label className={styles.label}>
                          Количество правок
                          <input
                            className={field}
                            type="number"
                            min={0}
                            max={500}
                            value={service.revisions ?? ""}
                            onChange={(event) =>
                              patch(index, {
                                revisions:
                                  event.target.value === ""
                                    ? undefined
                                    : Number(event.target.value),
                              })
                            }
                          />
                        </label>
                      </details>
                    </>
                  )}
                </section>
              );
            })}
            <button
              type="button"
              onClick={() => {
                customCount.current += 1;
                setServices([
                  ...services,
                  {
                    id: `custom-${customCount.current}-${Date.now().toString(36)}`.slice(
                      0,
                      50,
                    ),
                    title: "",
                    category: "",
                    summary: "",
                    priceType: "fixed",
                    amount: null,
                    turnaround: "",
                    on: true,
                    price: "",
                  },
                ]);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 py-3.5 text-[14px] font-semibold text-white/70 transition hover:border-white/30 hover:text-white"
            >
              <Plus className="size-4" aria-hidden /> Добавить свою услугу
            </button>
          </div>
        );
      case 4:
        return (
          <div className="space-y-6">
            <Question title="Акцентный цвет витрины">
              <div className="flex flex-wrap gap-3">
                {SHOWCASE_ACCENTS.map((accent, i) => (
                  <button
                    key={accent}
                    type="button"
                    className="grid size-11 place-items-center rounded-full border border-white/30 text-white"
                    style={{ backgroundColor: accent }}
                    aria-label={
                      [
                        "Фиолетовый",
                        "Синий",
                        "Изумрудный",
                        "Терракотовый",
                        "Розовый",
                      ][i]
                    }
                    aria-pressed={
                      (details.accent ??
                        draft?.accent ??
                        SHOWCASE_ACCENTS[0]) === accent
                    }
                    onClick={() => setDetails({ ...details, accent })}
                  >
                    {(details.accent ??
                      draft?.accent ??
                      SHOWCASE_ACCENTS[0]) === accent && <Check size={18} />}
                  </button>
                ))}
              </div>
            </Question>
            <div className="grid gap-5 sm:grid-cols-[1fr_1.8fr]">
              <PartnerShowcasePhotoField
                name="setupLogo"
                label="Логотип"
                hint="Квадрат, от 400×400"
                shape="square"
                value={logoUrl}
                onImages={(x) => setLogoUrl(x[0] ?? "")}
              />
              <PartnerShowcasePhotoField
                name="setupCover"
                label="Обложка"
                hint="Фото студии или работы, 1600×900"
                value={coverUrl}
                onImages={(x) => setCoverUrl(x[0] ?? "")}
              />
            </div>
          </div>
        );
      case 5:
        return (
          <div className="space-y-4">
            <PartnerConnectChannels onboarding onStarted={setChannelStarted} />
            {legacy && (
              <aside className={styles.connectCollection} aria-label="Коллекция Partner Connect">
                <div>
                  <h2>Коллекция Partner Connect</h2>
                  <p>Проверенное подключение канала, заказы и выпущенные релизы внешних клиентов попадают в твою профессиональную историю. Прогресс виден в карьере партнёра.</p>
                </div>
                <div aria-hidden="true">
                  {["P062", "P064", "P067"].map(id => {
                    const award = getAchievement(id);
                    return award && <LegacyEmblem key={id} icon={award.icon} rarity={award.rarity} size={48} still title={award.title}/>;
                  })}
                </div>
              </aside>
            )}
            <p className={styles.later}>
              <strong>Можно пропустить.</strong> Telegram и VK подключаются в
              любой момент: <em>Настройки → Связь с клиентами</em>. Пока канал
              не подключён, клиенты оставляют заявки на витрине.
            </p>
          </div>
        );
      default:
        return (
          <div className="space-y-7">
            <label className={styles.label}>
              Строка под названием
              <textarea
                rows={2}
                className={area}
                value={summary}
                maxLength={200}
                onChange={(event) => setSummary(event.target.value)}
              />
            </label>
            <div>
              <label className={styles.label}>
                Описание для артистов
                <textarea
                  rows={5}
                  className={area}
                  value={bio}
                  maxLength={4000}
                  onChange={(event) => setBio(event.target.value)}
                />
              </label>
              <p className={styles.note}>
                {editedBio === undefined
                  ? "Описание составлено автоматически по вашим ответам. Измените его здесь или вернитесь к вопросам."
                  : "Сейчас показан ваш текст. При изменении ответов он останется прежним."}
              </p>
              {(editedBio !== undefined || editedSummary !== undefined) && (
                <button
                  type="button"
                  className={styles.reset}
                  onClick={() => {
                    setSummary(undefined);
                    setBio(undefined);
                  }}
                >
                  <RotateCcw size={16} aria-hidden /> Заменить оба текста
                  вариантом из анкеты
                </button>
              )}
            </div>
            <Question title="Опыт на витрине">
              <Chips
                options={asOptions(SETUP_EXPERIENCE)}
                selected={experience ? [experience] : []}
                onToggle={(v) => setExperience(v === experience ? null : v)}
              />
            </Question>
            <Question title="Жанры">
              <Chips
                options={asOptions(SETUP_GENRES)}
                selected={genres}
                onToggle={(v) => setGenres(toggle(genres, v))}
              />
            </Question>
            <label className={styles.label}>
              Сайт и соцсети · по одной HTTPS-ссылке в строке
              <textarea
                className={area}
                rows={2}
                maxLength={5100}
                value={links}
                onChange={(e) => setLinks(e.target.value)}
              />
            </label>
            <Question
              title="Контакты для клиентов"
              hint="Для модерации нужен способ связи. После публикации все заполненные контакты будут видны на витрине."
            >
              <label className={styles.label}>
                Электронная почта
                <input
                  className={field}
                  value={contactEmail}
                  type="email"
                  maxLength={200}
                  onChange={(event) => setContactEmail(event.target.value)}
                  placeholder="hello@example.com"
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={styles.label}>
                  Telegram
                  <input
                    className={field}
                    value={telegram}
                    maxLength={64}
                    onChange={(event) => setTelegram(event.target.value)}
                    placeholder="@username"
                  />
                </label>
                <label className={styles.label}>
                  VK
                  <input
                    className={field}
                    value={vk}
                    maxLength={100}
                    onChange={(event) => setVk(event.target.value)}
                    placeholder="vk.com/yourstudio"
                  />
                </label>
                <label className={styles.label}>
                  Телефон
                  <input
                    className={field}
                    value={phone}
                    type="tel"
                    maxLength={32}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="+7 900 000 00 00"
                  />
                </label>
              </div>
            </Question>
          </div>
        );
    }
  })();

  const expanded = preview !== "inline";
  const showPreview = [0, 3, 4, 6, 9, 10, 14].includes(step);
  const optional = !REQUIRED_STEPS.includes(step);
  const active = services.filter((item) => item.on);
  const card = (
    <PartnerLiveShowcase
      data={previewData}
      answers={answers}
      draft={draft}
      view={preview}
      change={setPreview}
    />
  );
  return createPortal(
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="partner-setup-title"
      onCancel={(event) => {
        event.preventDefault();
        if (expanded) setPreview("inline");
        else if (state === "form") void later();
      }}
    >
      {slide >= 0 ? (
        <PartnerIntro
          slide={slide}
          go={go}
          resume={saved ? STEPS[step] : undefined}
          start={() => go(-1)}
          later={later}
        />
      ) : state !== "form" ? (
        <section className={styles.done} role="status">
          <RecordArt />
          <h1 className={styles.title} id="partner-setup-title">
            {state === "saving"
              ? "Создаём твоё профессиональное пространство…"
              : "Добро пожаловать, " + name + "."}
          </h1>
          {state === "saving" ? (
            <p>Сохраняем профиль, витрину и услуги…</p>
          ) : (
            <>
              <p>Твоё дело начинается здесь</p>
              <small>
                {review === "pending"
                  ? "Витрина на проверке"
                  : "Изменения сохранены. Статус витрины доступен в кабинете."}
              </small>
              <button className={styles.primary} onClick={() => finish()}>
                Перейти в мой кабинет <ArrowRight size={18} />
              </button>
            </>
          )}
        </section>
      ) : (
        <div className={styles.main} data-full={preview === "full"}>
          <header className={styles.top}>
            <span>
              {index + 1} из {path.length} · {STEPS[step]}
              {optional && <em className={styles.optional}>необязательно</em>}
            </span>
            <div className={styles.topActions}>
              <a href={TEAM_TELEGRAM_URL} target="_blank" rel="noopener noreferrer">Связь с нами</a>
              <button onClick={() => void later()}>Заполнить позже</button>
            </div>
            <div className={styles.progress}>
              {path.map((n, i) => (
                <span key={n} data-active={i <= index} />
              ))}
            </div>
          </header>
          <div ref={panel} tabIndex={-1} className={styles.body}>
            <div
              key={step}
              className={styles.content}
              data-split={showPreview}
              data-dir={direction}
            >
              <section hidden={expanded}>
                <h1 id="partner-setup-title" className={styles.title}>
                  {titles[step]}
                </h1>
                <p className={styles.intro}>{hints[step]}</p>
                {showPreview && (
                  <button
                    className={styles.peek}
                    onClick={() => setPreview("mobile")}
                  >
                    Предпросмотр витрины
                  </button>
                )}
                {body}
              </section>
              {showPreview && card}
            </div>
          </div>
          <footer className={styles.footer} hidden={expanded}>
            {error && <p role="alert">{error}</p>}
            <button onClick={() => (index ? back(path[index - 1]) : go(0))}>
              <ArrowLeft size={17} /> Назад
            </button>
            {/* Autosave is silent: the footer only speaks up when a draft could not be saved, with a retry. */}
            {status.startsWith("Не сохранено") && (
              <button
                data-error
                className={styles.status}
                onClick={() => void persist(serialized)}
              >
                {status}
              </button>
            )}
            {optional && step !== 5 && (
              <button
                onClick={() => {
                  if (step === 3 && active.length)
                    setServices(services.map((x) => ({ ...x, on: false })));
                  if (step === 10) setDetails({ ...details, schedule: undefined });
                  next();
                }}
              >
                Пропустить
              </button>
            )}
            <button className={styles.primary} onClick={next}>
              {step === 14
                ? "Готово. Создать моё пространство"
                : step === 5 && !channelStarted
                  ? "Подключить позже"
                  : "Дальше"}
              <ArrowRight size={18} />
            </button>
          </footer>
        </div>
      )}
    </dialog>,
    document.body,
  );
}
