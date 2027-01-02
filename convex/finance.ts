import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { addPayment, appointmentMoney, checkMoney, checkPast, fail, fullName, momentAt, must, patientMoney, reader, recomputePatient, refundsOf, sum } from "./lib/model";
import { addDays, clinicNow, dayStartTs, isDate, momentOf, nextMonth } from "./lib/schedule";
import { freeName } from "./services";
import { payMethod, salaryType } from "./schema";

const range = { from: v.string(), to: v.string() };

const SERVICES = "Оплата услуг";

/** Категория, пациент и услуга дохода словами. */
const describeIncome = async (get: ReturnType<typeof reader>, r: Doc<"incomes">) => {
  const [category, patient, service] = await Promise.all([
    r.categoryId && get(r.categoryId),
    r.patientId && get(r.patientId),
    r.serviceId && get(r.serviceId),
  ]);
  return { service: service?.name, category: r.categoryId ? (category?.name ?? "—") : SERVICES, patient: patient ? fullName(patient) : undefined };
};

/** Платежи за визиты, возвраты и прочие доходы одной лентой. */
export const income = query({
  args: range,
  handler: async (ctx, { from, to }) => {
    const [a, b] = [dayStartTs(from), dayStartTs(addDays(to, 1))];
    const [payments, refunds, others] = await Promise.all([
      ctx.db
        .query("payments")
        .withIndex("by_time", (q) => q.gte("paidAt", a).lt("paidAt", b))
        .collect(),
      ctx.db
        .query("refunds")
        .withIndex("by_time", (q) => q.gte("refundedAt", a).lt("refundedAt", b))
        .collect(),
      ctx.db
        .query("incomes")
        .withIndex("by_date", (q) => q.gte("date", from).lte("date", to))
        .collect(),
    ]);
    const get = reader(ctx);
    const day = (at: number) => clinicNow(at).date;
    /** Оплата визита словами: одинаково для неё самой и для возврата по ней. */
    const ofPayment = async (p: Doc<"payments">) => {
      const [patient, doctor, service, back] = await Promise.all([
        get(p.patientId),
        get(p.doctorId),
        get(p.serviceId),
        refundsOf(ctx, p._id),
      ]);
      return {
        sourceId: p._id as Id<"payments"> | Id<"incomes">,
        appointmentId: p.appointmentId as Id<"appointments"> | undefined,
        categoryId: undefined as Id<"incomeCategories"> | undefined,
        patientId: p.patientId as Id<"patients"> | undefined,
        patient: (patient ? fullName(patient) : "—") as string | undefined,
        doctor: (doctor ? fullName(doctor) : "—") as string | undefined,
        serviceId: p.serviceId as Id<"services"> | undefined,
        service: service?.name ?? "—",
        method: p.method,
        paymentAmount: p.amount,
        paidAt: p.paidAt,
        refunded: sum(back),
      };
    };
    const ofIncome = async (r: Doc<"incomes">): ReturnType<typeof ofPayment> => {
      const about = await describeIncome(get, r);
      return {
        sourceId: r._id,
        appointmentId: undefined,
        categoryId: r.categoryId,
        patientId: r.patientId,
        patient: about.patient,
        doctor: undefined,
        serviceId: r.serviceId,
        service: about.service ?? (r.title || about.category),
        method: r.method,
        paymentAmount: r.amount,
        paidAt: momentOf(r),
        refunded: sum(await refundsOf(ctx, r._id)),
      };
    };
    const staff = async (id: Id<"staff">) => (await get(id))?.name ?? "—";
    const rows = await Promise.all([
      ...payments.map(async (p) => ({
        ...(await ofPayment(p)),
        _id: p._id as Id<"payments"> | Id<"refunds">,
        archived: p.archivedAt !== undefined,
        kind: "payment" as "payment" | "refund",
        date: day(p.paidAt),
        at: p.paidAt,
        amount: p.amount,
        staff: await staff(p.staffId),
        comment: p.comment,
      })),
      ...refunds.map(async (r) => {
        const of = r.paymentId ? await ofPayment((await get(r.paymentId))!) : await ofIncome((await get(r.incomeId!))!);
        return {
          ...of,
          method: r.method ?? of.method,
          _id: r._id as Id<"payments"> | Id<"refunds">,
          archived: r.archivedAt !== undefined,
          kind: "refund" as "payment" | "refund",
          date: day(r.refundedAt),
          at: r.refundedAt,
          amount: -r.amount,
          staff: await staff(r.staffId),
          comment: r.reason as string | undefined,
        };
      }),
    ]);
    const other = await Promise.all(
      others.map(async (r) => ({
        ...r,
        kind: "other" as const,
        archived: r.archivedAt !== undefined,
        at: momentOf(r),
        refunded: sum(await refundsOf(ctx, r._id)),
        ...(await describeIncome(get, r)),
      })),
    );
    return [...rows, ...other].sort((x, y) => y.at - x.at);
  },
});

/**
 * За какие визиты пациента можно принять оплату: он пришёл, и остался остаток. Платят и до отметки «Услуга оказана».
 * При правке оплаты её собственный визит тоже в списке, его остаток считается без этой оплаты.
 */
export const unpaidVisits = query({
  args: { patientId: v.id("patients"), paymentId: v.optional(v.id("payments")) },
  handler: async (ctx, { patientId, paymentId }) => {
    const get = reader(ctx);
    const [visits, payment, moneyOf] = await Promise.all([
      ctx.db
        .query("appointments")
        .withIndex("by_patient", (q) => q.eq("patientId", patientId))
        .collect(),
      paymentId && ctx.db.get(paymentId),
      patientMoney(ctx, patientId),
    ]);
    const rows = await Promise.all(
      visits
        .filter((a) => a._id === payment?.appointmentId || (!a.cancelledAt && a.status === "visited"))
        .map(async (a) => {
          const own = a._id === payment?.appointmentId;
          return {
            _id: a._id,
            date: a.date,
            serviceId: a.serviceId,
            service: (await get(a.serviceId))?.name ?? "—",
            own,
            left: moneyOf(a).left + (own ? payment!.amount : 0),
          };
        }),
    );
    return rows.filter((r) => r.left > 0).sort((x, y) => y.date.localeCompare(x.date));
  },
});

/**
 * Любой доход: на пациента (запись и долг не нужны) или без него. Если указан визит, деньги закрывают его остаток,
 * а лишнее остаётся доходом пациента.
 *
 * Так же правят внесённое: доход засчитывают за визит, оплату визита исправляют, переносят на другой визит или
 * отвязывают. Деньги при этом меняют место (incomes или payments), поэтому ответ — что стало с записью.
 */
export const saveIncome = mutation({
  args: {
    id: v.optional(v.union(v.id("incomes"), v.id("payments"))),
    date: v.string(),
    /** Без категории — «Оплата услуг». */
    categoryId: v.optional(v.id("incomeCategories")),
    patientId: v.optional(v.id("patients")),
    /** Только для «Оплаты услуг». */
    serviceId: v.optional(v.id("services")),
    visit: v.optional(v.object({ id: v.id("appointments"), staffId: v.id("staff") })),
    title: v.string(),
    amount: v.number(),
    method: payMethod,
    comment: v.optional(v.string()),
  },
  handler: async (ctx, { id, visit, ...raw }): Promise<{ id: Id<"incomes"> | Id<"payments">; amount: number }> => {
    const e = {
      ...raw,
      // patch стирает поле, только когда ключ передан явно.
      categoryId: raw.categoryId,
      patientId: raw.patientId,
      serviceId: raw.categoryId ? undefined : raw.serviceId,
      title: raw.title.trim(),
      comment: raw.comment?.trim() || undefined,
    };
    if (!isDate(e.date)) fail("Проверьте дату");
    checkMoney(e.amount);
    if (e.categoryId) await must(ctx.db.get(e.categoryId), "Выберите категорию");
    else if (!e.patientId) fail("Выберите пациента");
    if (e.serviceId) await must(ctx.db.get(e.serviceId), "Услуга не найдена");
    if (e.patientId) await must(ctx.db.get(e.patientId), "Пациент не найден");
    else if (!e.title) fail("Укажите наименование дохода");

    const paymentId = id && ctx.db.normalizeId("payments", id);
    const incomeId = id && ctx.db.normalizeId("incomes", id);
    const pay = paymentId && (await must(ctx.db.get(paymentId), "Оплата не найдена"));
    const old = incomeId && (await must(ctx.db.get(incomeId), "Доход не найден"));
    const refunds = id ? await refundsOf(ctx, id) : [];
    const back = sum(refunds);
    if (e.amount < back) fail("Сумма не может быть меньше уже возвращённой");
    const recount = async () => {
      for (const p of new Set([old?.patientId, pay?.patientId, e.patientId])) if (p) await recomputePatient(ctx, p);
    };

    if (pay && visit?.id === pay.appointmentId && e.patientId === pay.patientId) {
      const a = await must(ctx.db.get(visit.id), "Запись не найдена");
      checkPast(e.date, "Дата оплаты");
      if (e.amount > pay.amount + (await appointmentMoney(ctx, a)).left) fail("Сумма больше остатка к оплате за этот визит");
      await ctx.db.patch(pay._id, { amount: e.amount, method: e.method, comment: e.comment, paidAt: momentAt(e.date, pay.paidAt) });
      await recount();
      return { id: pay._id, amount: e.amount };
    }
    if (pay) {
      if (back) fail("По этой оплате есть возврат. Чтобы отвязать её от визита, сначала отмените возврат");
      await ctx.db.delete(pay._id);
    }

    let made: { id: Id<"payments">; amount: number } | undefined;
    if (visit) {
      const a = await must(ctx.db.get(visit.id), "Запись не найдена");
      if (a.patientId !== e.patientId) fail("Это визит другого пациента");
      const { left } = await appointmentMoney(ctx, a);
      if (!left) fail("Визит уже оплачен");
      const amount = Math.min(left, e.amount - back);
      if (!amount) fail("Эти деньги уже возвращены");
      made = { amount, id: await addPayment(ctx, a, { amount, method: e.method, staffId: visit.staffId, comment: e.comment ?? (old?.title || undefined), date: e.date }) };
      e.amount -= amount;
      // Остаток аванса остаётся за то, за что его вносили, а не за услугу этого визита.
      e.serviceId = old?.serviceId;
      e.title = old?.title ?? "";
    }
    let rest = old?._id;
    if (!e.amount) {
      if (old) await ctx.db.delete(old._id);
    } else if (old) {
      await ctx.db.patch(old._id, e);
      for (const r of refunds) await ctx.db.patch(r._id, { patientId: e.patientId });
    } else rest = await ctx.db.insert("incomes", e);
    await recount();
    return made ?? { id: rest!, amount: e.amount };
  },
});

/** Возврат денег по оплате визита или любому доходу. С id — исправить уже оформленный. */
export const refund = mutation({
  args: {
    id: v.optional(v.id("refunds")),
    sourceId: v.union(v.id("payments"), v.id("incomes")),
    amount: v.number(),
    reason: v.string(),
    staffId: v.id("staff"),
    date: v.optional(v.string()),
    method: v.optional(payMethod),
  },
  handler: async (ctx, { id, sourceId, amount, reason, staffId, date, method }) => {
    const p = await must(ctx.db.get(sourceId), "Платёж не найден");
    checkMoney(amount);
    if (!reason.trim()) fail("Укажите причину возврата");
    if (date !== undefined) {
      checkPast(date, "Дата возврата");
      if (date < ("paidAt" in p ? clinicNow(p.paidAt).date : p.date)) fail("Возврат не может быть раньше оплаты");
    }
    const all = await refundsOf(ctx, sourceId);
    if (amount > p.amount - sum(all.filter((r) => r._id !== id))) fail("Возврат больше остатка по этому платежу");
    const r = { amount, reason: reason.trim(), method };
    if (id) {
      const old = await must(ctx.db.get(id), "Возврат не найден");
      if ((old.paymentId ?? old.incomeId) !== sourceId) fail("Это возврат по другому платежу");
      await ctx.db.patch(id, { ...r, refundedAt: momentAt(date, old.refundedAt) });
    } else {
      await must(ctx.db.get(staffId), "Сотрудник не найден");
      const of =
        "appointmentId" in p
          ? { paymentId: p._id, appointmentId: p.appointmentId, patientId: p.patientId, doctorId: p.doctorId }
          : { incomeId: p._id, patientId: p.patientId };
      await ctx.db.insert("refunds", { ...r, ...of, staffId, refundedAt: momentAt(date) });
    }
    if (p.patientId) await recomputePatient(ctx, p.patientId);
  },
});

/** Возврат оформили по ошибке: деньги не отдавали. Ответ — всё, чтобы вернуть его кнопкой «Отменить». */
export const cancelRefund = mutation({
  args: { id: v.id("refunds") },
  handler: async (ctx, { id }) => {
    const r = await must(ctx.db.get(id), "Возврат не найден");
    await ctx.db.delete(id);
    if (r.patientId) await recomputePatient(ctx, r.patientId);
    return { sourceId: (r.paymentId ?? r.incomeId)!, amount: r.amount, reason: r.reason, staffId: r.staffId, method: r.method, date: clinicNow(r.refundedAt).date };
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
    const get = reader(ctx);
    return Promise.all(
      rows.map(async (r) => ({
        ...r,
        at: momentOf(r),
        archived: r.archivedAt !== undefined,
        category: (await get(r.categoryId))?.name ?? "—",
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
    method: payMethod,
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
    const get = reader(ctx);
    return Promise.all(
      rows.map(async (r) => {
        const s = await get(r.staffId);
        return { ...r, at: momentOf(r), archived: r.archivedAt !== undefined, type: r.type ?? "salary", staff: s?.name ?? "—", role: s?.role ?? "" };
      }),
    );
  },
});

export const saveSalary = mutation({
  args: {
    id: v.optional(v.id("salaries")),
    date: v.string(),
    staffId: v.id("staff"),
    type: salaryType,
    periodFrom: v.string(),
    periodTo: v.string(),
    amount: v.number(),
    method: payMethod,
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

/** Доход пациента без визита входит в его «Оплачено». Архив оплат и возвратов на деньги не влияет. */
const recount = async (ctx: MutationCtx, r: object) => {
  if ("patientId" in r && r.patientId && !("appointmentId" in r)) await recomputePatient(ctx, r.patientId as Id<"patients">);
};

/** В архив или обратно, операции любого таба. Возвращает те, что изменились: по ним работает «Отменить». */
export const setArchived = mutation({
  args: {
    ids: v.array(v.union(v.id("payments"), v.id("refunds"), v.id("incomes"), v.id("expenses"), v.id("salaries"))),
    archived: v.boolean(),
  },
  handler: async (ctx, { ids, archived }) => {
    const done: typeof ids = [];
    for (const id of new Set(ids)) {
      const r = await ctx.db.get(id);
      if (!r || (r.archivedAt !== undefined) === archived) continue;
      const archivedAt = archived ? Date.now() : undefined;
      await ctx.db.patch(id, { archivedAt });
      // Возврат без своего дохода в списке непонятен, уходит и возвращается вместе с ним.
      const income = ctx.db.normalizeId("incomes", id);
      if (income) for (const b of await refundsOf(ctx, income)) await ctx.db.patch(b._id, { archivedAt });
      await recount(ctx, r);
      done.push(id);
    }
    return done;
  },
});

/** Оплаты визитов здесь нет: она всегда за конкретный визит. */
const manualId = v.union(v.id("incomes"), v.id("expenses"), v.id("salaries"));

/** Такой же доход, расход или выплата сегодняшним числом. Период зарплаты сдвигается на месяц вперёд. */
export const repeat = mutation({
  args: { ids: v.array(manualId) },
  handler: async (ctx, { ids }) => {
    const { date } = clinicNow(Date.now());
    const made: typeof ids = [];
    for (const id of new Set(ids)) {
      const r = await ctx.db.get(id);
      if (!r) continue;
      const { amount, method, comment } = r;
      if ("staffId" in r)
        made.push(await ctx.db.insert("salaries", { date, amount, method, comment, staffId: r.staffId, type: r.type, periodFrom: nextMonth(r.periodFrom), periodTo: nextMonth(r.periodTo) }));
      else {
        const expense = r.categoryId && ctx.db.normalizeId("expenseCategories", r.categoryId);
        made.push(
          expense
            ? await ctx.db.insert("expenses", { date, amount, method, comment, title: r.title, categoryId: expense })
            : await ctx.db.insert("incomes", {
                date,
                amount,
                method,
                comment,
                title: r.title,
                categoryId: r.categoryId as Id<"incomeCategories"> | undefined,
                patientId: (r as Doc<"incomes">).patientId,
                serviceId: (r as Doc<"incomes">).serviceId,
              }),
        );
        await recount(ctx, r);
      }
    }
    return made;
  },
});

/** Сколько повтор ещё можно отменить. Сообщение с «Отменить» висит 8 секунд, остальное — запас на плохую связь. */
const UNDO_MS = 60_000;

/** «Отменить» после повтора. Стирает только что созданное, старые операции так удалить нельзя. */
export const undoRepeat = mutation({
  args: { ids: v.array(manualId) },
  handler: async (ctx, { ids }) => {
    for (const id of new Set(ids)) {
      const r = await ctx.db.get(id);
      if (!r) continue;
      if (Date.now() - r._creationTime > UNDO_MS) fail("Отменить уже нельзя, уберите транзакцию в архив");
      const income = ctx.db.normalizeId("incomes", id);
      if (income && (await refundsOf(ctx, income)).length) fail("По этому доходу уже есть возврат");
      await ctx.db.delete(id);
      await recount(ctx, r);
    }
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

export const incomeCategories = query({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query("incomeCategories").collect()).sort((a, b) => a.name.localeCompare(b.name, "ru")),
});

export const saveIncomeCategory = mutation({
  args: { id: v.optional(v.id("incomeCategories")), name: v.string() },
  handler: async (ctx, args) => {
    const name = await freeName(ctx, "incomeCategories", args.name, args.id);
    if (args.id) await ctx.db.patch(args.id, { name });
    else await ctx.db.insert("incomeCategories", { name });
  },
});

export const removeIncomeCategory = mutation({
  args: { id: v.id("incomeCategories"), moveTo: v.optional(v.id("incomeCategories")) },
  handler: async (ctx, { id, moveTo }) => {
    const used = await ctx.db
      .query("incomes")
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
