/** Build player URLs from trusted hosts and IDs. Never render pasted HTML or forward arbitrary query parameters. */
export function portfolioEmbed(source: string): string | null {
  let url: URL;
  try { url = new URL(source); } catch { return null; }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./u, "");
  const path = url.pathname;
  if (host === "youtube.com" || host === "youtu.be" || host === "m.youtube.com") {
    const id = host === "youtu.be" ? path.slice(1) : path === "/watch" ? url.searchParams.get("v") : /^\/shorts\/([^/]+)$/u.exec(path)?.[1];
    if (id && /^[\w-]{11}$/u.test(id)) return "https://www.youtube.com/embed/" + id;
  }
  if (host === "open.spotify.com" && /^\/(track|album|playlist)\/[a-zA-Z0-9]{22}$/u.test(path)) {
    return "https://open.spotify.com/embed" + path;
  }
  if (host === "soundcloud.com" && /^\/[\w-]+\/[\w-]+$/u.test(path)) {
    return "https://w.soundcloud.com/player/?url=" + encodeURIComponent("https://soundcloud.com" + path);
  }
  if (host === "music.yandex.ru" || host === "music.yandex.com") {
    const track = /^\/album\/(\d{1,12})\/track\/(\d{1,12})\/?$/u.exec(path);
    if (track) return `https://music.yandex.ru/iframe/track/${track[2]}/${track[1]}`;
    const album = /^\/album\/(\d{1,12})\/?$/u.exec(path);
    if (album) return `https://music.yandex.ru/iframe/album/${album[1]}`;
  }
  if (host === "music.apple.com") {
    const album = /^\/([a-z]{2})\/(album|playlist)\/[^/]{1,200}\/((?:pl\.)?[\w.-]{1,64})$/u.exec(path);
    const song = url.searchParams.get("i");
    if (album) return `https://embed.music.apple.com${path}` + (song && /^\d{1,15}$/u.test(song) ? "?i=" + song : "");
  }
  return null;
}

/** Players need different heights: an Apple Music album or playlist lists its tracks, a single song does not. */
export function embedHeight(embed: string): string {
  if (embed.startsWith("https://embed.music.apple.com/")) return embed.includes("?i=") ? "h-[175px]" : "h-[450px]";
  if (embed.startsWith("https://music.yandex.ru/iframe/album/")) return "h-[450px]";
  return "h-[210px]";
}

const playable = ["YouTube", "Spotify", "SoundCloud", "Яндекс Музыка", "Apple Music"];

/** What a pasted portfolio link turns into on the showcase, said in plain words for the partner. */
export function portfolioSource(source: string): { name: string; plays: boolean; kind: "platform" | "audio" | "image" | "video" } | null {
  let url: URL;
  try { url = new URL(source); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./u, "");
  const file = url.pathname.toLowerCase();
  if (/\.(mp3|wav|m4a|ogg|flac)$/u.test(file)) return { name: "аудиофайл", plays: true, kind: "audio" };
  if (/\.(jpe?g|png|webp)$/u.test(file)) return { name: "картинка", plays: false, kind: "image" };
  const name = host === "youtu.be" || host.endsWith("youtube.com") ? "YouTube"
    : host === "open.spotify.com" ? "Spotify"
    : host === "soundcloud.com" ? "SoundCloud"
    : host.startsWith("music.yandex.") ? "Яндекс Музыка"
    : host === "music.apple.com" ? "Apple Music"
    : host.endsWith("vk.com") || host === "vk.ru" ? "VK"
    : host.endsWith("bandcamp.com") ? "Bandcamp"
    : host.endsWith("beatstars.com") ? "BeatStars"
    : host;
  const plays = playable.includes(name) && portfolioEmbed(source) !== null;
  return { name, plays, kind: name === "YouTube" ? "video" : "platform" };
}

/** A file the browser plays itself. Anything else is a page of a platform and opens in its own player. */
export function isAudioFile(url: string) {
  // A beat's tagged preview, stored with us and served by our own route.
  if (/^\/api\/beats\/[a-f0-9-]{36}\/preview\.mp3$/u.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && /\.(mp3|wav|m4a|ogg|flac|aac)$/iu.test(parsed.pathname);
  } catch {
    return false;
  }
}
