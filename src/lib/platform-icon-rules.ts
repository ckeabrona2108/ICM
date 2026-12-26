/**
 * Which icon a platform gets, by its name in a report or in analytics. Names differ from file to
 * file («Zvuk» and «Звук», «MTC Music» in Latin letters), and every one of them must get a tile.
 * The first match wins.
 */
export type PlatformIconKey =
  /** Artwork shared with smart links. */
  | { logo: string }
  | { image: string }
  | { drawn: "youtube" | "yandex" | "beeline" }
  /** No artwork of ours: a sign of what the service does, on its colour. */
  | { sign: "music" | "video" | "lyrics" | "phone" | "globe"; color: string };

const NEUTRAL = "#3a3a40";

const RULES: Array<[RegExp, PlatformIconKey]> = [
  // Aggregated lines are not a platform: «Иная дистрибуция», «Разные площадки СНГ».
  [/^(?:ин(?:ая|ые)|разн|друг|проч|other|various)/iu, { sign: "globe", color: NEUTRAL }],
  [/(?:яндекс|yandex).*(?:музык|music)/iu, { logo: "yandex_music" }],
  [/яндекс|yandex/iu, { drawn: "yandex" }],
  // UMA is VK's own media company: it pays for VK Music, clips and video.
  [/^uma\b.*(?:видео|клип|video|clip)/iu, { image: "vk-music.webp" }],
  [/^uma\b|(?:vk|вк|вконтакте).*(?:музык|music)|boom/iu, { logo: "vk_music" }],
  [/vk|вк/iu, { image: "vk-music.webp" }],
  [/spotify/iu, { logo: "spotify" }],
  [/itunes/iu, { logo: "itunes" }],
  [/apple/iu, { logo: "apple_music" }],
  [/youtube.*(?:music|музык)/iu, { logo: "youtube_music" }],
  [/youtube|ютуб/iu, { drawn: "youtube" }],
  [/zvuk|звук/iu, { logo: "zvuk_wink_music" }],
  [/одноклас|odnokl/iu, { logo: "odnoklassniki" }],
  [/deezer/iu, { logo: "deezer" }],
  [/tik\s?tok/iu, { logo: "tiktok" }],
  // The first pair is Cyrillic, the second Latin; KION Music is the renamed MTS Music.
  [/мтс|кион|mts|mtc|kion/iu, { logo: "mts_music" }],
  [/amazon/iu, { logo: "amazon_music" }],
  [/sound\s?cloud/iu, { logo: "soundcloud" }],
  [/tidal/iu, { logo: "tidal" }],
  [/pandora/iu, { logo: "pandora" }],
  [/netease/iu, { logo: "netease" }],
  [/kkbox/iu, { logo: "kkbox" }],
  [/saavn/iu, { logo: "jiosaavn" }],
  [/anghami/iu, { logo: "anghami" }],
  [/^line\b/iu, { logo: "line_music_rythm" }],
  [/qobuz/iu, { logo: "qobuz" }],
  [/iheart/iu, { logo: "iheart" }],
  [/^awa\b/iu, { logo: "awa" }],
  [/trebel/iu, { logo: "trebel" }],
  [/shazam/iu, { image: "shazam-user.png" }],
  [/beeline|билайн/iu, { drawn: "beeline" }],
  [/likee/iu, { sign: "video", color: "#e6337a" }],
  [/yappy/iu, { sign: "video", color: "#5b4be0" }],
  [/wink/iu, { sign: "music", color: "#e8590c" }],
  [/musixmatch/iu, { sign: "lyrics", color: "#d9483b" }],
  [/lyricfind/iu, { sign: "lyrics", color: "#2f6fb5" }],
  [/hitter/iu, { sign: "music", color: "#0f8f7d" }],
  [/qq\s?music/iu, { sign: "music", color: "#1f9d57" }],
  [/kugou/iu, { sign: "music", color: "#1f7fd6" }],
  [/адв|рбт|rbt|telecom|телеком|мегафон|tele\s?2|теле2/iu, { sign: "phone", color: NEUTRAL }]
];

export function platformIconFor(platform: string): PlatformIconKey {
  return RULES.find(([pattern]) => pattern.test(platform.trim()))?.[1] ?? { sign: "music", color: NEUTRAL };
}
