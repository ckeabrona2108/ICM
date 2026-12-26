import type {
  FinanceReportStatus,
  PayoutRequestInput,
  PayoutValidationIssue
} from "@/lib/finance-policy";
import type {
  ReleaseLifecycleStatus,
  ReleaseSubmissionData,
  ReleaseValidationIssue
} from "@/lib/release-policy";
import type { AdminReleaseDetails } from "@/lib/admin-data";
import type {
  AdminUserProfileDetails,
  AdminUsersListResult
} from "@/lib/admin-user-service";
import type { UserFinanceView } from "@/lib/finance-service";
import type { UserReportItem } from "@/lib/report-service";
import type { UserSubscriptionView } from "@/lib/subscription-service";

export interface ApiErrorResponse {
  error: string;
}

export type SupportTicketStatusValue = "OPEN" | "IN_PROGRESS" | "WAITING_USER" | "CLOSED";
export type SupportMessageSenderType = "USER" | "ADMIN";

export interface SupportTicketMessageResponse {
  id: string;
  ticketId: string;
  senderType: SupportMessageSenderType;
  body: string;
  createdAt: string;
}

export interface SupportTicketResponse {
  id: string;
  subject: string;
  status: SupportTicketStatusValue;
  userId: string;
  userName: string;
  userEmail: string;
  createdAt: string;
  updatedAt: string;
  lastMessage?: string;
  messages?: SupportTicketMessageResponse[];
  release?: import("@/lib/support-release-request").SupportReleaseContext | null;
  /** Set for tickets of partner accounts: they are answered first. */
  partnerBrand?: string | null;
  /** The artist removed it from their own list; only admins see it now. */
  hiddenByUser?: boolean;
}

export interface CreateSupportTicketRequest {
  subject: string;
  body: string;
}

/** A ticket about one of the artist's releases; subject and first message are built on the server. */
export interface CreateSupportReleaseTicketRequest {
  releaseRequest: import("@/lib/support-release-request").SupportReleaseRequestInput;
}

export interface SupportReleaseOption {
  id: string;
  title: string;
  artist: string;
  upc: string | null;
  coverUrl: string | null;
  releaseDate: string | null;
  group: "accepted" | "moderation";
  statusLabel: string;
}

export interface SupportReleaseOptionsResponse {
  releases: SupportReleaseOption[];
}

export interface AddSupportTicketMessageRequest {
  body: string;
}

export interface UpdateSupportTicketStatusRequest {
  status: SupportTicketStatusValue;
}

export interface SupportTicketListResponse {
  tickets: SupportTicketResponse[];
}

export interface SupportTicketMutationResponse {
  ok: true;
  ticket: SupportTicketResponse;
}

export interface SupportUnreadCountResponse {
  count: number;
}

export interface DirectMessageResponse {
  id: string;
  conversationId: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  isOwn: boolean;
  deletedForEveryone: boolean;
}

export interface DirectConversationParticipantResponse {
  id: string;
  name: string;
  avatarUrl: string | null;
  profileType: "artist" | "producer" | "group" | "label";
}

export interface DirectConversationResponse {
  id: string;
  participant: DirectConversationParticipantResponse;
  updatedAt: string;
  unreadCount: number;
  lastMessage: string | null;
  messages: DirectMessageResponse[];
}

export interface DirectConversationListResponse {
  conversations: DirectConversationResponse[];
}

export interface SendDirectMessageRequest {
  recipientSlug: string;
  body: string;
}

export interface SendDirectMessageResponse {
  ok: true;
  conversation: DirectConversationResponse;
}

export type DashboardNotificationKind =
  | "release_approved"
  | "release_rejected"
  | "release_changes_required"
  | "report_ready"
  | "report_changes_requested"
  | "report_agreed"
  | "report_confirm_reminder"
  | "payout_requested"
  | "payout_paid"
  | "payout_rejected"
  | "support_reply"
  | "direct_message"
  | "artist_release_published"
  | "artist_post_published"
  | "artist_post_liked"
  | "artist_post_commented"
  | "collaboration_response_received"
  | "artist_post_comment_reacted"
  | "artist_release_liked"
  | "artist_release_commented"
  | "artist_release_comment_reacted"
  | "artist_profile_followed"
  | "release_promo_status"
  | "release_payment_transferred"
  | "account_contract_approved"
  | "account_contract_rejected"
  | "partner_request_confirmed"
  | "partner_showcase_review" | "partner_project_update";

export interface DashboardNotificationItemResponse {
  id: string;
  kind: DashboardNotificationKind;
  title: string;
  message: string;
  href: string;
  createdAt: string;
  isUnread: boolean;
}

export interface DashboardNotificationsResponse {
  unreadCount: number;
  items: DashboardNotificationItemResponse[];
}

export interface ModerationRemark {
  field: string;
  message: string;
  section?: string;
}

export interface ReleaseSubmitRequest {
  mode: "new" | "edit";
  releaseId?: string;
  currentStatus?: ReleaseLifecycleStatus;
  moderationStarted?: boolean;
  // Use the free first single instead of the subscription or a payment.
  useFreeRelease?: boolean;
  /** Send this release with one bonus release earned for paying friends. */
  useReferralBonus?: boolean;
  data: ReleaseSubmissionData;
}

export interface ReleaseSubmitSuccessResponse {
  ok: true;
  releaseId?: string;
  nextStatus: ReleaseLifecycleStatus;
  message: string;
  // Set when the free first single was requested but did not apply; the release went the usual way.
  freeReleaseFallback?: string;
}

export interface AdminCountsResponse {
  verification_pending: number;
  releases_moderation: number;
  releases_pending_verification: number;
}

export interface ReleaseSubmitFailureResponse {
  ok: false;
  errors: ReleaseValidationIssue[];
  errors_by_step?: {
    release_info?: ReleaseValidationIssue[];
    tracks?: ReleaseValidationIssue[];
    stores?: ReleaseValidationIssue[];
    pricing?: ReleaseValidationIssue[];
  };
}

export interface ReleaseDraftSaveRequest {
  releaseId?: string;
  /** New draft only: the approved release this draft is an edited copy of. */
  copyOfReleaseId?: string;
  data: ReleaseSubmissionData;
}

export interface ReleaseDraftSaveResponse {
  ok: true;
  releaseId: string;
  draftsCount: number;
  message: string;
}

export interface ReleaseDraftSaveFailureResponse {
  ok: false;
  errors: Array<{
    code: string;
    field: string;
    message: string;
  }>;
}

export interface ReleaseDraftDeleteResponse {
  ok: true;
  releaseId: string;
  draftsCount: number;
  message: string;
}

export interface ReleaseDraftDeleteFailureResponse {
  ok: false;
  errors: Array<{
    code: string;
    field: string;
    message: string;
  }>;
}

export interface CurrentUserProfileResponse {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  artistProfileType: import("@/lib/artist-profile-type").ArtistProfileType;
  royaltyBalance: number;
  aiTokenBalance: number;
  currentPlan: "FREE" | "STANDARD" | "PRO" | "ENTERPRISE";
  hasActiveSubscription: boolean;
  hasAiStudioAccess: boolean;
  verification: import("@/lib/contract-verification-shared").ContractStatusPayload;
}

export interface AiStudioModelOptionResponse {
  id: string;
  label: string;
  provider: string;
  task: string;
  supportsReference: boolean;
  supportsAudio: boolean;
  supportsVideo: boolean;
  supportsImage: boolean;
  recommended: boolean;
  priceTokens?: number;
  inputType?: string | null;
}

export interface AiStudioModelCatalogResponse {
  source: "backend" | "database";
  provider: string;
  configured: boolean;
  sections: {
    chat: AiStudioModelOptionResponse[];
    image: AiStudioModelOptionResponse[];
    video: AiStudioModelOptionResponse[];
    audio: AiStudioModelOptionResponse[];
  };
}

export interface AiTokenPackageResponse {
  id: string;
  /** A fixed package, or «custom:<rub>» for a top-up of any sum. */
  code: string;
  name: string;
  tokenAmount: number;
  bonusTokens: number;
  priceRub: number;
  active: boolean;
}

export interface AiTokenTransactionResponse {
  id: string;
  userId: string;
  packageCode: string | null;
  type: string;
  amountTokens: number;
  amountRub: number | null;
  balanceAfter: number;
  description: string | null;
  createdAt: string;
}

export interface AiStudioGenerateReferenceFile {
  name: string;
  kind: "image" | "audio";
  size: number;
  uploadId?: string;
  storageKey?: string;
  url?: string;
}

export interface AiStudioGenerateRequest {
  section: "chat" | "image" | "video" | "audio";
  prompt: string;
  modelId: string;
  parameters: Record<string, string>;
  referenceFiles: AiStudioGenerateReferenceFile[];
  mode?: string;
  priority?: string;
  earlyAccess?: boolean;
}

export interface AiStudioGenerateResponse {
  success: true;
  newBalance: number;
  transactionId: string;
  assistantText?: string | null;
  previewUrl?: string | null;
  generation: {
    id: string;
    section: string;
    modelCode: string;
    prompt: string;
    status: string;
    costTokens: number;
    resultUrl: string | null;
    createdAt: string;
  } | null;
}

export interface AiStudioChatThreadResponse {
  id: string;
  title: string;
  modelCode: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  messageCount: number;
  lastMessagePreview: string | null;
}

export interface AiStudioChatMessageResponse {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  modelCode: string | null;
  createdAt: string;
}

export interface AiStudioChatSendRequest {
  threadId?: string | null;
  modelId: string;
  prompt: string;
}

export interface AiStudioChatSendResponse {
  success: true;
  newBalance: number;
  transactionId: string;
  thread: AiStudioChatThreadResponse;
  userMessage: AiStudioChatMessageResponse;
  assistantMessage: AiStudioChatMessageResponse;
}

export interface UpdateCurrentUserProfileRequest {
  name: string;
  artistProfileType?: import("@/lib/artist-profile-type").ArtistProfileType;
}

export interface UpdateCurrentUserAvatarRequest {
  imageDataUrl: string;
}

export interface CancelModerationRequest {
  releaseId: string;
  currentStatus: ReleaseLifecycleStatus;
  moderationStarted?: boolean;
}

export interface CancelModerationSuccessResponse {
  ok: true;
  releaseId: string;
  nextStatus: "changes_required";
  message: string;
}

export interface CancelModerationFailureResponse {
  ok: false;
  errors: Array<{
    code: string;
    field: string;
    message: string;
  }>;
}

export interface AdminReleaseDecisionRequest {
  releaseId: string;
  action: "approve" | "request_changes" | "reject";
  upc?: string;
  comment?: string;
  remarks?: ModerationRemark[];
}

export interface AdminReleaseDecisionResponse {
  ok: true;
  releaseId: string;
  status: "approved" | "changes_required" | "rejected";
  message: string;
  remarks?: ModerationRemark[];
}

export interface AdminReleaseListResponse {
  releases: AdminReleaseDetails[];
}

export interface AdminReleaseFileDownloadResponse {
  ok: true;
  fileId: string;
  downloadUrl: string;
}

export interface AdminReleaseDetailsResponse {
  id: string;
  status: string;
  payment_status: string;
  payment_label?: string;
  payment_usage?: string | null;
  payment_plan?: "STANDARD" | "PRO" | "ENTERPRISE" | null;
  /** Admin-only: how this release's royalties are commissioned. */
  commission_basis?: string | null;
  /** A paid release of the same artist sent back for changes that this unpaid one duplicates. */
  paid_twin?: { id: string; title: string; match: "upc" | "title" } | null;
  /** The release whose payment was moved here. */
  payment_transferred_from?: { id: string; title: string } | null;
  priority: boolean;
  media_health?: {
    broken_cover: boolean;
    broken_audio_tracks: number;
  };
  cover: {
    url: string;
    storage_key?: string | null;
    download_url: string | null;
    candidate_urls?: string[];
    diagnosis?: {
      status: "ok" | "missing_file" | "broken_db_path" | "access_denied" | "no_preview";
      label: string;
      message: string;
      storage_key: string | null;
      resolved_url: string | null;
      suggested_storage_key: string | null;
      suggested_source: "root_filename" | "sibling_folder" | null;
      suggested_ambiguous: boolean;
    };
  };
  release: {
    metadata_language: string;
    title: string;
    subtitle: string;
    genre: string;
    release_type: string;
    label: string;
    upc: string;
    dates: {
      preorder_date: string;
      start_date: string;
      release_date: string;
    };
    territories: {
      mode: string;
      label: string;
      count: number;
      countries: string[];
    };
    platforms: {
      count: number;
      selected_codes: string[];
      names: string[];
    };
    roles: {
      performers: string[];
      feats: string[];
      remixers: string[];
      coPerformers: string[];
      producers: string[];
      musicAuthors: string[];
      lyricsAuthors: string[];
    };
    settings: {
      early_russia_start: boolean;
      real_time_delivery: boolean;
      yandex_pre_release_date: string;
      /** Empty: the common start date. */
      vk_start_date?: string;
      vk_start_time?: string;
      vk_pre_save?: boolean;
      vk_pre_save_date?: string;
    };
  };
  tracks: Array<{
    id: string;
    title: string;
    subtitle: string;
    identification: {
      isrc: string;
      partner_code: string;
    };
    track_roles: {
      performers: string[];
      feats: string[];
      remixers: string[];
      coPerformers: string[];
      producers: string[];
      musicAuthors: string[];
      lyricsAuthors: string[];
    };
    rights: {
      copyright_pct: string | number | null;
      related_rights_pct: string | number | null;
    };
    additional: {
      preview_start: string;
      instant_gratification: boolean;
      focus_track: boolean;
    };
    version: {
      explicit: boolean;
      live: boolean;
      cover: boolean;
      remix: boolean;
      instrumental: boolean;
    };
    usage: {
      metadata_language: string;
    };
    duration_sec: number;
    files: {
      audio: {
        file_name: string | null;
        url: string | null;
        download_url: string | null;
        diagnosis?: {
          status: "ok" | "missing_file" | "broken_db_path" | "access_denied" | "no_preview";
          label: string;
          message: string;
          storage_key: string | null;
          resolved_url: string | null;
          suggested_storage_key: string | null;
          suggested_source: "root_filename" | "sibling_folder" | null;
          suggested_ambiguous: boolean;
        };
      };
      text: {
        file_name: string | null;
        url: string | null;
        download_url: string | null;
      };
      karaoke: {
        file_name: string | null;
        url: string | null;
        download_url: string | null;
      };
      video_shot: {
        file_name: string | null;
        url: string | null;
        download_url: string | null;
      };
      video_clip: {
        file_name: string | null;
        url: string | null;
        download_url: string | null;
      };
    };
    raw_commentary: {
      lyrics: string;
    };
  }>;
  comment: string;
  extras: {
    lyrics: string | null;
    karaoke: string | null;
    video_shot: Record<string, unknown> | null;
    video_clip: Record<string, unknown> | null;
    additional: Record<string, unknown> | null;
  };
  created_at: string;
  submitted_to_moderation_at: string;
}

export type AdminUsersListResponse = AdminUsersListResult;

export interface AdminUserProfileResponse {
  user: AdminUserProfileDetails;
}

export type AdminUserFinanceResponse = UserFinanceView;

export interface AdminUserReportsResponse {
  reports: UserReportItem[];
}

export interface AdminUserSubscriptionResponse {
  subscription: UserSubscriptionView | null;
}

export type PayoutRequestBody = PayoutRequestInput;

export interface PayoutRequestSuccessResponse {
  ok: true;
  payoutRequestId: string;
  message: string;
}

export interface PayoutRequestFailureResponse {
  ok: false;
  errors: PayoutValidationIssue[];
}

export interface FinanceReportAgreementRequest {
  reportId: string;
  decision?: "agree" | "reject";
  comment?: string;
}

export interface FinanceReportAgreementResponse {
  ok: true;
  reportId: string;
  nextStatus: FinanceReportStatus;
  message?: string;
}

export interface SubscriptionCheckoutRequest {
  tariffId: "standard" | "pro" | "enterprise";
  billingPeriod?: "monthly" | "yearly";
  returnUrl?: string;
}

export interface SubscriptionCheckoutResponse {
  ok: true;
  paymentId: string;
  providerPaymentId: string;
  confirmationUrl: string;
}

export interface TelegramCreateBonusTokenResponse {
  ok: boolean;
  token?: string;
  telegramLink?: string;
  expiresAt?: string;
  status?: "alreadyActivated";
  proUntil?: string | null;
  message?: string;
}

export interface TelegramActivateProRequest {
  token: string;
  telegramId: string;
  telegramUsername?: string;
}

export interface TelegramActivateProResponse {
  ok: boolean;
  status: "success" | "alreadyActivated" | "invalidToken" | "expired";
  proUntil?: string | null;
  message?: string;
}

export interface TelegramBonusStatusResponse {
  activated: boolean;
  proUntil?: string;
}

export interface SubscriptionLimitsResponse {
  releasesLimit: number | null;
  aiDayLimit: number | null;
  aiMonthLimit: number | null;
  aiEnabled: boolean;
}

export interface SubscriptionUsageCountersResponse {
  periodStart: string | null;
  periodEnd: string | null;
  releasesUsed: number;
  aiDayUsed: number;
  aiMonthUsed: number;
  lastAiResetDay: string | null;
}

export interface SubscriptionOverviewResponse {
  plan: "STANDARD" | "PRO" | "ENTERPRISE";
  currentPlan: "STANDARD" | "PRO" | "ENTERPRISE" | null;
  hasActiveSubscription: boolean;
  status: "active" | "none";
  startedAt: string | null;
  endsAt: string | null;
  countdownDays: number | null;
  shouldNotifyExpiry: boolean;
  limits: SubscriptionLimitsResponse;
  usage: SubscriptionUsageCountersResponse;
}

export interface SubscriptionStateResponse {
  has_active_subscription: boolean;
  current_plan: "standard" | "pro" | "enterprise" | null;
  status: "active" | "none";
  ends_at: string | null;
  days_left: number | null;
  features: {
    releases_limit: number | null;
    ai_day_limit: number | null;
    ai_month_limit: number | null;
    ai_enabled: boolean;
  };
  subscription: SubscriptionOverviewResponse;
}

export interface AnalyticsImportResponse {
  ok: true;
  result: {
    sourceFileName: string;
    reportDate: string;
    totalCsvRows: number;
    groupedRows: number;
    matchedRows: number;
    unmatchedRows: number;
    touchedUsersCount: number;
    touchedReleasesCount: number;
    platformsCount: number;
    rowsWithUnknownPlatform: number;
    topPlatform: string | null;
  };
}

export interface AnalyticsOverviewChartPointResponse {
  date: string;
  streams: number;
  pay_streams: number;
}

export interface AnalyticsPlatformsChartPointResponse {
  date: string;
  values: Array<{
    platform: string;
    streams: number;
    pay_streams: number;
  }>;
}

export interface AnalyticsOverviewResponse {
  /** Periods the artist does have plays in; sent only when the chosen one is empty. */
  periods_with_plays?: number[];
  total_streams: number;
  total_pay_streams: number;
  streams_change_percent: number | null;
  pay_streams_change_percent: number | null;
  latest_report_date: string | null;
  top_platform: string | null;
  platforms_count: number;
  platforms_breakdown: Array<{
    platform: string;
    streams: number;
    pay_streams: number;
    share_percent: number;
    change_percent: number | null;
  }>;
  chart: AnalyticsOverviewChartPointResponse[];
  platforms_chart: AnalyticsPlatformsChartPointResponse[];
}

export interface AnalyticsReleaseListItemResponse {
  release_id: string;
  title: string;
  artist: string;
  upc: string;
  streams: number;
  pay_streams: number;
  change_percent: number | null;
  trend: "up" | "down" | "flat" | "new";
}

export interface AnalyticsAudienceItemResponse {
  value: string;
  label: string;
  streams: number;
  pay_streams: number;
}

export interface AnalyticsAudienceApiResponse {
  latest_report_date: string | null;
  tracks: Array<{
    key: string;
    track_id: string | null;
    isrc: string | null;
    title: string;
    release_id: string;
    release_title: string;
    streams: number;
    pay_streams: number;
  }>;
  audience: {
    age: AnalyticsAudienceItemResponse[];
    gender: AnalyticsAudienceItemResponse[];
    device: AnalyticsAudienceItemResponse[];
    os: AnalyticsAudienceItemResponse[];
  };
}

export interface AnalyticsTableRowResponse {
  key: string;
  release_id: string | null;
  /** Release or track name; null when the table is grouped without content. */
  title: string | null;
  release_title: string | null;
  artist: string | null;
  upc: string | null;
  isrc: string | null;
  country: string | null;
  platform: string | null;
  date: string | null;
  /** The chosen listener columns; null when the report has none for this row. */
  audience: Partial<Record<"device" | "os" | "age" | "gender", string | null>>;
  streams: number;
  pay_streams: number;
}

export interface AnalyticsTableApiResponse {
  breakdowns: Array<"country" | "platform" | "date" | "device" | "os" | "age" | "gender">;
  rows: AnalyticsTableRowResponse[];
  /** True when some plays came without the chosen listener columns. */
  incomplete: boolean;
  /** More than rows.length when only the biggest rows were sent. */
  total_rows: number;
  from: string | null;
  to: string | null;
}

export interface AnalyticsCountriesResponse {
  latest_report_date: string | null;
  countries_breakdown: Array<{
    country: string;
    streams: number;
    pay_streams: number;
  }>;
}

export interface AnalyticsReleaseDetailsResponse {
  release_id: string;
  title: string;
  artist: string;
  upc: string;
  total_streams: number;
  total_pay_streams: number;
  streams_change_percent: number | null;
  pay_streams_change_percent: number | null;
  latest_report_date: string | null;
  countries_breakdown: Array<{
    country: string;
    streams: number;
    pay_streams: number;
  }>;
  chart: AnalyticsOverviewChartPointResponse[];
}

export interface AnalyticsAiFindingResponse {
  title: string;
  details: string;
  based_on: string;
}

export interface AnalyticsAiRecommendationResponse {
  title: string;
  details: string;
  priority: "high" | "medium" | "low";
}

export interface AnalyticsAiRiskResponse {
  title: string;
  details: string;
}

export interface AnalyticsAiBestPerformingResponse {
  release: string | null;
  track: string | null;
  country: string | null;
  platform: string | null;
  genre: string | null;
}

export interface AnalyticsAiResponsePayload {
  summary: string;
  key_findings: AnalyticsAiFindingResponse[];
  recommendations: AnalyticsAiRecommendationResponse[];
  risks: AnalyticsAiRiskResponse[];
  next_steps: string[];
  best_performing: AnalyticsAiBestPerformingResponse;
}

export interface AnalyticsAiInsightResponse {
  id: string;
  status: "processing" | "success" | "failed";
  period_days: number;
  filters_hash: string;
  question: string | null;
  created_at: string;
  updated_at: string;
  error_message: string | null;
  response: AnalyticsAiResponsePayload | null;
}

export interface AnalyticsAiAnalyzeResponse {
  status: "processing" | "success" | "failed" | "cached" | "rate_limited";
  insight: AnalyticsAiInsightResponse | null;
  retry_after_seconds?: number;
}

export interface NewsPostResponse {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  content: string;
  cover_image: string | null;
  status: "draft" | "published" | "archived";
  category: string | null;
  is_pinned: boolean;
  published_at: string | null;
  created_by_admin_id: string;
  created_at: string;
  updated_at: string;
}

export interface PublicNewsCardResponse {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  cover_image: string | null;
  category: string | null;
  is_pinned: boolean;
  published_at: string;
  is_new: boolean;
}

export interface PublicNewsPostResponse extends PublicNewsCardResponse {
  content: string;
}
