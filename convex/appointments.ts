import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  appointmentMoney,
  assertAvailable,
  checkMoney,
  fail,
  fullName,
  loadExceptions,
  must,
  recomputePatient,
  shortName,
  slotOf,
} from "./lib/model";
import { clinicNow, workingIntervals } from "./lib/schedule";
import { payMethod, visitStatus, visitType } from "./schema";

const fields = {
  date: v.string(),
  start: v.number(),
  duration: v.number(),
  doctorId: v.id("doctors"),
  patientId: v.id("patients"),
  serviceId: v.id("services"),
  visitType,
  price: v.number(),
  comment: v.optional(v.string()),
};

/** Календарь на день: активные врачи-колонки, их рабочие интервалы и записи. Записи неактивных врачей остаются в их карточках. */
export const day = query({
  args: { date: v.string() },
  handler: async (ctx, { date }) => {
    const appts = (
      await ctx.db
        .query("appointments")
        .withIndex("by_date", (q) => q.eq("date", date))
        .collect()
    ).filter((a) => !a.cancelledAt);
    const doctors = (await ctx.db.query("doctors").collect())
      .filter((d) => d.active)
      .sort((a, b) => a.lastName.localeCompare(b.lastName, "ru"));
    const cards = await Promise.all(
      appts.map(async (a) => {
        const [patient, service] = await Promise.all([
          ctx.db.get(a.patientId),
          ctx.db.get(a.serviceId),
        ]);
        return {
          _id: a._id,
          doctorId: a.doctorId,
          start: a.start,
          duration: a.duration,
          status: a.status,
          visitType: a.visitType,
          patient: patient ? shortName(patient) : "—",
          service: service?.name ?? "—",
        };
      }),
    );
    return Promise.all(
      doctors.map(async (d) => ({
        _id: d._id,
        name: shortName(d),
        specialization: d.specialization,
        photo: d.photoId ? await ctx.storage.getUrl(d.photoId) : null,
        work: workingIntervals(d.week, await loadExceptions(ctx, d._id), date),
        appointments: cards.filter((c) => c.doctorId === d._id),
      })),
    );
  },
});

/** Данные для выпадающих списков дровера: активные врачи и доступные им услуги. */
export const options = query({
  args: {},
  handler: async (ctx) => {
    const [doctors, services, links] = await Promise.all([
      ctx.db.query("doctors").collect(),
      ctx.db.query("services").collect(),
      ctx.db.query("doctorServices").collect(),
    ]);
    const byId = new Map(services.map((s) => [s._id, s]));
    return doctors
      .filter((d) => d.active)
      .sort((a, b) => a.lastName.localeCompare(b.lastName, "ru"))
      .map((d) => ({
        _id: d._id,
        name: fullName(d),
        specialization: d.specialization,
        services: links
          .filter((l) => l.doctorId === d._id)
          .flatMap((l) => {
            const s = byId.get(l.serviceId);
            return s?.active && s.archivedAt === undefined
              ? [{ _id: s._id, name: s.name, price: s.price, duration: s.duration }]
              : [];
          })
          .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      }));
  },
});

export const get = query({
  args: { id: v.id("appointments") },
  handler: async (ctx, { id }) => {
    const a = await ctx.db.get(id);
    if (!a) return null;
    const [doctor, service, money] = await Promise.all([
      ctx.db.get(a.doctorId),
      ctx.db.get(a.serviceId),
      appointmentMoney(ctx, a),
    ]);
    return {
      ...a,
      doctorName: doctor ? fullName(doctor) : "—",
      serviceName: service?.name ?? "—",
      paid: money.paid,
      left: money.left,
      payments: await Promise.all(
        money.payments.map(async (p) => ({
          _id: p._id,
          amount: p.amount,
          method: p.method,
          paidAt: p.paidAt,
          refunded: money.refunds
            .filter((r) => r.paymentId === p._id)
            .reduce((s, r) => s + r.amount, 0),
          staff: (await ctx.db.get(p.staffId))?.name ?? "—",
        })),
      ),
    };
  },
});

async function assertServiceFor(
  ctx: QueryCtx,
  doctor: Doc<"doctors">,
  serviceId: Id<"services">,
) {
  const service = await must(ctx.db.get(serviceId), "Услуга не найдена");
  if (service.archivedAt !== undefined) fail("Услуга в архиве и недоступна для записи");
  if (!service.active) fail("Услуга неактивна и недоступна для записи");
  const link = await ctx.db
    .query("doctorServices")
    .withIndex("by_doctor", (q) => q.eq("doctorId", doctor._id).eq("serviceId", serviceId))
    .unique();
  if (!link) fail("Этот врач не оказывает выбранную услугу");
}

async function activeDoctor(ctx: QueryCtx, id: Id<"doctors">) {
  const doctor = await must(ctx.db.get(id), "Врач не найден");
  if (!doctor.active) fail("Врач неактивен и недоступен для новых записей");
  return doctor;
}

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const doctor = await activeDoctor(ctx, args.doctorId);
    await must(ctx.db.get(args.patientId), "Пациент не найден");
    await assertServiceFor(ctx, doctor, args.serviceId);
    checkMoney(args.price, { zero: true });
    await assertAvailable(ctx, doctor, args.date, slotOf(args));
    const id = await ctx.db.insert("appointments", {
      ...args,
      comment: args.comment?.trim() || undefined,
      status: "booked",
      rendered: false,
      source: "staff",
    });
    await recomputePatient(ctx, args.patientId);
    await unarchive(ctx, args.patientId);
    return id;
  },
});

export const update = mutation({
  args: { id: v.id("appointments"), ...fields, status: visitStatus, rendered: v.boolean() },
  handler: async (ctx, { id, ...next }) => {
    const prev = await live(ctx, id);
    const { paid, payments } = await appointmentMoney(ctx, prev);
    const doctorChanged = prev.doctorId !== next.doctorId;
    const serviceChanged = prev.serviceId !== next.serviceId;
    const patientChanged = prev.patientId !== next.patientId;

    checkMoney(next.price, { zero: true });
    // Платёж уже относится к конкретному пациенту, врачу и услуге.
    if (payments.length && (doctorChanged || serviceChanged || patientChanged))
      fail("По записи есть платежи: пациента, врача и услугу изменить нельзя");
    if (next.price < paid)
      fail("Стоимость не может быть меньше оплаченного. Сначала оформите возврат");
    if (next.status !== "visited" && paid > 0)
      fail("По записи есть оплата. Сначала оформите возврат");
    if (next.status !== "booked" && next.date > clinicNow(Date.now()).date)
      fail("Визит ещё не наступил: отметить явку или неявку нельзя");
    if (patientChanged) await must(ctx.db.get(next.patientId), "Пациент не найден");

    const moved =
      doctorChanged ||
      prev.date !== next.date ||
      prev.start !== next.start ||
      prev.duration !== next.duration;
    if (moved || serviceChanged) {
      const doctor = doctorChanged
        ? await activeDoctor(ctx, next.doctorId)
        : await must(ctx.db.get(next.doctorId), "Врач не найден");
      if (doctorChanged || serviceChanged) await assertServiceFor(ctx, doctor, next.serviceId);
      if (moved) await assertAvailable(ctx, doctor, next.date, slotOf(next), id);
    }
    await ctx.db.patch(id, {
      ...next,
      comment: next.comment?.trim() || undefined,
      rendered: next.status === "visited" && next.rendered,
    });
    await recomputePatient(ctx, next.patientId);
    if (patientChanged) {
      await recomputePatient(ctx, prev.patientId);
      await unarchive(ctx, next.patientId);
    }
  },
});

export const cancel = mutation({
  args: { id: v.id("appointments") },
  handler: async (ctx, { id }) => {
    const a = await live(ctx, id);
    if (a.status !== "booked") fail("Отменить можно только ожидаемую запись");
    await ctx.db.patch(id, { cancelledAt: Date.now() });
    await recomputePatient(ctx, a.patientId);
  },
});

/** Возврат отменённой записи: только если время всё ещё свободно. */
export const restore = mutation({
  args: { id: v.id("appointments") },
  handler: async (ctx, { id }) => {
    const a = await must(ctx.db.get(id), "Запись не найдена");
    if (!a.cancelledAt) return;
    await assertAvailable(ctx, await activeDoctor(ctx, a.doctorId), a.date, slotOf(a), id);
    await ctx.db.patch(id, { cancelledAt: undefined });
    await recomputePatient(ctx, a.patientId);
    await unarchive(ctx, a.patientId);
  },
});

/** Единственная точка, где появляется платёж: и для расписания, и для карточки пациента. */
export const pay = mutation({
  args: {
    id: v.id("appointments"),
    amount: v.number(),
    method: payMethod,
    staffId: v.id("staff"),
    comment: v.optional(v.string()),
  },
  handler: async (ctx, { id, amount, method, staffId, comment }) => {
    const a = await live(ctx, id);
    if (a.status !== "visited") fail("Сначала отметьте, что пациент пришёл");
    checkMoney(amount);
    await must(ctx.db.get(staffId), "Сотрудник не найден");
    const { left } = await appointmentMoney(ctx, a);
    if (amount > left) fail("Сумма больше остатка к оплате");
    await ctx.db.insert("payments", {
      appointmentId: id,
      patientId: a.patientId,
      doctorId: a.doctorId,
      serviceId: a.serviceId,
      amount,
      method,
      staffId,
      comment: comment?.trim() || undefined,
      paidAt: Date.now(),
    });
    await recomputePatient(ctx, a.patientId);
  },
});

/** Пациента снова записали — значит, он вернулся из архива. */
async function unarchive(ctx: MutationCtx, id: Id<"patients">) {
  if ((await ctx.db.get(id))?.archivedAt !== undefined) await ctx.db.patch(id, { archivedAt: undefined });
}

async function live(ctx: MutationCtx, id: Id<"appointments">) {
  const a = await must(ctx.db.get(id), "Запись не найдена");
  if (a.cancelledAt) fail("Запись отменена");
  return a;
}
