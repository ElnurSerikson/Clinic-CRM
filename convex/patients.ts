import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import {
  appointmentMoney,
  cleanPerson,
  emptyStats,
  fail,
  fullName,
  must,
  patientIncomes, refundsOf,
  phoneDigits,
} from "./lib/model";
import { clearPhoto, photoArgs, photoUrl, photoUrls, replacePhoto } from "./lib/photo";
import { plain } from "./lib/text";
import { clinicNow, isDate, momentOf } from "./lib/schedule";
import { person } from "./schema";

/** Реестр целиком с производными показателями: поиск и фильтры мгновенно работают на клиенте. */
export const list = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const [patients, upcoming] = await Promise.all([
      ctx.db.query("patients").collect(),
      ctx.db
        .query("appointments")
        .withIndex("by_date", (q) => q.gte("date", today))
        .collect(),
    ]);
    const next = new Map<Id<"patients">, string>();
    const todayIds = new Set<Id<"patients">>();
    for (const a of upcoming) {
      if (a.cancelledAt || a.status !== "booked") continue;
      if (a.date === today) todayIds.add(a.patientId);
      if (!next.has(a.patientId) || a.date < next.get(a.patientId)!) next.set(a.patientId, a.date);
    }
    return Promise.all(
      patients.map(async (p) => ({
        _id: p._id,
        photo: await photoUrl(ctx, p),
        createdAt: p._creationTime,
        name: fullName(p),
        phone: p.phone,
        phoneDigits: p.phoneDigits,
        iin: p.iin,
        birthDate: p.birthDate,
        ...p.stats,
        nextVisit: next.get(p._id),
        today: todayIds.has(p._id),
        archived: p.archivedAt !== undefined,
      })),
    );
  },
});

/** Лёгкий поиск для дровера записи. */
/** Подходит ли пациент под запрос: части ФИО в любом порядке, телефон или ИИН. */
function matches(text: string) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const digits = text.replace(/\D/g, "");
  const isNumber = digits.length >= 3 && !/\p{L}/u.test(text);
  const tail = digits.replace(/^8(?=\d)/, "7");
  return (p: Doc<"patients">) =>
    isNumber
      ? p.phoneDigits.includes(digits) || p.phoneDigits.includes(tail) || !!p.iin?.includes(digits)
      : words.every((w) => plain(fullName(p)).includes(w));
}

export const search = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) => {
    if (!text.trim()) return [];
    const all = await ctx.db.query("patients").collect();
    const found = all.filter((p) => p.archivedAt === undefined).filter(matches(text)).slice(0, 8);
    return Promise.all(found.map((p) => brief(ctx, p)));
  },
});

/** Поиск по всей базе вместе с архивом: оплату принимают и от тех, кого убрали из списка. Пустой запрос — все. */
export const find = query({
  args: { text: v.string() },
  handler: async (ctx, { text }) =>
    (await ctx.db.query("patients").collect())
      .filter(matches(text))
      .map((p) => ({ _id: p._id, name: fullName(p), birthDate: p.birthDate, phone: p.phone }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru")),
});

const brief = async (ctx: QueryCtx, p: Doc<"patients">) => ({
  _id: p._id,
  photo: await photoUrl(ctx, p),
  name: fullName(p),
  birthDate: p.birthDate,
  sex: p.sex,
  phone: p.phone,
  iin: p.iin,
  visits: p.stats.visits,
  archived: p.archivedAt !== undefined,
});

export const getBrief = query({
  args: { id: v.id("patients") },
  handler: async (ctx, { id }) => {
    const p = await ctx.db.get(id);
    return p && (await brief(ctx, p));
  },
});

/**
 * Совпадение ИИН — всегда дубликат. Совпадение телефона — повод проверить:
 * один номер может быть у членов семьи, поэтому его можно подтвердить через force.
 */
export const create = mutation({
  args: { ...person, force: v.boolean() },
  handler: async (ctx, { force, ...raw }) => {
    const p = cleanPerson(raw);
    if (!p.phone) fail("Укажите телефон");
    const digits = phoneDigits(p.phone);
    if (p.iin) {
      const same = await ctx.db
        .query("patients")
        .withIndex("by_iin", (q) => q.eq("iin", p.iin))
        .collect();
      if (same.length) return { id: null, reason: "iin" as const, matches: await Promise.all(same.map((p) => brief(ctx, p))) };
    }
    if (!force) {
      const same = await ctx.db
        .query("patients")
        .withIndex("by_phone", (q) => q.eq("phoneDigits", digits))
        .collect();
      if (same.length) return { id: null, reason: "phone" as const, matches: await Promise.all(same.map((p) => brief(ctx, p))) };
    }
    const id = await ctx.db.insert("patients", { ...p, phoneDigits: digits, stats: emptyStats });
    return { id, reason: null, matches: [] };
  },
});

export const update = mutation({
  args: { id: v.id("patients"), ...person },
  handler: async (ctx, { id, ...raw }) => {
    const p = cleanPerson(raw);
    if (!p.phone) fail("Укажите телефон");
    if (p.iin) {
      const same = await ctx.db
        .query("patients")
        .withIndex("by_iin", (q) => q.eq("iin", p.iin))
        .collect();
      if (same.some((s) => s._id !== id)) fail("Пациент с таким ИИН уже есть в реестре");
    }
    await ctx.db.patch(id, { ...p, sex: p.sex, phoneDigits: phoneDigits(p.phone) });
  },
});

/**
 * Убрать в архив или вернуть, сразу нескольких. Удаления нет: на пациенте держатся записи и платежи.
 * Кого ещё ждут на приём, в архив не убираем и сообщаем, кто остался.
 */
export const setArchived = mutation({
  args: { ids: v.array(v.id("patients")), archived: v.boolean() },
  handler: async (ctx, { ids, archived }) => {
    const { date } = clinicNow(Date.now());
    const done: Id<"patients">[] = [];
    const waiting: string[] = [];
    for (const id of new Set(ids)) {
      const p = await ctx.db.get(id);
      if (!p || (p.archivedAt !== undefined) === archived) continue;
      if (archived) {
        const next = await ctx.db
          .query("appointments")
          .withIndex("by_patient", (q) => q.eq("patientId", id).gte("date", date))
          .collect();
        if (next.some((a) => a.status === "booked" && !a.cancelledAt)) {
          waiting.push(fullName(p));
          continue;
        }
      }
      await ctx.db.patch(id, { archivedAt: archived ? Date.now() : undefined });
      done.push(id);
    }
    return { done, waiting };
  },
});

export const setPhoto = mutation({
  args: { id: v.id("patients"), ...photoArgs },
  handler: async (ctx, { id, ...next }) => {
    const p = await must(ctx.db.get(id), "Пациент не найден");
    await ctx.db.patch(id, await replacePhoto(ctx, p, next));
  },
});

export const removePhoto = mutation({
  args: { id: v.id("patients") },
  handler: async (ctx, { id }) => {
    const p = await must(ctx.db.get(id), "Пациент не найден");
    await ctx.db.patch(id, await clearPhoto(ctx, p));
  },
});

export const setHealth = mutation({
  args: {
    id: v.id("patients"),
    allergies: v.string(),
    chronic: v.string(),
    contraindications: v.string(),
  },
  handler: (ctx, { id, ...h }) =>
    ctx.db.patch(id, {
      allergies: h.allergies.trim() || undefined,
      chronic: h.chronic.trim() || undefined,
      contraindications: h.contraindications.trim() || undefined,
    }),
});

export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("patients", args.id);
    const p = id && (await ctx.db.get(id));
    if (!p) return null;
    return { ...p, ...(await photoUrls(ctx, p)) };
  },
});

/** Все записи пациента с деньгами: основа табов «Посещения», «Финансы» и «Аналитика». */
export const visits = query({
  args: { id: v.id("patients") },
  handler: async (ctx, { id }) => {
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", id))
      .order("desc")
      .collect();
    return Promise.all(
      rows.map(async (a) => {
        const [doctor, service, money] = await Promise.all([
          ctx.db.get(a.doctorId),
          ctx.db.get(a.serviceId),
          appointmentMoney(ctx, a),
        ]);
        const staff = async (sid: Id<"staff">) => (await ctx.db.get(sid))?.name ?? "—";
        return {
          _id: a._id,
          date: a.date,
          start: a.start,
          duration: a.duration,
          visitType: a.visitType,
          status: a.status,
          rendered: a.rendered,
          cancelled: a.cancelledAt !== undefined,
          price: a.price,
          paid: money.paid,
          left: money.left,
          doctor: doctor ? fullName(doctor) : "—",
          service: service?.name ?? "—",
          operations: await Promise.all([
            ...money.payments.map(async (p) => ({
              _id: p._id as string,
              kind: "payment" as const,
              at: p.paidAt,
              amount: p.amount,
              method: p.method,
              staff: await staff(p.staffId),
              comment: p.comment,
            })),
            ...money.refunds.map(async (r) => ({
              _id: r._id as string,
              kind: "refund" as const,
              at: r.refundedAt,
              amount: r.amount,
              method: r.method ?? money.payments.find((p) => p._id === r.paymentId)!.method,
              staff: await staff(r.staffId),
              comment: r.reason as string | undefined,
            })),
          ]),
        };
      }),
    );
  },
});

/** Доходы пациента без привязки к визиту и возвраты по ним: в истории платежей стоят рядом с оплатами визитов. */
export const incomes = query({
  args: { id: v.id("patients") },
  handler: async (ctx, { id }) =>
    (
      await Promise.all(
        (await patientIncomes(ctx, id)).map(async (r) => {
          const about = {
            title: r.title,
            service: r.serviceId && (await ctx.db.get(r.serviceId))?.name,
            category: r.categoryId ? ((await ctx.db.get(r.categoryId))?.name ?? "—") : "Оплата услуг",
          };
          return [
            { ...about, _id: r._id as string, kind: "income" as "income" | "refund", at: momentOf(r), amount: r.amount, method: r.method, comment: r.comment },
            ...(await refundsOf(ctx, r._id)).map((b) => ({
              ...about,
              _id: b._id as string,
              kind: "refund" as "income" | "refund",
              at: b.refundedAt,
              amount: b.amount,
              method: b.method ?? r.method,
              comment: b.reason as string | undefined,
            })),
          ];
        }),
      )
    ).flat(),
});

export const medcard = query({
  args: { id: v.id("patients") },
  handler: async (ctx, { id }) => {
    const [notes, prescriptions] = await Promise.all([
      ctx.db
        .query("medicalNotes")
        .withIndex("by_patient", (q) => q.eq("patientId", id))
        .order("desc")
        .collect(),
      ctx.db
        .query("prescriptions")
        .withIndex("by_patient", (q) => q.eq("patientId", id))
        .order("desc")
        .collect(),
    ]);
    const doctor = async (did?: Id<"doctors">) => {
      const d = did && (await ctx.db.get(did));
      return d ? fullName(d) : null;
    };
    return {
      notes: await Promise.all(
        notes.map(async (n) => ({ ...n, doctor: await doctor(n.doctorId) })),
      ),
      prescriptions: await Promise.all(
        prescriptions.map(async (n) => ({ ...n, doctor: await doctor(n.doctorId) })),
      ),
    };
  },
});

const noteFields = {
  doctorId: v.optional(v.id("doctors")),
  date: v.string(),
  complaints: v.string(),
  diagnosis: v.string(),
  conclusion: v.string(),
};
type NoteInput = { doctorId?: Id<"doctors">; date: string; complaints: string; diagnosis: string; conclusion: string };
function cleanNote(a: NoteInput) {
  if (!isDate(a.date)) fail("Проверьте дату");
  const text = {
    complaints: a.complaints.trim() || undefined,
    diagnosis: a.diagnosis.trim() || undefined,
    conclusion: a.conclusion.trim() || undefined,
  };
  if (!Object.values(text).some(Boolean)) fail("Заполните хотя бы одно поле");
  // Явный undefined нужен правке: так очищенное поле убирается из записи.
  return { doctorId: a.doctorId, date: a.date, ...text };
}

export const addNote = mutation({
  args: { patientId: v.id("patients"), ...noteFields },
  handler: async (ctx, { patientId, ...a }) => {
    await ctx.db.insert("medicalNotes", { patientId, ...cleanNote(a) });
  },
});

export const updateNote = mutation({
  args: { id: v.id("medicalNotes"), ...noteFields },
  handler: async (ctx, { id, ...a }) => {
    await must(ctx.db.get(id), "Запись не найдена");
    await ctx.db.patch(id, cleanNote(a));
  },
});

const prescriptionKind = v.union(v.literal("drug"), v.literal("procedure"), v.literal("advice"));
const prescriptionFields = {
  doctorId: v.optional(v.id("doctors")),
  date: v.string(),
  kind: prescriptionKind,
  title: v.string(),
  details: v.string(),
};
type PrescriptionInput = {
  doctorId?: Id<"doctors">;
  date: string;
  kind: "drug" | "procedure" | "advice";
  title: string;
  details: string;
};
function cleanPrescription(a: PrescriptionInput) {
  if (!isDate(a.date)) fail("Проверьте дату");
  if (!a.title.trim()) fail("Укажите назначение");
  return { doctorId: a.doctorId, date: a.date, kind: a.kind, title: a.title.trim(), details: a.details.trim() || undefined };
}

export const addPrescription = mutation({
  args: { patientId: v.id("patients"), ...prescriptionFields },
  handler: async (ctx, { patientId, ...a }) => {
    await ctx.db.insert("prescriptions", { patientId, ...cleanPrescription(a) });
  },
});

export const updatePrescription = mutation({
  args: { id: v.id("prescriptions"), ...prescriptionFields },
  handler: async (ctx, { id, ...a }) => {
    await must(ctx.db.get(id), "Назначение не найдено");
    await ctx.db.patch(id, cleanPrescription(a));
  },
});
