import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { checkMoney, fail, fullName, must } from "./lib/model";
import { serviceFields } from "./schema";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const [services, categories, links] = await Promise.all([
      ctx.db.query("services").collect(),
      ctx.db.query("serviceCategories").collect(),
      ctx.db.query("doctorServices").collect(),
    ]);
    const names = new Map(categories.map((c) => [c._id, c.name]));
    return services.map((s) => ({
      ...s,
      archived: s.archivedAt !== undefined,
      category: names.get(s.categoryId) ?? "—",
      doctorIds: links.filter((l) => l.serviceId === s._id).map((l) => l.doctorId),
    }));
  },
});

export const doctorOptions = query({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("doctors").collect())
      .map((d) => ({
        _id: d._id,
        name: fullName(d),
        specialization: d.specialization,
        active: d.active,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru")),
});

export const save = mutation({
  args: {
    id: v.optional(v.id("services")),
    ...serviceFields,
    doctorIds: v.array(v.id("doctors")),
  },
  handler: async (ctx, { id, doctorIds, ...raw }) => {
    const s = {
      ...raw,
      name: raw.name.trim(),
      description: raw.description?.trim() || undefined,
    };
    if (!s.name) fail("Укажите название услуги");
    checkMoney(s.price, { zero: true });
    if (!Number.isInteger(s.duration) || s.duration < 5 || s.duration > 1440)
      fail("Проверьте продолжительность");
    await must(ctx.db.get(s.categoryId), "Выберите категорию");
    const serviceId = id ?? (await ctx.db.insert("services", s));
    if (id) await ctx.db.patch(id, s);

    const links = await ctx.db
      .query("doctorServices")
      .withIndex("by_service", (q) => q.eq("serviceId", serviceId))
      .collect();
    const want = new Set(doctorIds);
    for (const l of links) if (!want.delete(l.doctorId)) await ctx.db.delete(l._id);
    for (const doctorId of want) await ctx.db.insert("doctorServices", { doctorId, serviceId });
    return serviceId;
  },
});

/** Включить или выключить сразу несколько. Возвращает те, что изменились: по ним работает «Отменить». */
export const setActive = mutation({
  args: { ids: v.array(v.id("services")), active: v.boolean() },
  handler: async (ctx, { ids, active }) => {
    const done: Id<"services">[] = [];
    for (const id of new Set(ids)) {
      const s = await ctx.db.get(id);
      if (!s || s.active === active) continue;
      await ctx.db.patch(id, { active });
      done.push(id);
    }
    return done;
  },
});

/** В архив или обратно. В архиве услуга не видна в каталоге и недоступна для новых записей, уже сделанные записи не меняются. */
export const setArchived = mutation({
  args: { ids: v.array(v.id("services")), archived: v.boolean() },
  handler: async (ctx, { ids, archived }) => {
    const done: Id<"services">[] = [];
    for (const id of new Set(ids)) {
      const s = await ctx.db.get(id);
      if (!s || (s.archivedAt !== undefined) === archived) continue;
      await ctx.db.patch(id, { archivedAt: archived ? Date.now() : undefined });
      done.push(id);
    }
    return done;
  },
});

/** Та же связь «врач — услуга», но со стороны карточки врача. */
export const setLink = mutation({
  args: { doctorId: v.id("doctors"), serviceId: v.id("services"), on: v.boolean() },
  handler: async (ctx, { doctorId, serviceId, on }) => {
    const link = await ctx.db
      .query("doctorServices")
      .withIndex("by_doctor", (q) => q.eq("doctorId", doctorId).eq("serviceId", serviceId))
      .unique();
    if (on && !link) await ctx.db.insert("doctorServices", { doctorId, serviceId });
    if (!on && link) await ctx.db.delete(link._id);
  },
});

export const categories = query({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("serviceCategories").collect()).sort((a, b) =>
      a.name.localeCompare(b.name, "ru"),
    ),
});

export const saveCategory = mutation({
  args: { id: v.optional(v.id("serviceCategories")), name: v.string() },
  handler: async (ctx, args) => {
    const name = await freeName(ctx, "serviceCategories", args.name, args.id);
    if (args.id) await ctx.db.patch(args.id, { name });
    else await ctx.db.insert("serviceCategories", { name });
  },
});

/** Категорию с услугами можно удалить, только переназначив услуги. */
export const removeCategory = mutation({
  args: {
    id: v.id("serviceCategories"),
    moveTo: v.optional(v.id("serviceCategories")),
  },
  handler: async (ctx, { id, moveTo }) => {
    const used = await ctx.db
      .query("services")
      .withIndex("by_category", (q) => q.eq("categoryId", id))
      .collect();
    if (used.length && !moveTo) return { used: used.length };
    if (moveTo) {
      if (moveTo === id) fail("Выберите другую категорию");
      await must(ctx.db.get(moveTo), "Категория не найдена");
      for (const s of used) await ctx.db.patch(s._id, { categoryId: moveTo });
    }
    await ctx.db.delete(id);
    return { used: 0 };
  },
});

export async function freeName(
  ctx: MutationCtx,
  table: "serviceCategories" | "expenseCategories" | "incomeCategories",
  raw: string,
  id?: Id<"serviceCategories"> | Id<"expenseCategories"> | Id<"incomeCategories">,
) {
  const name = raw.trim();
  if (!name) fail("Укажите название");
  const all = await ctx.db.query(table).collect();
  if (all.some((c) => c._id !== id && c.name.toLowerCase() === name.toLowerCase()))
    fail("Такая категория уже есть");
  return name;
}
