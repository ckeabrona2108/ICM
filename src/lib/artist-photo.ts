interface PhotoProfile {
  platform: string;
  externalId: string;
  imageUrl?: string | null;
}

/** Whose photo stands first when several platforms have one. */
const PHOTO_ORDER = ["yandex_music", "spotify", "apple_music", "deezer", "youtube_music"];
const place = (platform: string) => (PHOTO_ORDER.indexOf(platform) + 1 || PHOTO_ORDER.length + 1);

/** The chosen profiles with the photos found now. The same array comes back when nothing has changed. */
export function withCurrentPhotos<T extends PhotoProfile>(picked: T[], found: PhotoProfile[]): T[] {
  const next = picked
    .map((profile) => {
      const photo = found.find((item) => item.platform === profile.platform && item.externalId === profile.externalId && item.imageUrl)?.imageUrl;
      return photo && photo !== profile.imageUrl ? { ...profile, imageUrl: photo } : profile;
    })
    .sort((left, right) => place(left.platform) - place(right.platform));
  return next.every((profile, index) => profile === picked[index]) ? picked : next;
}
