import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { fail, must } from "./lib/model";
import { doctorDocumentKind, patientDocumentKind } from "./schema";

/** Документы пациента и врача лежат в разных таблицах, но ведут себя одинаково. */
const anyId = v.union(v.id("documents"), v.id("doctorDocuments"));

const MAX_BYTES = 20 * 1024 * 1024;
/** Сколько удалённый документ ещё можно вернуть. Сообщение с «Отменить» висит 8 секунд, остальное — запас на плохую связь. */
const UNDO_MS = 60_000;

const withUrls = <T extends Doc<"documents"> | Doc<"doctorDocuments">>(ctx: QueryCtx, rows: T[]) =>
  Promise.all(rows.filter((d) => !d.removedAt).map(async (d) => ({ ...d, url: await ctx.storage.getUrl(d.storageId) })));

/** Новые сверху. */
export const ofPatient = query({
  args: { patientId: v.id("patients") },
  handler: async (ctx, { patientId }) =>
    withUrls(ctx, await ctx.db.query("documents").withIndex("by_patient", (q) => q.eq("patientId", patientId)).order("desc").take(200)),
});

export const ofDoctor = query({
  args: { doctorId: v.id("doctors") },
  handler: async (ctx, { doctorId }) =>
    withUrls(ctx, await ctx.db.query("doctorDocuments").withIndex("by_doctor", (q) => q.eq("doctorId", doctorId)).order("desc").take(200)),
});

async function checked(ctx: MutationCtx, a: { name: string; storageId: Id<"_storage"> }) {
  const name = a.name.trim();
  if (!name) fail("Укажите название документа");
  const file = await must(ctx.db.system.get(a.storageId), "Файл не загрузился, попробуйте ещё раз");
  if (file.size > MAX_BYTES) fail("Файл больше 20 МБ");
  return { name, storageId: a.storageId };
}

export const addToPatient = mutation({
  args: { patientId: v.id("patients"), storageId: v.id("_storage"), name: v.string(), kind: patientDocumentKind },
  handler: async (ctx, { patientId, kind, ...file }) => {
    await must(ctx.db.get(patientId), "Пациент не найден");
    await ctx.db.insert("documents", { patientId, kind, ...(await checked(ctx, file)) });
  },
});

export const addToDoctor = mutation({
  args: { doctorId: v.id("doctors"), storageId: v.id("_storage"), name: v.string(), kind: doctorDocumentKind },
  handler: async (ctx, { doctorId, kind, ...file }) => {
    await must(ctx.db.get(doctorId), "Врач не найден");
    await ctx.db.insert("doctorDocuments", { doctorId, kind, ...(await checked(ctx, file)) });
  },
});

/** Сразу пропадает из списка, а файл стирается чуть позже: до этого удаление можно отменить. */
export const remove = mutation({
  args: { id: anyId },
  handler: async (ctx, { id }) => {
    const d = await ctx.db.get(id);
    if (!d || d.removedAt) return;
    const removedAt = Date.now();
    await ctx.db.patch(id, { removedAt });
    await ctx.scheduler.runAfter(UNDO_MS, internal.documents.purge, { id, removedAt });
  },
});

export const restore = mutation({
  args: { id: anyId },
  handler: async (ctx, { id }) => {
    await must(ctx.db.get(id), "Документ уже удалён");
    await ctx.db.patch(id, { removedAt: undefined });
  },
});

/** removedAt сверяем: документ могли вернуть и удалить снова, тогда его сотрёт следующий вызов. */
export const purge = internalMutation({
  args: { id: anyId, removedAt: v.number() },
  handler: async (ctx, { id, removedAt }) => {
    const d = await ctx.db.get(id);
    if (!d || d.removedAt !== removedAt) return;
    await ctx.db.delete(id);
    if (await ctx.db.system.get(d.storageId)) await ctx.storage.delete(d.storageId);
  },
});
