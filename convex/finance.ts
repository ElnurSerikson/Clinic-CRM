import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { checkMoney, fail, fullName, must, recomputePatient, sum } from "./lib/model";
import { addDays, dayStartTs, isDate } from "./lib/schedule";
import { freeName } from "./services";
import { outMethod } from "./schema";

const range = { from: v.string(), to: v.string() };

/** Платежи и возвраты одной лентой. */
export const income = query({
  args: range,
  handler: async (ctx, { from, to }) => {
    const [a, b] = [dayStartTs(from), dayStartTs(addDays(to, 1))];
    const [payments, refunds] = await Promise.all([
      ctx.db
        .query("payments")
        .withIndex("by_time", (q) => q.gte("paidAt", a).lt("paidAt", b))
        .collect(),
      ctx.db
        .query("refunds")
        .withIndex("by_time", (q) => q.gte("refundedAt", a).lt("refundedAt", b))
        .collect(),
    ]);
    const describe = async (p: (typeof payments)[number]) => {
      const [patient, doctor, service, back] = await Promise.all([
        ctx.db.get(p.patientId),
        ctx.db.get(p.doctorId),
        ctx.db.get(p.serviceId),
        ctx.db
          .query("refunds")
          .withIndex("by_payment", (q) => q.eq("paymentId", p._id))
          .collect(),
      ]);
      return {
        paymentId: p._id,
        patientId: p.patientId,
        patient: patient ? fullName(patient) : "—",
        doctor: doctor ? fullName(doctor) : "—",
        service: service?.name ?? "—",
        method: p.method,
        paymentAmount: p.amount,
        paidAt: p.paidAt,
        refunded: sum(back),
      };
    };
    const staff = async (id: (typeof payments)[number]["staffId"]) =>
      (await ctx.db.get(id))?.name ?? "—";
    const rows = await Promise.all([
      ...payments.map(async (p) => ({
        ...(await describe(p)),
        _id: p._id as string,
        kind: "payment" as "payment" | "refund",
        at: p.paidAt,
        amount: p.amount,
        staff: await staff(p.staffId),
        comment: p.comment,
      })),
      ...refunds.map(async (r) => ({
        ...(await describe((await ctx.db.get(r.paymentId))!)),
        _id: r._id as string,
        kind: "refund" as "payment" | "refund",
        at: r.refundedAt,
        amount: -r.amount,
        staff: await staff(r.staffId),
        comment: r.reason as string | undefined,
      })),
    ]);
    return rows.sort((x, y) => y.at - x.at);
  },
});

export const refund = mutation({
  args: {
    paymentId: v.id("payments"),
    amount: v.number(),
    reason: v.string(),
    staffId: v.id("staff"),
  },
  handler: async (ctx, { paymentId, amount, reason, staffId }) => {
    const p = await must(ctx.db.get(paymentId), "Платёж не найден");
    checkMoney(amount);
    if (!reason.trim()) fail("Укажите причину возврата");
    await must(ctx.db.get(staffId), "Сотрудник не найден");
    const back = await ctx.db
      .query("refunds")
      .withIndex("by_payment", (q) => q.eq("paymentId", paymentId))
      .collect();
    if (amount > p.amount - sum(back)) fail("Возврат больше остатка по этому платежу");
    await ctx.db.insert("refunds", {
      paymentId,
      appointmentId: p.appointmentId,
      patientId: p.patientId,
      doctorId: p.doctorId,
      amount,
      reason: reason.trim(),
      staffId,
      refundedAt: Date.now(),
    });
    await recomputePatient(ctx, p.patientId);
  },
});

export const expenses = query({
  args: range,
  handler: async (ctx, { from, to }) => {
    const rows = await ctx.db
      .query("expenses")
      .withIndex("by_date", (q) => q.gte("date", from).lte("date", to))
      .order("desc")
      .collect();
    return Promise.all(
      rows.map(async (r) => ({
        ...r,
        category: (await ctx.db.get(r.categoryId))?.name ?? "—",
      })),
    );
  },
});

export const saveExpense = mutation({
  args: {
    id: v.optional(v.id("expenses")),
    date: v.string(),
    categoryId: v.id("expenseCategories"),
    title: v.string(),
    amount: v.number(),
    method: outMethod,
    comment: v.optional(v.string()),
  },
  handler: async (ctx, { id, ...raw }) => {
    const e = { ...raw, title: raw.title.trim(), comment: raw.comment?.trim() || undefined };
    if (!isDate(e.date)) fail("Проверьте дату");
    if (!e.title) fail("Укажите наименование расхода");
    checkMoney(e.amount);
    await must(ctx.db.get(e.categoryId), "Выберите категорию");
    if (id) await ctx.db.patch(id, e);
    else await ctx.db.insert("expenses", e);
  },
});

export const salaries = query({
  args: range,
  handler: async (ctx, { from, to }) => {
    const rows = await ctx.db
      .query("salaries")
      .withIndex("by_date", (q) => q.gte("date", from).lte("date", to))
      .order("desc")
      .collect();
    return Promise.all(
      rows.map(async (r) => {
        const s = await ctx.db.get(r.staffId);
        return { ...r, staff: s?.name ?? "—", role: s?.role ?? "" };
      }),
    );
  },
});

export const saveSalary = mutation({
  args: {
    id: v.optional(v.id("salaries")),
    date: v.string(),
    staffId: v.id("staff"),
    periodFrom: v.string(),
    periodTo: v.string(),
    amount: v.number(),
    method: outMethod,
    comment: v.optional(v.string()),
  },
  handler: async (ctx, { id, ...raw }) => {
    const s = { ...raw, comment: raw.comment?.trim() || undefined };
    if (!isDate(s.date)) fail("Проверьте дату выплаты");
    if (!isDate(s.periodFrom) || !isDate(s.periodTo) || s.periodFrom > s.periodTo)
      fail("Проверьте период выплаты");
    checkMoney(s.amount);
    await must(ctx.db.get(s.staffId), "Выберите сотрудника");
    if (id) await ctx.db.patch(id, s);
    else await ctx.db.insert("salaries", s);
  },
});

export const categories = query({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("expenseCategories").collect()).sort((a, b) =>
      a.name.localeCompare(b.name, "ru"),
    ),
});

export const saveCategory = mutation({
  args: { id: v.optional(v.id("expenseCategories")), name: v.string() },
  handler: async (ctx, args) => {
    const name = await freeName(ctx, "expenseCategories", args.name, args.id);
    if (args.id) await ctx.db.patch(args.id, { name });
    else await ctx.db.insert("expenseCategories", { name });
  },
});

export const removeCategory = mutation({
  args: {
    id: v.id("expenseCategories"),
    moveTo: v.optional(v.id("expenseCategories")),
  },
  handler: async (ctx, { id, moveTo }) => {
    const used = await ctx.db
      .query("expenses")
      .withIndex("by_category", (q) => q.eq("categoryId", id))
      .collect();
    if (used.length && !moveTo) return { used: used.length };
    if (moveTo) {
      if (moveTo === id) fail("Выберите другую категорию");
      await must(ctx.db.get(moveTo), "Категория не найдена");
      for (const e of used) await ctx.db.patch(e._id, { categoryId: moveTo });
    }
    await ctx.db.delete(id);
    return { used: 0 };
  },
});
