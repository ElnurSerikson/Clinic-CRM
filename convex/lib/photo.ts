import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./model";

const crop = v.object({ x: v.number(), y: v.number(), zoom: v.number() });

/** Фото в карточке пациента и врача. */
export const photoFields = {
  /** Готовый квадрат из рамки: его показывают все кружки. */
  photoId: v.optional(v.id("_storage")),
  /** Снимок целиком: нужен, чтобы подвинуть рамку без новой загрузки. */
  photoSourceId: v.optional(v.id("_storage")),
  /** Место рамки: центр в долях ширины и высоты снимка, zoom 1 — вся короткая сторона. */
  photoCrop: v.optional(crop),
};

/** Без sourceId рамку передвинули на том же снимке. */
export const photoArgs = { photoId: v.id("_storage"), sourceId: v.optional(v.id("_storage")), crop };

type WithPhoto = Pick<Doc<"patients">, "photoId" | "photoSourceId" | "photoCrop">;
type NewPhoto = { photoId: Id<"_storage">; sourceId?: Id<"_storage">; crop: { x: number; y: number; zoom: number } };

export const photoUrl = async (ctx: QueryCtx, p: WithPhoto) => (p.photoId ? await ctx.storage.getUrl(p.photoId) : null);

/** Для страницы человека: квадрат и снимок целиком. У прежних фото снимок и есть само фото. */
export const photoUrls = async (ctx: QueryCtx, p: WithPhoto) => ({
  photo: await photoUrl(ctx, p),
  photoSource: p.photoSourceId ? await ctx.storage.getUrl(p.photoSourceId) : await photoUrl(ctx, p),
});

const MAX_BYTES = 5 * 1024 * 1024;

async function checkImage(ctx: MutationCtx, id: Id<"_storage">) {
  const file = await ctx.db.system.get(id);
  if (!file) fail("Фото не загрузилось, попробуйте ещё раз");
  if (file.contentType && !file.contentType.startsWith("image/")) fail("Нужна картинка: JPG, PNG или WebP");
  if (file.size > MAX_BYTES) fail("Фото больше 5 МБ, выберите поменьше");
}

async function drop(ctx: MutationCtx, old: WithPhoto, keep: Id<"_storage">[] = []) {
  for (const id of new Set([old.photoId, old.photoSourceId])) {
    if (id && !keep.includes(id) && (await ctx.db.system.get(id))) await ctx.storage.delete(id);
  }
}

/** Проверяет новое фото, удаляет ненужные прежние файлы и возвращает поля для записи. */
export async function replacePhoto(ctx: MutationCtx, old: WithPhoto, next: NewPhoto): Promise<WithPhoto> {
  const { x, y, zoom } = next.crop;
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1 && zoom >= 1 && zoom <= 10)) fail("Не удалось сохранить положение фото, попробуйте ещё раз");
  await checkImage(ctx, next.photoId);
  if (next.sourceId) await checkImage(ctx, next.sourceId);
  const photoSourceId = next.sourceId ?? old.photoSourceId ?? old.photoId ?? fail("Фото уже удалено, загрузите его заново");
  await drop(ctx, old, [next.photoId, photoSourceId]);
  return { photoId: next.photoId, photoSourceId, photoCrop: { x, y, zoom } };
}

export async function clearPhoto(ctx: MutationCtx, old: WithPhoto): Promise<WithPhoto> {
  await drop(ctx, old);
  return { photoId: undefined, photoSourceId: undefined, photoCrop: undefined };
}
