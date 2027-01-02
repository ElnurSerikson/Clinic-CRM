import { ConvexError } from "convex/values";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { clinicNow, dayStartTs, fits, isDate, overlaps, workingIntervals, type Interval } from "./schedule";

export function fail(message: string): never {
  throw new ConvexError(message);
}

export async function must<T>(value: Promise<T | null>, message: string): Promise<T> {
  return (await value) ?? fail(message);
}

/** Чтение по id без повторов: Convex считает каждое чтение, даже если документ в этом запросе уже брали. */
export function reader(ctx: QueryCtx) {
  const seen = new Map<string, Promise<unknown>>();
  return <T extends TableNames>(id: Id<T>): Promise<Doc<T> | null> => {
    if (!seen.has(id)) seen.set(id, ctx.db.get(id));
    return seen.get(id) as Promise<Doc<T> | null>;
  };
}

export const fullName = (p: { lastName: string; firstName: string; middleName?: string }) =>
  [p.lastName, p.firstName, p.middleName].filter(Boolean).join(" ");

/** «Нурланова А. С.» */
export const shortName = (p: { lastName: string; firstName: string; middleName?: string }) =>
  [p.lastName, ...[p.firstName, p.middleName].filter(Boolean).map((s) => s![0] + ".")].join(" ");

/** Приводим к виду 7XXXXXXXXXX, чтобы «8 700…» и «+7 700…» совпадали. */
export function phoneDigits(phone?: string) {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "8") return "7" + d.slice(1);
  // Десять цифр — номер без кода страны. С «+» или с «8» впереди это недописанный номер, код не добавляем.
  if (d.length === 10 && d[0] !== "8" && !phone!.trim().startsWith("+")) return "7" + d;
  return d;
}

type PersonInput = {
  lastName: string;
  firstName: string;
  middleName?: string;
  phone?: string;
  birthDate?: string;
  iin?: string;
  email?: string;
};

const clean = (s?: string) => s?.trim() || undefined;

export function cleanPerson<T extends PersonInput>(p: T): T {
  const out = {
    ...p,
    lastName: p.lastName.trim(),
    firstName: p.firstName.trim(),
    middleName: clean(p.middleName),
    phone: clean(p.phone),
    birthDate: clean(p.birthDate),
    iin: clean(p.iin),
    email: clean(p.email),
  };
  if (!out.lastName) fail("Укажите фамилию");
  if (!out.firstName) fail("Укажите имя");
  if (out.iin && !/^\d{12}$/.test(out.iin)) fail("ИИН должен состоять из 12 цифр");
  if (out.phone && phoneDigits(out.phone).length !== 11) fail("Проверьте номер телефона");
  if (out.birthDate && !isDate(out.birthDate)) fail("Проверьте дату рождения");
  return out;
}

export function checkMoney(amount: number, { zero = false } = {}) {
  if (!Number.isInteger(amount) || amount < 0 || (!zero && amount === 0))
    fail("Сумма должна быть целым положительным числом");
}

export function checkSlot(slot: Interval) {
  const ok = Number.isInteger(slot.start) && Number.isInteger(slot.end);
  if (!ok || slot.start < 0 || slot.end > 1440 || slot.end <= slot.start)
    fail("Проверьте время и продолжительность");
}

export function loadExceptions(ctx: QueryCtx, doctorId: Id<"doctors">) {
  return ctx.db
    .query("doctorExceptions")
    .withIndex("by_doctor", (q) => q.eq("doctorId", doctorId))
    .collect();
}

export const slotOf = (a: { start: number; duration: number }): Interval => ({
  start: a.start,
  end: a.start + a.duration,
});

/** Проверка доступности. Мутации Convex сериализуемы, поэтому гонок с сайтом не будет. */
export async function assertAvailable(
  ctx: QueryCtx,
  doctor: Doc<"doctors">,
  date: string,
  slot: Interval,
  ignore?: Id<"appointments">,
) {
  if (!isDate(date)) fail("Проверьте дату записи");
  checkSlot(slot);
  const work = workingIntervals(doctor.week, await loadExceptions(ctx, doctor._id), date);
  if (!fits(work, slot)) fail("Это время вне рабочего графика врача");
  const day = await ctx.db
    .query("appointments")
    .withIndex("by_doctor", (q) => q.eq("doctorId", doctor._id).eq("date", date))
    .collect();
  if (day.some((a) => a._id !== ignore && !a.cancelledAt && overlaps(slotOf(a), slot)))
    fail("Это время уже занято другой записью");
}

/** Деньги по всем визитам пациента за два чтения, а не по два на каждый визит. */
export async function patientMoney(ctx: QueryCtx, patientId: Id<"patients">) {
  const [payments, refunds] = await Promise.all([
    ctx.db
      .query("payments")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect(),
    ctx.db
      .query("refunds")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect(),
  ]);
  return (a: Doc<"appointments">) => moneyOf(
    a,
    payments.filter((p) => p.appointmentId === a._id),
    refunds.filter((r) => r.appointmentId === a._id),
  );
}

function moneyOf(a: Doc<"appointments">, payments: Doc<"payments">[], refunds: Doc<"refunds">[]) {
  const paid = sum(payments) - sum(refunds);
  return { payments, refunds, paid, left: Math.max(0, a.price - paid) };
}

export async function appointmentMoney(ctx: QueryCtx, a: Doc<"appointments">) {
  const [payments, refunds] = await Promise.all([
    ctx.db
      .query("payments")
      .withIndex("by_appointment", (q) => q.eq("appointmentId", a._id))
      .collect(),
    ctx.db
      .query("refunds")
      .withIndex("by_appointment", (q) => q.eq("appointmentId", a._id))
      .collect(),
  ]);
  return moneyOf(a, payments, refunds);
}

export const sum = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);

export function groupSum<K extends string>(rows: { amount: number }[], key: (r: any) => K) {
  const m = new Map<K, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + r.amount);
  return m;
}

/** Доходы пациента без визита. Архивные не считаются вместе со своими возвратами: в архив убирают ошибочный доход. */
export const patientIncomes = async (ctx: QueryCtx, patientId: Id<"patients">) =>
  (
    await ctx.db
      .query("incomes")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect()
  ).filter((r) => r.archivedAt === undefined);

/** День, когда деньги уже перешли из рук в руки. */
export function checkPast(date: string, what: string) {
  if (!isDate(date)) fail("Укажите дату");
  if (date > clinicNow(Date.now()).date) fail(`${what} ещё не наступила`);
}
/** Сегодня — текущее время, прошлый день — его начало. Если день не меняли, время остаётся прежним. */
export function momentAt(date?: string, old?: number) {
  const now = Date.now();
  if (old !== undefined && (date === undefined || clinicNow(old).date === date)) return old;
  return date === undefined || date === clinicNow(now).date ? now : dayStartTs(date);
}

/** Возвраты по оплате визита или по доходу без визита. */
export const refundsOf = (ctx: QueryCtx, id: Id<"payments"> | Id<"incomes">) => {
  const payment = ctx.db.normalizeId("payments", id);
  const q = ctx.db.query("refunds");
  return (
    payment ? q.withIndex("by_payment", (x) => x.eq("paymentId", payment)) : q.withIndex("by_income", (x) => x.eq("incomeId", id as Id<"incomes">))
  ).collect();
};

/** Платёж за визит. Пересчитать пациента должен тот, кто вызвал. */
export async function addPayment(
  ctx: MutationCtx,
  a: Doc<"appointments">,
  { date, ...p }: Pick<Doc<"payments">, "amount" | "method" | "staffId" | "comment"> & { /** День оплаты, если её вносят прошлым числом. */ date?: string },
) {
  if (a.cancelledAt) fail("Запись отменена");
  if (a.status !== "visited") fail("Сначала отметьте, что пациент пришёл");
  checkMoney(p.amount);
  if (date !== undefined) checkPast(date, "Дата оплаты");
  await must(ctx.db.get(p.staffId), "Сотрудник не найден");
  if (p.amount > (await appointmentMoney(ctx, a)).left) fail("Сумма больше остатка к оплате");
  return await ctx.db.insert("payments", {
    ...p,
    comment: p.comment?.trim() || undefined,
    appointmentId: a._id,
    patientId: a.patientId,
    doctorId: a.doctorId,
    serviceId: a.serviceId,
    paidAt: momentAt(date),
  });
}

/**
 * Любая правка пациента, которую видно в реестре, идёт только через эту функцию:
 * без отметки changedAt открытые списки и поиск её не увидят.
 */
export const touchPatient = (ctx: MutationCtx, id: Id<"patients">, p: Partial<Omit<Doc<"patients">, "_id" | "_creationTime" | "changedAt">>) =>
  ctx.db.patch(id, { ...p, changedAt: ctx.db.vars.commitTs });

/** Пересчёт показателей пациента из первичных данных после любого изменения. */
export async function recomputePatient(ctx: MutationCtx, patientId: Id<"patients">) {
  const [appts, payments, allRefunds, incomes] = await Promise.all([
    ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect(),
    ctx.db
      .query("payments")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect(),
    ctx.db
      .query("refunds")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect(),
    patientIncomes(ctx, patientId),
  ]);
  const live = new Set(incomes.map((r) => r._id));
  const refunds = allRefunds.filter((r) => !r.incomeId || live.has(r.incomeId));
  const active = appts.filter((a) => !a.cancelledAt);
  const visited = active.filter((a) => a.status === "visited");
  const last = (rows: Doc<"appointments">[]) => rows.map((a) => a.date).sort().at(-1);
  const paidBy = groupSum(payments, (p) => p.appointmentId);
  const backBy = groupSum(refunds, (r) => r.appointmentId);
  const rendered = visited.filter((a) => a.rendered);
  const stats: Doc<"patients">["stats"] = {
    visits: visited.length,
    lastVisit: last(visited),
    lastNoShow: last(active.filter((a) => a.status === "noshow")),
    rendered: rendered.reduce((s, a) => s + a.price, 0),
    paid: sum(payments) - sum(refunds) + sum(incomes),
    debt: rendered.reduce(
      (s, a) => s + Math.max(0, a.price - (paidBy.get(a._id) ?? 0) + (backBy.get(a._id) ?? 0)),
      0,
    ),
    doctorIds: [
      ...new Set(active.filter((a) => a.status !== "noshow").map((a) => a.doctorId)),
    ],
  };
  // Перенос времени или комментарий показателей не меняют: лишняя запись заново разослала бы карточку всем.
  const old = (await ctx.db.get(patientId))?.stats;
  const keys = Object.keys(stats) as (keyof typeof stats)[];
  if (old && keys.every((k) => JSON.stringify(stats[k]) === JSON.stringify(old[k]))) return;
  await touchPatient(ctx, patientId, { stats });
}

export const emptyStats = { visits: 0, rendered: 0, paid: 0, debt: 0, doctorIds: [] };
