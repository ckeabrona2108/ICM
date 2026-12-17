export const MAX_SHOWCASE_PHOTO_BYTES = 2 * 1024 * 1024;
export const SHOWCASE_PHOTO_MAX_SIDE = 1920;
export const SHOWCASE_PHOTO_UPLOAD_PATH = "/api/partner/showcase/media";

const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const photoPathPattern = new RegExp(
  `^${SHOWCASE_PHOTO_UPLOAD_PATH}/(${uuid})/([a-f0-9]{64}\\.(?:jpg|png|webp))$`,
  "u"
);

export function parseShowcasePhotoPath(value: string) {
  const match = photoPathPattern.exec(value);
  return match && match[0] === value ? { partnerId: match[1], fileName: match[2] } : null;
}

export function showcasePhotoPath(partnerId: string, fileName: string) {
  return `${SHOWCASE_PHOTO_UPLOAD_PATH}/${partnerId}/${fileName}`;
}
