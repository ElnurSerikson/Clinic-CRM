import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  cleanPerson,
  fail,
  fullName,
  loadExceptions,
  must,
  shortName,
  slotOf,
  sum,
} from "./lib/model";
import {
  addDays,
  clinicNow,
  dayStartTs,
  fits,
  freeWindows,
  isDate,
  minutes,
  workingIntervals,
  type Exception,
  type WorkDay,
} from "./lib/schedule";
import { doctorFields, exceptionKind, workDay } from "./schema";

/** На сколько дней вперёд ищем ближайшее окно. */
const HORIZON = 30;

const apptsBetween = async (ctx: QueryCtx, doctorId: Id<"doctors">, from: string, to: string) =>
  (
    await ctx.db
      .query("appointments")
      .withIndex("by_doctor", (q) => q.eq("doctorId", doctorId).gte("date", from).lte("date", to))
      .collect()
  ).filter((a) => !a.cancelledAt);

async function moneyBetween(ctx: QueryCtx, doctorId: Id<"doctors">, from: string, to: string) {
  const [a, b] = [dayStartTs(from), dayStartTs(addDays(to, 1))];
  const [payments, refunds] = await Promise.all([
    ctx.db
      .query("payments")
      .withIndex("by_doctor", (q) => q.eq("doctorId", doctorId).gte("paidAt", a).lt("paidAt", b))
      .collect(),
    ctx.db
      .query("refunds")
      .withIndex("by_doctor", (q) =>
        q.eq("doctorId", doctorId).gte("refundedAt", a).lt("refundedAt", b),
      )
      .collect(),
  ]);
  return { payments, refunds };
}

function load(d: Doc<"doctors">, ex: Exception[], appts: Doc<"appointments">[], days: string[]) {
  const available = days.reduce((s, x) => s + minutes(workingIntervals(d.week, ex, x)), 0);
  const set = new Set(days);
  const busy = appts.filter((a) => set.has(a.date)).reduce((s, a) => s + a.duration, 0);
  return available ? Math.min(100, Math.round((busy / available) * 100)) : 0;
}

/**
 * Карточки врачей. Загруженность и выручка для сортировок считаются за последние 30 дней.
 * onDate — произвольная дата для фильтра доступности.
 */
export const list = query({
  args: { today: v.string(), minute: v.number(), onDate: v.optional(v.string()) },
  handler: async (ctx, { today, minute, onDate }) => {
    const [doctors, links] = await Promise.all([
      ctx.db.query("doctors").collect(),
      ctx.db.query("doctorServices").collect(),
    ]);
    const past = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29));
    return Promise.all(
      doctors.map(async (d) => {
        const [ex, appts, money, extra] = await Promise.all([
          loadExceptions(ctx, d._id),
          apptsBetween(ctx, d._id, past[0], addDays(today, HORIZON)),
          moneyBetween(ctx, d._id, past[0], today),
          onDate ? apptsBetween(ctx, d._id, onDate, onDate) : [],
        ]);
        const windows = (date: string, rows = appts) =>
          d.active
            ? freeWindows(
                workingIntervals(d.week, ex, date),
                rows.filter((a) => a.date === date).map(slotOf),
                date < today ? 1440 : date === today ? minute : 0,
              )
            : [];
        let next: { date: string; start: number } | null = null;
        for (let i = 0; i <= HORIZON && !next; i++) {
          const date = addDays(today, i);
          const w = windows(date)[0];
          if (w) next = { date, start: w.start };
        }
        return {
          _id: d._id,
          name: fullName(d),
          specialization: d.specialization,
          practiceSince: d.practiceSince,
          active: d.active,
          photo: d.photoId ? await ctx.storage.getUrl(d.photoId) : null,
          serviceIds: links.filter((l) => l.doctorId === d._id).map((l) => l.serviceId),
          worksToday: d.active && workingIntervals(d.week, ex, today).length > 0,
          freeToday: windows(today).length > 0,
          freeTomorrow: windows(addDays(today, 1)).length > 0,
          freeOnDate: onDate ? windows(onDate, extra).length > 0 : false,
          next,
          load: load(d, ex, appts, past),
          revenue: sum(money.payments) - sum(money.refunds),
        };
      }),
    );
  },
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("doctors", args.id);
    const d = id && (await ctx.db.get(id));
    if (!d) return null;
    return {
      ...d,
      photo: d.photoId ? await ctx.storage.getUrl(d.photoId) : null,
      exceptions: (await loadExceptions(ctx, d._id)).sort((a, b) =>
        b.dateFrom.localeCompare(a.dateFrom),
      ),
      serviceIds: (
        await ctx.db
          .query("doctorServices")
          .withIndex("by_doctor", (q) => q.eq("doctorId", d._id))
          .collect()
      ).map((l) => l.serviceId),
    };
  },
});

const DEFAULT_WEEK: WorkDay[] = [1, 2, 3, 4, 5].map((day) => ({
  day,
  start: 540,
  end: 1080,
  breaks: [{ start: 780, end: 840 }],
}));

export const save = mutation({
  args: { id: v.optional(v.id("doctors")), ...doctorFields },
  handler: async (ctx, { id, ...raw }) => {
    const d = {
      ...cleanPerson(raw),
      sex: raw.sex,
      specialization: raw.specialization.trim(),
      practiceSince: raw.practiceSince,
      hiredAt: raw.hiredAt || undefined,
    };
    if (!d.specialization) fail("Укажите специализацию");
    const year = Number(clinicNow(Date.now()).date.slice(0, 4));
    if (
      d.practiceSince !== undefined &&
      !(Number.isInteger(d.practiceSince) && d.practiceSince > 1940 && d.practiceSince <= year)
    )
      fail("Проверьте год начала практики");
    const doctorId = id ?? (await ctx.db.insert("doctors", { ...d, week: DEFAULT_WEEK }));
    if (id) await ctx.db.patch(id, d);
    const staff = await ctx.db
      .query("staff")
      .withIndex("by_doctor", (q) => q.eq("doctorId", doctorId))
      .unique();
    const entry = { name: fullName(d), role: d.specialization, doctorId };
    if (staff) await ctx.db.patch(staff._id, entry);
    else await ctx.db.insert("staff", entry);
    return doctorId;
  },
});

export const setPhoto = mutation({
  args: { id: v.id("doctors"), storageId: v.id("_storage") },
  handler: async (ctx, { id, storageId }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    await ctx.db.patch(id, { photoId: storageId });
    if (d.photoId) await ctx.storage.delete(d.photoId);
  },
});

/** Ожидаемые записи врача, начиная с сегодняшнего дня. */
const bookedAhead = async (ctx: QueryCtx, doctorId: Id<"doctors">) =>
  (
    await ctx.db
      .query("appointments")
      .withIndex("by_doctor", (q) => q.eq("doctorId", doctorId).gte("date", clinicNow(Date.now()).date))
      .collect()
  )
    .filter((a) => !a.cancelledAt && a.status === "booked")
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);

const toBookings = (ctx: QueryCtx, rows: Doc<"appointments">[]) =>
  Promise.all(
    rows.map(async (a) => {
      const p = await ctx.db.get(a.patientId);
      return { _id: a._id, date: a.date, start: a.start, patient: p ? fullName(p) : "—" };
    }),
  );

/** Кого предупредить, прежде чем выключить врача: вместе с ним эти записи пропадут из общего расписания. */
export const upcoming = query({
  args: { id: v.id("doctors") },
  handler: async (ctx, { id }) => toBookings(ctx, await bookedAhead(ctx, id)),
});

/** Будущие записи, которые после изменения окажутся вне рабочего времени. */
async function conflicts(ctx: MutationCtx, d: Doc<"doctors">, week: WorkDay[], ex: Exception[]) {
  const current = await loadExceptions(ctx, d._id);
  return toBookings(
    ctx,
    (await bookedAhead(ctx, d._id)).filter(
      (a) =>
        !fits(workingIntervals(week, ex, a.date), slotOf(a)) &&
        fits(workingIntervals(d.week, current, a.date), slotOf(a)),
    ),
  );
}

/** Без force возвращает конфликты и ничего не сохраняет: записи нельзя потерять незаметно. */
export const setWeek = mutation({
  args: { id: v.id("doctors"), week: v.array(workDay), force: v.boolean() },
  handler: async (ctx, { id, week, force }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    for (const w of week) {
      if (w.day < 1 || w.day > 7 || w.start < 0 || w.end > 1440 || w.start >= w.end)
        fail("Проверьте часы работы");
      for (const b of w.breaks)
        if (b.start >= b.end || b.start < w.start || b.end > w.end)
          fail("Перерыв должен быть внутри рабочего дня");
    }
    if (new Set(week.map((w) => w.day)).size !== week.length) fail("День указан дважды");
    if (!force) {
      const list = await conflicts(ctx, d, week, await loadExceptions(ctx, id));
      if (list.length) return list;
    }
    await ctx.db.patch(id, { week });
    return [];
  },
});

export const addException = mutation({
  args: {
    doctorId: v.id("doctors"),
    dateFrom: v.string(),
    dateTo: v.string(),
    kind: exceptionKind,
    start: v.optional(v.number()),
    end: v.optional(v.number()),
    note: v.optional(v.string()),
    force: v.boolean(),
  },
  handler: async (ctx, { force, ...e }) => {
    const d = await must(ctx.db.get(e.doctorId), "Врач не найден");
    if (!isDate(e.dateFrom) || !isDate(e.dateTo) || e.dateFrom > e.dateTo)
      fail("Проверьте период");
    if (e.kind === "custom") {
      if (e.start === undefined || e.end === undefined || e.start >= e.end)
        fail("Укажите часы работы");
    } else {
      delete e.start;
      delete e.end;
    }
    if (!force) {
      const ex = await loadExceptions(ctx, e.doctorId);
      const list = await conflicts(ctx, d, d.week, [...ex, e]);
      if (list.length) return list;
    }
    await ctx.db.insert("doctorExceptions", { ...e, note: e.note?.trim() || undefined });
    return [];
  },
});

export const removeException = mutation({
  args: { id: v.id("doctorExceptions") },
  handler: (ctx, { id }) => ctx.db.delete(id),
});

/** Недельный календарь врача. */
export const week = query({
  args: { id: v.id("doctors"), from: v.string() },
  handler: async (ctx, { id, from }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    const [ex, appts] = await Promise.all([
      loadExceptions(ctx, id),
      apptsBetween(ctx, id, from, addDays(from, 6)),
    ]);
    const cards = await Promise.all(
      appts.map(async (a) => {
        const [p, s] = await Promise.all([ctx.db.get(a.patientId), ctx.db.get(a.serviceId)]);
        return {
          _id: a._id,
          date: a.date,
          start: a.start,
          duration: a.duration,
          status: a.status,
          visitType: a.visitType,
          patient: p ? shortName(p) : "—",
          service: s?.name ?? "—",
        };
      }),
    );
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(from, i);
      return {
        date,
        work: workingIntervals(d.week, ex, date),
        appointments: cards.filter((c) => c.date === date),
      };
    });
  },
});

export const patients = query({
  args: { id: v.id("doctors") },
  handler: async (ctx, { id }) => {
    const rows = (
      await ctx.db
        .query("appointments")
        .withIndex("by_doctor", (q) => q.eq("doctorId", id))
        .order("desc")
        .collect()
    ).filter((a) => !a.cancelledAt && a.status === "visited");
    const people = new Map<
      Id<"patients">,
      { _id: Id<"patients">; name: string; phone?: string; visits: number; last: string }
    >();
    for (const a of rows) {
      const seen = people.get(a.patientId);
      if (seen) seen.visits++;
      else {
        const p = await ctx.db.get(a.patientId);
        if (p)
          people.set(p._id, {
            _id: p._id,
            name: fullName(p),
            phone: p.phone,
            visits: 1,
            last: a.date,
          });
      }
    }
    return {
      patients: [...people.values()],
      visits: await Promise.all(
        rows.slice(0, 100).map(async (a) => ({
          _id: a._id,
          date: a.date,
          start: a.start,
          visitType: a.visitType,
          patientId: a.patientId,
          patient: people.get(a.patientId)?.name ?? "—",
          service: (await ctx.db.get(a.serviceId))?.name ?? "—",
        })),
      ),
    };
  },
});

/** Показатели за последние N месяцев, включая текущий. */
export const analytics = query({
  args: { id: v.id("doctors"), today: v.string(), months: v.number() },
  handler: async (ctx, { id, today, months }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    const count = Math.min(12, Math.max(1, Math.round(months)));
    const keys = Array.from({ length: count }, (_, i) => {
      const x = new Date(today.slice(0, 7) + "-01T00:00:00Z");
      x.setUTCMonth(x.getUTCMonth() - (count - 1 - i));
      return x.toISOString().slice(0, 7);
    });
    const from = keys[0] + "-01";
    const [ex, appts, money, services] = await Promise.all([
      loadExceptions(ctx, id),
      apptsBetween(ctx, id, from, today),
      moneyBetween(ctx, id, from, today),
      ctx.db.query("services").collect(),
    ]);
    const days = new Map<string, string[]>(keys.map((k) => [k, []]));
    for (let x = from; x <= today; x = addDays(x, 1)) days.get(x.slice(0, 7))!.push(x);
    const visited = appts.filter((a) => a.status === "visited");
    const month = (ts: number) => clinicNow(ts).date.slice(0, 7);
    const revenueOf = (test: (p: { at: number; appointmentId: string }) => boolean) =>
      sum(money.payments.filter((p) => test({ at: p.paidAt, appointmentId: p.appointmentId }))) -
      sum(money.refunds.filter((r) => test({ at: r.refundedAt, appointmentId: r.appointmentId })));

    const serviceOfPayment = new Map<Id<"payments">, Id<"services">>();
    for (const p of money.payments) serviceOfPayment.set(p._id, p.serviceId);
    const structure = new Map<Id<"services">, { visits: number; revenue: number }>();
    const cell = (s: Id<"services">) => {
      if (!structure.has(s)) structure.set(s, { visits: 0, revenue: 0 });
      return structure.get(s)!;
    };
    for (const a of visited) cell(a.serviceId).visits++;
    for (const p of money.payments) cell(p.serviceId).revenue += p.amount;
    for (const r of money.refunds) {
      const s = serviceOfPayment.get(r.paymentId) ?? (await ctx.db.get(r.paymentId))!.serviceId;
      cell(s).revenue -= r.amount;
    }
    const revenue = revenueOf(() => true);
    const paidVisits = new Set(money.payments.map((p) => p.appointmentId)).size;
    return {
      patients: new Set(visited.map((a) => a.patientId)).size,
      visits: visited.length,
      revenue,
      averageCheck: paidVisits ? Math.round(revenue / paidVisits) : 0,
      load: load(d, ex, appts, [...days.values()].flat()),
      byMonth: keys.map((k) => ({
        month: k,
        visits: visited.filter((a) => a.date.startsWith(k)).length,
        revenue: revenueOf((p) => month(p.at) === k),
        load: load(d, ex, appts, days.get(k)!),
      })),
      services: [...structure]
        .map(([sid, x]) => ({
          name: services.find((s) => s._id === sid)?.name ?? "—",
          ...x,
        }))
        .sort((a, b) => b.visits - a.visits),
    };
  },
});
