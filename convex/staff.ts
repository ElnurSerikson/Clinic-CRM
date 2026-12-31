import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { fail, must } from "./lib/model";

/** Почта и фото врача хранятся в его карточке, поэтому здесь не дублируются. */
async function describe(ctx: QueryCtx, s: Doc<"staff">) {
  const doctor = s.doctorId && (await ctx.db.get(s.doctorId));
  return {
    ...s,
    email: doctor ? doctor.email : s.email,
    photo: doctor?.photoId ? await ctx.storage.getUrl(doctor.photoId) : null,
  };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const rows = await Promise.all((await ctx.db.query("staff").collect()).map((s) => describe(ctx, s)));
    return rows.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  },
});

/** Сотрудник не из врачей. Врача создаёт doctors.save: у него есть карточка и график. */
export const save = mutation({
  args: { id: v.optional(v.id("staff")), name: v.string(), role: v.string(), email: v.optional(v.string()) },
  handler: async (ctx, { id, ...raw }) => {
    const s = { name: raw.name.trim(), role: raw.role.trim(), email: raw.email?.trim() || undefined };
    if (!s.name) fail("Укажите имя");
    if (!s.role) fail("Укажите должность");
    if (s.email && !/^\S+@\S+\.\S+$/.test(s.email)) fail("Проверьте электронную почту");
    if (!id) return await ctx.db.insert("staff", s);
    const prev = await must(ctx.db.get(id), "Сотрудник не найден");
    if (prev.doctorId) fail("Данные врача меняются в его карточке");
    await ctx.db.patch(id, s);
    return id;
  },
});

/** Кого приглашает ссылка /join/:id. Входа пока нет, поэтому ссылка не даёт прав, а только подсказывает, кто работает. */
export const invite = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("staff", args.id);
    const s = id && (await ctx.db.get(id));
    if (!s) return null;
    const { name, role, photo } = await describe(ctx, s);
    return { _id: s._id, name, role, photo };
  },
});

export const join = mutation({
  args: { id: v.id("staff") },
  handler: async (ctx, { id }) => {
    const s = await must(ctx.db.get(id), "Приглашение не найдено");
    if (!s.joinedAt) await ctx.db.patch(id, { joinedAt: Date.now() });
  },
});
