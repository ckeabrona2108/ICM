export type CabinetReleaseStatus =
  | "draft"
  | "pending_verification"
  | "moderation"
  | "changes_required"
  | "rejected"
  | "approved"
  | "distributed"
  | "dsp_confirmed"
  | "archived";

export interface CabinetTrackPerson {
  name: string;
  role: string;
}

export interface CabinetTrack {
  num: number;
  title: string;
  duration: string;
  subtitle?: string;
  audioUrl?: string | null;
  /** Set only when a file is really attached to the track itself (`audioUrl` may be a guess for old releases). */
  storedAudioUrl?: string | null;
  isrc?: string | null;
  partnerCode?: string | null;
  trackPersons?: CabinetTrackPerson[];
  contributors?: unknown;
  copyrightPct?: string | null;
  relatedRightsPct?: string | null;
  previewStart?: string | null;
  focusTrack?: boolean;
  versionExplicit?: boolean;
  metadataLanguage?: string | null;
  durationSec?: number | null;
}

export interface ModerationRemark {
  field: string;
  message: string;
  section?: string;
}

export interface CabinetRelease {
  id: string;
  number: number;
  coverUrl: string;
  coverUrlCandidates?: string[];
  cover?: string;
  title?: string;
  artist?: string;
  upc: string;
  isrc?: string;
  label: string;
  createdAt?: string;
  /** How sure we are of `createdAt`: old releases have no recorded date. */
  createdAtPrecision?: "exact" | "about" | "before";
  preorderDate: string;
  releaseDate: string;
  startDate: string;
  type?: "single" | "ep" | "album";
  territories: string;
  territoriesCount?: number;
  platforms: string;
  platformsCount?: number;
  genre: string;
  status: CabinetReleaseStatus;
  paid: boolean;
  paymentKind?: "paid" | "subscription" | "unpaid" | "partner_code" | "free_first_release" | "referral_bonus";
  paymentLabel?: string;
  paymentUsage?: string | null;
  paymentPlan?: "STANDARD" | "PRO" | "ENTERPRISE" | null;
  /** "Ваша доля 90 / 95 / 100%"; absent for contract, individual and label rates. */
  share?: import("@/lib/release-share").ReleaseShare | null;
  /** Came to us by a catalogue transfer: never paid or moderated here, so it says «Перенесён» instead. */
  transferred?: boolean;
  /** Sent on by the artist's label: his to look at, the label's to change or remove. */
  labelRelease?: boolean;
  tracks: CabinetTrack[];
  moderationStep?: 1 | 2 | 3 | 4;
  releaseCatalogId?: string;
  moderationStatusTag?: string;
  moderationStarted?: boolean;
  /** A moderator took the release in work: it cannot be changed or withdrawn until their decision. */
  moderationClaimed?: boolean;
  /** The artist withdrew it from the moderation queue themselves (not a moderator's return). */
  moderationWithdrawn?: boolean;
  /** Edits of a release already in the stores sent to re-moderation; gone once moderation is over. */
  remoderation?: boolean;
  moderationRemarks?: ModerationRemark[];
  moderationReturnedAt?: string;
  /** ISO time the moderators got the current version (sent, or paid later): late moderation counts from it. */
  moderationSentAt?: string;
  rejectionReason?: string;
  priority?: boolean;
  deletionStatus?: "requested" | "deleted" | "restored";
  deletionRequestedAt?: string;
  earlyRussiaStart?: boolean;
  submissionData?: unknown;
  /** Video shots an admin rejected that the artist still has to replace. */
  videoShotRejections?: Array<{ trackId: string; trackNumber: number; trackTitle: string; message: string }>;
  /** Tracks with their database ids, for adding a video shot to a released one. */
  videoShotTracks?: Array<{ trackId: string; num: number; title: string; hasShot: boolean }>;
  sceneShowcase?: import("@/lib/scene-showcase-state").SceneShowcaseState;
}
