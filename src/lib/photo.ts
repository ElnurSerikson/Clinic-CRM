/**
 * Фото пациента и врача. Кружки получают готовый квадрат (WebP в десятки килобайт).
 * Снимок целиком, ужатый до 1600 px, хранится рядом и нужен только окну с рамкой,
 * чтобы подвинуть или приблизить фото без новой загрузки.
 */

/** Самый крупный кружок 280 px, на чётких экранах ему нужно вдвое больше. */
const AVATAR_SIDE = 560;
const WHOLE_SIDE = 1600;
export const MAX_ZOOM = 4;

/** Место рамки: центр в долях ширины и высоты фото; zoom 1 — рамка во всю короткую сторону. */
export type PhotoCrop = { x: number; y: number; zoom: number };

export type LoadedPhoto = { image: HTMLImageElement; url: string; width: number; height: number };

/** `url` освобождает тот, кто открыл фото (URL.revokeObjectURL). */
export const loadPhoto = (file: Blob): Promise<LoadedPhoto> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const fail = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    image.onload = () => {
      const { naturalWidth: width, naturalHeight: height } = image;
      if (!width || !height) fail();
      else resolve({ image, url, width, height });
    };
    image.onerror = fail;
    image.src = url;
  });

type Size = { width: number; height: number };

/** Сторона рамки в пикселях фото. */
const cropSide = ({ width, height }: Size, zoom: number) => Math.min(width, height) / zoom;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Рамка не выходит за край фото — пустых мест в кружке не бывает. */
export const clampCrop = (size: Size, crop: PhotoCrop): PhotoCrop => {
  const zoom = clamp(crop.zoom, 1, MAX_ZOOM);
  const half = cropSide(size, zoom) / 2;
  return {
    x: clamp(crop.x, half / size.width, 1 - half / size.width),
    y: clamp(crop.y, half / size.height, 1 - half / size.height),
    zoom,
  };
};

/** Начальное место: по центру, а у вертикального фото — ближе к верху, где обычно лицо. */
export const startCrop = (size: Size): PhotoCrop => {
  const spare = Math.max(0, size.height - size.width);
  return clampCrop(size, {
    x: 0.5,
    y: spare ? (spare * 0.2 + size.width / 2) / size.height : 0.5,
    zoom: 1,
  });
};

const draw = (
  { image }: LoadedPhoto,
  from: { left: number; top: number; width: number; height: number },
  to: Size,
): Promise<Blob> => {
  const paint = (background?: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = to.width;
    canvas.height = to.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas");
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, to.width, to.height);
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(image, from.left, from.top, from.width, from.height, 0, 0, to.width, to.height);
    return canvas;
  };
  const encode = (canvas: HTMLCanvasElement, type: string) =>
    new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), type, 0.9);
    });
  // Safari не пишет WebP и отдаёт PNG на мегабайты — тогда JPEG на белом фоне.
  return Promise.resolve()
    .then(() => encode(paint(), "image/webp"))
    .then((blob) => (blob.type === "image/webp" ? blob : encode(paint("#fff"), "image/jpeg")));
};

/** Квадрат из рамки — то, что видно в кружках. */
export const cropPhoto = (photo: LoadedPhoto, crop: PhotoCrop): Promise<Blob> => {
  const { x, y, zoom } = clampCrop(photo, crop);
  const from = cropSide(photo, zoom);
  const side = Math.max(1, Math.round(Math.min(AVATAR_SIDE, from)));
  return draw(
    photo,
    { left: x * photo.width - from / 2, top: y * photo.height - from / 2, width: from, height: from },
    { width: side, height: side },
  );
};

/** Фото целиком, не больше 1600 px по длинной стороне. */
export const wholePhoto = (photo: LoadedPhoto): Promise<Blob> => {
  const { width, height } = photo;
  const scale = Math.min(1, WHOLE_SIDE / Math.max(width, height));
  return draw(
    photo,
    { left: 0, top: 0, width, height },
    { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) },
  );
};
