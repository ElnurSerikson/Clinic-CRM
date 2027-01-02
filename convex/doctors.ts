import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  cleanPerson,
  fail,
  fullName,
  loadExceptions,
  must,
  reader,
  slotOf,
  sum,
} from "./lib/model";
import { clearPhoto, photoArgs, photoUrl, photoUrls, replacePhoto } from "./lib/photo";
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

/** Свободные окна врача на дату, без учёта текущего времени: минуту знает браузер, и запрос не повторяется весь день. */
const windowsOn = (d: Doc<"doctors">, ex: Exception[], appts: Doc<"appointments">[], date: string) =>
  d.active
    ? freeWindows(
        workingIntervals(d.week, ex, date),
        appts.filter((a) => a.date === date).map(slotOf),
      )
    : [];

/** Карточки врачей и их окна на сегодня и завтра. Остальное для фильтра и сортировок — в freeOn, nextFree и month: оно нужно редко. */
export const list = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const [doctors, allLinks, services] = await Promise.all([
      ctx.db.query("doctors").collect(),
      ctx.db.query("doctorServices").collect(),
      ctx.db.query("services").collect(),
    ]);
    const archived = new Set(services.filter((s) => s.archivedAt !== undefined).map((s) => s._id));
    const links = allLinks.filter((l) => !archived.has(l.serviceId));
    const tomorrow = addDays(today, 1);
    return Promise.all(
      doctors.map(async (d) => {
        const [ex, appts] = d.active
          ? await Promise.all([loadExceptions(ctx, d._id), apptsBetween(ctx, d._id, today, tomorrow)])
          : [[], []];
        return {
          _id: d._id,
          name: fullName(d),
          specialization: d.specialization,
          practiceSince: d.practiceSince,
          active: d.active,
          photo: await photoUrl(ctx, d),
          serviceIds: links.filter((l) => l.doctorId === d._id).map((l) => l.serviceId),
          worksToday: d.active && workingIntervals(d.week, ex, today).length > 0,
          windowsToday: windowsOn(d, ex, appts, today),
          freeTomorrow: windowsOn(d, ex, appts, tomorrow).length > 0,
        };
      }),
    );
  },
});

const activeDoctors = async (ctx: QueryCtx) => (await ctx.db.query("doctors").collect()).filter((d) => d.active);

/** Окна активных врачей на выбранную в фильтре дату. */
export const freeOn = query({
  args: { date: v.string() },
  handler: async (ctx, { date }) =>
    Promise.all(
      (await activeDoctors(ctx)).map(async (d) => {
        const [ex, appts] = await Promise.all([loadExceptions(ctx, d._id), apptsBetween(ctx, d._id, date, date)]);
        return { _id: d._id, windows: windowsOn(d, ex, appts, date) };
      }),
    ),
});

/** Первое свободное окно начиная с завтра: окна на сегодня уже есть в list. Читает день за днём и останавливается на найденном. */
export const nextFree = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) =>
    Promise.all(
      (await activeDoctors(ctx)).map(async (d) => {
        const ex = await loadExceptions(ctx, d._id);
        for (let i = 1; i <= HORIZON; i++) {
          const date = addDays(today, i);
          if (!workingIntervals(d.week, ex, date).length) continue;
          const [w] = windowsOn(d, ex, await apptsBetween(ctx, d._id, date, date), date);
          if (w) return { _id: d._id, next: { date, start: w.start } };
        }
        return { _id: d._id, next: null };
      }),
    ),
});

/** Загруженность и выручка за последние 30 дней: только для сортировок по ним. */
export const month = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const past = Array.from({ length: 30 }, (_, i) => addDays(today, i - 29));
    return Promise.all(
      (await ctx.db.query("doctors").collect()).map(async (d) => {
        const [ex, appts, money] = await Promise.all([
          loadExceptions(ctx, d._id),
          apptsBetween(ctx, d._id, past[0], today),
          moneyBetween(ctx, d._id, past[0], today),
        ]);
        return { _id: d._id, load: load(d, ex, appts, past), revenue: sum(money.payments) - sum(money.refunds) };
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
      ...(await photoUrls(ctx, d)),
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
    const entry = { name: fullName(d), role: d.specialization || "Врач", doctorId };
    if (staff) await ctx.db.patch(staff._id, entry);
    else await ctx.db.insert("staff", entry);
    return doctorId;
  },
});

export const setPhoto = mutation({
  args: { id: v.id("doctors"), ...photoArgs },
  handler: async (ctx, { id, ...next }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    await ctx.db.patch(id, await replacePhoto(ctx, d, next));
  },
});

export const removePhoto = mutation({
  args: { id: v.id("doctors") },
  handler: async (ctx, { id }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    await ctx.db.patch(id, await clearPhoto(ctx, d));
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

const toBookings = (ctx: QueryCtx, rows: Doc<"appointments">[]) => {
  const get = reader(ctx);
  return Promise.all(
    rows.map(async (a) => {
      const p = await get(a.patientId);
      return { _id: a._id, date: a.date, start: a.start, patient: p ? fullName(p) : "—" };
    }),
  );
};

/** Кого предупредить, прежде чем выключить врача: вместе с ним эти записи пропадут из общего расписания. */
export const upcoming = query({
  args: { id: v.id("doctors") },
  handler: async (ctx, { id }) => toBookings(ctx, await bookedAhead(ctx, id)),
});

/**
 * Включить или выключить, сразу нескольких. Удаления нет: на враче держатся записи и платежи.
 * Без force врачи с ожидаемыми записями остаются включёнными, и мы сообщаем, кто это.
 */
export const setActive = mutation({
  args: { ids: v.array(v.id("doctors")), active: v.boolean(), force: v.boolean() },
  handler: async (ctx, { ids, active, force }) => {
    const done: Id<"doctors">[] = [];
    const waiting: Id<"doctors">[] = [];
    for (const id of new Set(ids)) {
      const d = await ctx.db.get(id);
      if (!d || d.active === active) continue;
      if (!active && !force && (await bookedAhead(ctx, id)).length) {
        waiting.push(id);
        continue;
      }
      await ctx.db.patch(id, { active });
      done.push(id);
    }
    return { done, waiting };
  },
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

/** Все записи врача и его пациенты. Пациент в списке один раз, считаем только состоявшиеся визиты. */
export const patients = query({
  args: { id: v.id("doctors") },
  handler: async (ctx, { id }) => {
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_doctor", (q) => q.eq("doctorId", id))
      .order("desc")
      .collect();
    const [people, services] = await Promise.all([
      Promise.all([...new Set(rows.map((a) => a.patientId))].map((x) => ctx.db.get(x))),
      Promise.all([...new Set(rows.map((a) => a.serviceId))].map((x) => ctx.db.get(x))),
    ]);
    const person = new Map(people.flatMap((p) => (p ? [[p._id, p] as const] : [])));
    const service = new Map(services.flatMap((x) => (x ? [[x._id, x.name] as const] : [])));
    // Записи идут от новых к старым: первый состоявшийся визит в списке — последний по дате.
    const seen = new Map<Id<"patients">, { visits: number; last: string }>();
    for (const a of rows) {
      if (a.cancelledAt || a.status !== "visited") continue;
      const x = seen.get(a.patientId);
      if (x) x.visits++;
      else seen.set(a.patientId, { visits: 1, last: a.date });
    }
    return {
      patients: await Promise.all(
        [...seen].flatMap(([pid, x]) => {
          const p = person.get(pid);
          return p ? [photoUrl(ctx, p).then((photo) => ({ _id: pid, name: fullName(p), phone: p.phone, photo, ...x }))] : [];
        }),
      ),
      visits: rows.map((a) => {
        const p = person.get(a.patientId);
        return {
          _id: a._id,
          date: a.date,
          start: a.start,
          visitType: a.visitType,
          status: a.status,
          cancelled: a.cancelledAt !== undefined,
          patient: p ? fullName(p) : "—",
          service: service.get(a.serviceId) ?? "—",
        };
      }),
    };
  },
});

/** С этой даты заведомо начинается любая история. */
const EVER = "2000-01-01";
/** Сколько месяцев на графиках, включая текущий. */
const CHART_MONTHS = 6;

/** Показатели и услуги — за всю историю врача, по месяцам — за последние полгода. */
export const analytics = query({
  args: { id: v.id("doctors"), today: v.string() },
  handler: async (ctx, { id, today }) => {
    const d = await must(ctx.db.get(id), "Врач не найден");
    const keys = Array.from({ length: CHART_MONTHS }, (_, i) => {
      const x = new Date(today.slice(0, 7) + "-01T00:00:00Z");
      x.setUTCMonth(x.getUTCMonth() - (CHART_MONTHS - 1 - i));
      return x.toISOString().slice(0, 7);
    });
    const [ex, appts, money, services] = await Promise.all([
      loadExceptions(ctx, id),
      apptsBetween(ctx, id, EVER, today),
      moneyBetween(ctx, id, EVER, today),
      ctx.db.query("services").collect(),
    ]);
    const daysFrom = (from: string) => {
      const list: string[] = [];
      for (let x = from; x <= today; x = addDays(x, 1)) list.push(x);
      return list;
    };
    const visited = appts.filter((a) => a.status === "visited");
    const month = (ts: number) => clinicNow(ts).date.slice(0, 7);
    const revenueOf = (test: (p: { at: number; appointmentId: string }) => boolean) =>
      sum(money.payments.filter((p) => test({ at: p.paidAt, appointmentId: p.appointmentId }))) -
      sum(money.refunds.filter((r) => test({ at: r.refundedAt, appointmentId: r.appointmentId! })));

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
      const s = serviceOfPayment.get(r.paymentId!) ?? (await ctx.db.get(r.paymentId!))!.serviceId;
      cell(s).revenue -= r.amount;
    }
    const people = new Map(
      (await Promise.all([...new Set(visited.map((a) => a.patientId))].map((x) => ctx.db.get(x)))).flatMap((p) => (p ? [[p._id, fullName(p)] as const] : [])),
    );
    const revenue = revenueOf(() => true);
    const paidVisits = new Set(money.payments.map((p) => p.appointmentId)).size;
    return {
      patients: new Set(visited.map((a) => a.patientId)).size,
      visits: visited.length,
      revenue,
      averageCheck: paidVisits ? Math.round(revenue / paidVisits) : 0,
      // Считаем с первой записи: до неё врач в CRM ещё не работал. Записи идут по возрастанию даты.
      load: appts.length ? load(d, ex, appts, daysFrom(appts[0].date)) : 0,
      byMonth: keys.map((k) => ({
        month: k,
        visits: visited.filter((a) => a.date.startsWith(k)).length,
        revenue: revenueOf((p) => month(p.at) === k),
      })),
      services: [...structure]
        .map(([sid, x]) => ({
          _id: sid,
          name: services.find((s) => s._id === sid)?.name ?? "—",
          ...x,
          // Последний визит первым.
          times: visited
            .filter((a) => a.serviceId === sid)
            .sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start)
            .map((a) => ({ _id: a._id, date: a.date, start: a.start, price: a.price, patientId: a.patientId, patient: people.get(a.patientId) ?? "—" })),
        }))
        .sort((a, b) => b.visits - a.visits),
    };
  },
});
