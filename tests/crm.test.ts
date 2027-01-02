import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  addDays,
  clinicNow,
  freeWindows,
  weekday,
  workingIntervals,
  type WorkDay,
} from "../convex/lib/schedule";
import { matches } from "../convex/lib/text";
import schema from "../convex/schema";
import { pageNumbers } from "../src/ui/list-tools";

const modules = import.meta.glob(["../convex/**/*.ts", "../convex/_generated/*.js"]);
const today = clinicNow(Date.now()).date;
const everyDay: WorkDay[] = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  start: 540,
  end: 1080,
  breaks: [{ start: 780, end: 840 }],
}));

const setup = () => convexTest(schema, modules);
let t: ReturnType<typeof setup>;
let doctorId: Id<"doctors">;
let serviceId: Id<"services">;
let patientId: Id<"patients">;
let staffId: Id<"staff">;

const patient = (n: number, extra = {}) => ({
  lastName: "Тестов",
  firstName: "Пациент" + n,
  phone: "+7 700 111 22 0" + n,
  force: false,
  ...extra,
});
const booking = (extra = {}) => ({
  date: today,
  start: 600,
  duration: 30,
  doctorId,
  patientId,
  serviceId,
  visitType: "primary" as const,
  price: 20000,
  ...extra,
});
const visited = { status: "visited" as const, rendered: true };
const registry = async () => (await t.query(api.patients.list, {})).rows;
const stats = async () => (await t.query(api.patients.get, { id: patientId }))!.stats;

beforeEach(async () => {
  t = setup();
  doctorId = await t.mutation(api.doctors.save, {
    lastName: "Врачов",
    firstName: "Врач",
    specialization: "Терапевт",
    active: true,
  });
  await t.mutation(api.doctors.setWeek, { id: doctorId, week: everyDay, force: true });
  await t.mutation(api.services.saveCategory, { name: "Приём" });
  const [category] = await t.query(api.services.categories);
  serviceId = await t.mutation(api.services.save, {
    name: "Консультация",
    categoryId: category._id,
    price: 20000,
    duration: 30,
    active: true,
    online: true,
    doctorIds: [doctorId],
  });
  patientId = (await t.mutation(api.patients.create, patient(1))).id!;
  staffId = (await t.query(api.staff.list))[0]._id;
});

describe("график", () => {
  test("перерыв и отпуск закрывают время, изменённые часы заменяют обычные", () => {
    const d = "2026-06-01";
    expect(workingIntervals(everyDay, [], d)).toEqual([
      { start: 540, end: 780 },
      { start: 840, end: 1080 },
    ]);
    const span = { dateFrom: d, dateTo: d };
    const custom = { ...span, kind: "custom" as const, start: 600, end: 720 };
    expect(workingIntervals(everyDay, [custom], d)).toEqual([{ start: 600, end: 720 }]);
    expect(workingIntervals(everyDay, [custom, { ...span, kind: "sick" }], d)).toEqual([]);
    expect(weekday(d)).toBe(1);
  });
  test("свободные окна короче 30 минут не считаются", () => {
    const work = [{ start: 540, end: 660 }];
    expect(freeWindows(work, [{ start: 560, end: 600 }])).toEqual([{ start: 600, end: 660 }]);
    expect(freeWindows(work, [], 640)).toEqual([]);
  });
});

describe("запись", () => {
  test("нельзя наложить записи, но вплотную можно", async () => {
    await t.mutation(api.appointments.create, booking());
    await expect(
      t.mutation(api.appointments.create, booking({ start: 615 })),
    ).rejects.toThrow("занято");
    await t.mutation(api.appointments.create, booking({ start: 630 }));
  });
  test("нельзя записать на перерыв и вне графика", async () => {
    await expect(
      t.mutation(api.appointments.create, booking({ start: 770 })),
    ).rejects.toThrow("вне рабочего графика");
    await expect(
      t.mutation(api.appointments.create, booking({ start: 1070 })),
    ).rejects.toThrow("вне рабочего графика");
  });
  test("отмена освобождает время и остаётся в истории", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.mutation(api.appointments.cancel, { id });
    await t.mutation(api.appointments.create, booking());
    const visits = await t.query(api.patients.visits, { id: patientId });
    expect(visits.filter((v) => v.cancelled)).toHaveLength(1);
    expect(visits).toHaveLength(2);
  });
  test("отменённую запись можно вернуть, пока время свободно", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.mutation(api.appointments.cancel, { id });
    await t.mutation(api.appointments.restore, { id });
    expect((await t.query(api.appointments.get, { id }))!.cancelledAt).toBeUndefined();
    await t.mutation(api.appointments.cancel, { id });
    await t.mutation(api.appointments.create, booking());
    await expect(t.mutation(api.appointments.restore, { id })).rejects.toThrow("уже занято");
  });
  test("услуга должна быть активной и назначенной врачу", async () => {
    await t.mutation(api.services.setLink, { doctorId, serviceId, on: false });
    await expect(t.mutation(api.appointments.create, booking())).rejects.toThrow("не оказывает");
  });
  test("неактивный врач недоступен", async () => {
    await t.mutation(api.doctors.save, {
      id: doctorId,
      lastName: "Врачов",
      firstName: "Врач",
      specialization: "Терапевт",
      active: false,
    });
    await expect(t.mutation(api.appointments.create, booking())).rejects.toThrow("неактивен");
  });
  test("перед выключением врача видны только его ожидаемые записи", async () => {
    const later = await t.mutation(api.appointments.create, booking({ date: addDays(today, 2) }));
    const soon = await t.mutation(api.appointments.create, booking({ date: addDays(today, 1) }));
    const cancelled = await t.mutation(api.appointments.create, booking({ start: 660 }));
    await t.mutation(api.appointments.cancel, { id: cancelled });
    await t.mutation(api.appointments.create, booking({ date: addDays(today, -1) }));
    const list = await t.query(api.doctors.upcoming, { id: doctorId });
    expect(list.map((a) => a._id)).toEqual([soon, later]);
  });
  test("врач с ожидаемыми записями выключается только с подтверждением", async () => {
    const free = await t.mutation(api.doctors.save, { lastName: "Второй", firstName: "Врач", specialization: "Хирург", active: true });
    await t.mutation(api.appointments.create, booking({ date: addDays(today, 1) }));
    const off = { ids: [doctorId, free, free], active: false };
    expect(await t.mutation(api.doctors.setActive, { ...off, force: false })).toEqual({ done: [free], waiting: [doctorId] });
    expect((await t.query(api.doctors.get, { id: doctorId }))!.active).toBe(true);
    expect(await t.mutation(api.doctors.setActive, { ...off, force: true })).toEqual({ done: [doctorId], waiting: [] });
    expect(await t.mutation(api.doctors.setActive, { ids: [doctorId], active: true, force: false })).toEqual({ done: [doctorId], waiting: [] });
  });
  test("у врача видны все записи, а в списке пациентов только побывавшие", async () => {
    const other = (await t.mutation(api.patients.create, patient(2))).id!;
    for (const [n, start] of [[-2, 600], [-1, 660]]) {
      const id = await t.mutation(api.appointments.create, booking({ date: addDays(today, n), start }));
      await t.run((ctx) => ctx.db.patch(id, visited));
    }
    const cancelled = await t.mutation(api.appointments.create, booking({ patientId: other }));
    await t.mutation(api.appointments.cancel, { id: cancelled });
    const r = await t.query(api.doctors.patients, { id: doctorId });
    expect(r.visits).toHaveLength(3);
    expect(r.visits.find((v) => v._id === cancelled)).toMatchObject({ cancelled: true, patient: "Тестов Пациент2" });
    expect(r.patients).toMatchObject([{ _id: patientId, visits: 2, last: addDays(today, -1) }]);
  });
  test("в оказанных услугах врача видны состоявшиеся визиты, последний первым", async () => {
    for (const [start, done] of [[600, true], [660, true], [720, false]] as const) {
      const id = await t.mutation(api.appointments.create, booking({ start }));
      if (done) await t.run((ctx) => ctx.db.patch(id, visited));
    }
    const { services } = await t.query(api.doctors.analytics, { id: doctorId, today });
    expect(services).toMatchObject([{ name: "Консультация", visits: 2, revenue: 0 }]);
    expect(services[0].times).toMatchObject([
      { start: 660, price: 20000, patient: "Тестов Пациент1" },
      { start: 600, price: 20000, patient: "Тестов Пациент1" },
    ]);
  });
  test("показатели врача за всю историю, графики за последние 6 месяцев", async () => {
    const old = addDays(today, -400);
    for (const date of [old, addDays(today, -1)]) {
      const id = await t.mutation(api.appointments.create, booking());
      await t.run((ctx) => ctx.db.patch(id, { ...visited, date }));
      await t.run((ctx) =>
        ctx.db.insert("payments", { appointmentId: id, patientId, doctorId, serviceId, amount: 20000, method: "card", staffId, paidAt: Date.parse(date + "T06:00:00Z") }),
      );
    }
    const a = await t.query(api.doctors.analytics, { id: doctorId, today });
    expect(a).toMatchObject({ visits: 2, patients: 1, revenue: 40000, averageCheck: 20000 });
    expect(a.services).toMatchObject([{ visits: 2, revenue: 40000 }]);
    expect(a.byMonth).toHaveLength(6);
    expect(a.byMonth.reduce((s, m) => s + m.visits, 0)).toBe(1);
    expect(a.byMonth.reduce((s, m) => s + m.revenue, 0)).toBe(20000);
  });
  test("врача добавляют без специальности и заполняют её позже", async () => {
    const who = { lastName: "Новый", firstName: "Врач", phone: "+7 700 000 00 09", active: true };
    const id = await t.mutation(api.doctors.save, { ...who, specialization: "" });
    const role = () => t.run(async (ctx) => (await ctx.db.query("staff").withIndex("by_doctor", (q) => q.eq("doctorId", id)).unique())!.role);
    expect(await role()).toBe("Врач");
    await t.mutation(api.doctors.save, { id, ...who, specialization: "Хирург" });
    expect(await role()).toBe("Хирург");
  });
  test("неактивного врача нет в расписании, даже если у него есть записи", async () => {
    await t.mutation(api.appointments.create, booking());
    expect(await t.query(api.appointments.day, { date: today })).toHaveLength(1);
    await t.run((ctx) => ctx.db.patch(doctorId, { active: false }));
    expect(await t.query(api.appointments.day, { date: today })).toHaveLength(0);
  });
  test("будущий визит нельзя отметить состоявшимся", async () => {
    const b = booking({ date: addDays(today, 1) });
    const id = await t.mutation(api.appointments.create, b);
    await expect(
      t.mutation(api.appointments.update, { id, ...b, ...visited }),
    ).rejects.toThrow("ещё не наступил");
  });
});

describe("деньги", () => {
  test("долг появляется только после оказания услуги; скидка его закрывает", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    expect((await stats()).debt).toBe(0);
    await t.mutation(api.appointments.update, { id, ...booking(), status: "visited", rendered: false });
    expect(await stats()).toMatchObject({ visits: 1, debt: 0 });
    await t.mutation(api.appointments.pay, { id, amount: 15000, method: "qr", staffId });
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    expect(await stats()).toMatchObject({ paid: 15000, debt: 5000 });
    await t.mutation(api.appointments.update, { id, ...booking({ price: 15000 }), ...visited });
    expect(await stats()).toMatchObject({ paid: 15000, debt: 0 });
  });
  test("оплата только после явки и не больше остатка", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    const pay = { id, method: "cash" as const, staffId };
    await expect(t.mutation(api.appointments.pay, { ...pay, amount: 1 })).rejects.toThrow("пришёл");
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    await expect(t.mutation(api.appointments.pay, { ...pay, amount: 20001 })).rejects.toThrow(
      "больше остатка",
    );
  });
  const gain = (extra: object = {}) => ({ date: today, title: "", amount: 12000, method: "transfer" as const, patientId, ...extra });
  test("доход на пациента без записи и без долга", async () => {
    await t.mutation(api.finance.saveIncome, gain({ serviceId }));
    expect(await stats()).toMatchObject({ paid: 12000, debt: 0, visits: 0 });
    const [row] = await t.query(api.finance.income, { from: today, to: today });
    expect(row).toMatchObject({ kind: "other", category: "Оплата услуг", serviceId, service: expect.any(String), amount: 12000, method: "transfer" });
    expect(await t.query(api.patients.incomes, { id: patientId })).toMatchObject([{ amount: 12000 }]);
    await t.mutation(api.finance.setArchived, { ids: [row._id], archived: true });
    expect((await stats()).paid).toBe(0);
    await t.mutation(api.finance.setArchived, { ids: [row._id], archived: false });
    const made = await t.mutation(api.finance.repeat, { ids: [row._id as Id<"incomes">] });
    expect((await stats()).paid).toBe(24000);
    expect(await t.run((ctx) => ctx.db.get(made[0]))).toMatchObject({ serviceId, patientId });
    await t.mutation(api.finance.undoRepeat, { ids: made });
    expect((await stats()).paid).toBe(12000);
    await expect(t.mutation(api.finance.saveIncome, gain({ patientId: undefined }))).rejects.toThrow("Выберите пациента");
  });
  test("аванс засчитывается за визит, лишнее остаётся на пациенте", async () => {
    await t.mutation(api.finance.saveIncome, gain({ amount: 25000 }));
    const [row] = await t.query(api.patients.incomes, { id: patientId });
    const id = await t.mutation(api.appointments.create, booking());
    const visit = { id, staffId };
    const link = gain({ amount: 25000, id: row._id as Id<"incomes">, visit });
    await expect(t.mutation(api.finance.saveIncome, link)).rejects.toThrow("пришёл");
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    expect(await stats()).toMatchObject({ paid: 25000, debt: 20000 });
    await t.mutation(api.finance.saveIncome, link);
    expect(await stats()).toMatchObject({ paid: 25000, debt: 0 });
    expect(await t.query(api.patients.incomes, { id: patientId })).toMatchObject([{ _id: row._id, amount: 5000 }]);
    await expect(t.mutation(api.finance.saveIncome, gain({ visit }))).rejects.toThrow("уже оплачен");
  });
  test("оплату визита можно внести прошлым числом, будущим нельзя", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    const visit = { id, staffId };
    await expect(t.mutation(api.finance.saveIncome, gain({ visit, date: addDays(today, 1) }))).rejects.toThrow("не наступила");
    const day = addDays(today, -1);
    await t.mutation(api.finance.saveIncome, gain({ visit, date: day }));
    expect(await t.query(api.finance.income, { from: today, to: today })).toHaveLength(0);
    expect(await t.query(api.finance.income, { from: day, to: day })).toMatchObject([{ kind: "payment", amount: 12000 }]);
  });
  const day1 = { from: addDays(today, -5), to: today };
  const list = () => t.query(api.finance.income, day1);
  const came = async (extra: object = {}) => {
    const id = await t.mutation(api.appointments.create, booking(extra));
    await t.mutation(api.appointments.update, { id, ...booking(extra), ...visited });
    return id;
  };
  test("оплату визита правят: сумма, дата, способ; долг пересчитывается", async () => {
    const id = await came();
    const visit = { id, staffId };
    const made = await t.mutation(api.finance.saveIncome, gain({ visit, method: "cash" }));
    expect(made.amount).toBe(12000);
    const before = (await list())[0].at;
    expect(await t.mutation(api.finance.saveIncome, gain({ id: made.id, visit, amount: 20000, method: "qr" }))).toEqual({ id: made.id, amount: 20000 });
    // День тот же — время оплаты не сбилось.
    expect(await list()).toMatchObject([{ amount: 20000, method: "qr", at: before }]);
    expect(await stats()).toMatchObject({ paid: 20000, debt: 0 });
    await expect(t.mutation(api.finance.saveIncome, gain({ id: made.id, visit, amount: 20001 }))).rejects.toThrow("больше остатка");
    await expect(t.mutation(api.finance.saveIncome, gain({ id: made.id, visit, date: addDays(today, 1) }))).rejects.toThrow("не наступила");
    await t.mutation(api.finance.saveIncome, gain({ id: made.id, visit, amount: 5000, date: addDays(today, -2) }));
    expect(await list()).toMatchObject([{ amount: 5000, date: addDays(today, -2) }]);
    expect(await stats()).toMatchObject({ paid: 5000, debt: 15000 });
  });
  test("оплату отвязывают от визита и возвращают обратно, деньги не теряются", async () => {
    const visit = { id: await came(), staffId };
    const pay = await t.mutation(api.finance.saveIncome, gain({ visit }));
    const free = await t.mutation(api.finance.saveIncome, gain({ id: pay.id, serviceId }));
    expect(free.id).not.toBe(pay.id);
    expect(await list()).toMatchObject([{ kind: "other", amount: 12000, serviceId }]);
    expect(await stats()).toMatchObject({ paid: 12000, debt: 20000 });
    await t.mutation(api.finance.saveIncome, gain({ id: free.id, visit }));
    expect(await list()).toMatchObject([{ kind: "payment", amount: 12000 }]);
    expect(await stats()).toMatchObject({ paid: 12000, debt: 8000 });
  });
  test("оплату визита переносят на другого пациента", async () => {
    const visit = { id: await came(), staffId };
    const pay = await t.mutation(api.finance.saveIncome, gain({ visit }));
    const other = await t.run(async (ctx) => {
      const { _id, _creationTime, ...p } = (await ctx.db.get(patientId))!;
      return ctx.db.insert("patients", { ...p, stats: { visits: 0, rendered: 0, paid: 0, debt: 0, doctorIds: [] } });
    });
    await expect(t.mutation(api.finance.saveIncome, gain({ id: pay.id, patientId: other, visit }))).rejects.toThrow("другого пациента");
    await t.mutation(api.finance.saveIncome, gain({ id: pay.id, patientId: other, serviceId }));
    expect(await stats()).toMatchObject({ paid: 0, debt: 20000 });
    expect((await t.run((ctx) => ctx.db.get(other)))!.stats).toMatchObject({ paid: 12000, debt: 0 });
  });
  test("свой визит виден при правке оплаты, даже когда оплачен полностью", async () => {
    const visit = { id: await came(), staffId };
    const pay = await t.mutation(api.finance.saveIncome, gain({ visit, amount: 20000 }));
    expect(await t.query(api.finance.unpaidVisits, { patientId })).toEqual([]);
    expect(await t.query(api.finance.unpaidVisits, { patientId, paymentId: pay.id as Id<"payments"> })).toMatchObject([{ own: true, left: 20000 }]);
  });
  test("возврат аванса: частями, правка, отмена, вместе с доходом в архив", async () => {
    const made = await t.mutation(api.finance.saveIncome, gain({ serviceId }));
    const back = { sourceId: made.id, staffId, reason: "Передумал" };
    await expect(t.mutation(api.finance.refund, { ...back, amount: 12001 })).rejects.toThrow("больше остатка");
    await expect(t.mutation(api.finance.refund, { ...back, amount: 1, date: addDays(today, -1) })).rejects.toThrow("раньше оплаты");
    await t.mutation(api.finance.refund, { ...back, amount: 4000, method: "cash" });
    expect((await stats()).paid).toBe(8000);
    const row = (await list()).find((r) => r.kind === "refund")!;
    expect(row).toMatchObject({ amount: -4000, method: "cash", refunded: 4000, paymentAmount: 12000 });
    expect((await t.query(api.patients.incomes, { id: patientId })).map((r) => r.kind).sort()).toEqual(["income", "refund"]);
    const id = row._id as Id<"refunds">;
    await t.mutation(api.finance.refund, { ...back, id, amount: 12000 });
    expect((await stats()).paid).toBe(0);
    await t.mutation(api.finance.refund, { ...back, id, amount: 5000 });
    await expect(t.mutation(api.finance.saveIncome, gain({ id: made.id, amount: 4999 }))).rejects.toThrow("меньше уже возвращённой");
    await t.mutation(api.finance.setArchived, { ids: [made.id], archived: true });
    expect((await stats()).paid).toBe(0);
    expect((await list()).every((r) => r.archived)).toBe(true);
    await t.mutation(api.finance.setArchived, { ids: [made.id], archived: false });
    // За визит идёт только то, что не вернули.
    const visit = { id: await came(), staffId };
    expect(await t.mutation(api.finance.saveIncome, gain({ id: made.id, serviceId, visit }))).toMatchObject({ amount: 7000 });
    expect(await stats()).toMatchObject({ paid: 7000, debt: 13000 });
    const old = await t.mutation(api.finance.cancelRefund, { id });
    expect((await stats()).paid).toBe(12000);
    await t.mutation(api.finance.refund, old);
    expect((await stats()).paid).toBe(7000);
  });
  test("оплату с возвратом от визита не отвязать", async () => {
    const visit = { id: await came(), staffId };
    const pay = await t.mutation(api.finance.saveIncome, gain({ visit }));
    await t.mutation(api.finance.refund, { sourceId: pay.id, staffId, reason: "Ошибка", amount: 2000 });
    await expect(t.mutation(api.finance.saveIncome, gain({ id: pay.id }))).rejects.toThrow("есть возврат");
    await expect(t.mutation(api.finance.saveIncome, gain({ id: pay.id, visit, amount: 1000 }))).rejects.toThrow("меньше уже возвращённой");
    expect(await stats()).toMatchObject({ paid: 10000, debt: 10000 });
  });
  test("возврат ограничен платежом, платёж сохраняется", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    await t.mutation(api.appointments.pay, { id, amount: 20000, method: "card", staffId });
    const range = { from: today, to: today };
    const [p] = await t.query(api.finance.income, range);
    if (p.kind === "other") throw new Error("ожидали оплату визита");
    const back = { sourceId: p.sourceId, reason: "Ошибка", staffId };
    await t.mutation(api.finance.refund, { ...back, amount: 5000 });
    await expect(t.mutation(api.finance.refund, { ...back, amount: 15001 })).rejects.toThrow(
      "больше остатка",
    );
    const rows = await t.query(api.finance.income, range);
    expect(rows.map((r) => r.amount).sort((a, b) => a - b)).toEqual([-5000, 20000]);
    expect((await stats()).paid).toBe(15000);
    await expect(
      t.mutation(api.appointments.update, { id, ...booking(), status: "noshow", rendered: false }),
    ).rejects.toThrow("есть оплата");
  });
});

describe("экономия лимитов", () => {
  const since = (after: bigint) => t.query(api.patients.changed, { after });
  test("после первой загрузки приходят только изменённые пациенты", async () => {
    const { cursor } = await t.query(api.patients.list, {});
    expect((await since(cursor)).rows).toEqual([]);
    const { id } = await t.mutation(api.patients.create, patient(7));
    expect((await since(cursor)).rows.map((p) => p._id)).toEqual([id]);
    const next = (await since(cursor)).cursor;
    await t.mutation(api.patients.setArchived, { ids: [patientId], archived: true });
    expect((await since(next)).rows).toMatchObject([{ _id: patientId, archived: true }]);
  });
  test("любая правка строки реестра доходит до открытых списков", async () => {
    let { cursor } = await t.query(api.patients.list, {});
    const moved = async () => {
      const page = await since(cursor);
      cursor = page.cursor;
      return page.rows.map((p) => p._id);
    };
    const { force: _, ...person } = patient(1, { firstName: "Новое имя" });
    await t.mutation(api.patients.update, { id: patientId, ...person });
    expect(await moved()).toEqual([patientId]);
    const id = await t.mutation(api.appointments.create, booking());
    expect(await moved()).toEqual([patientId]);
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    expect(await moved()).toEqual([patientId]);
    await t.mutation(api.appointments.pay, { id, amount: 5000, method: "cash", staffId });
    expect(await moved()).toEqual([patientId]);
    // Комментарий показателей не меняет: карточку никому не рассылаем.
    await t.mutation(api.appointments.update, { id, ...booking({ comment: "Позвонить" }), ...visited });
    expect(await moved()).toEqual([]);
    expect((await t.query(api.appointments.get, { id }))!.comment).toBe("Позвонить");
  });
  test("карточка без отметки об изменении есть в полной загрузке", async () => {
    await t.run((ctx) => ctx.db.patch(patientId, { changedAt: undefined }));
    expect((await t.query(api.patients.list, {})).rows.map((p) => p._id)).toContain(patientId);
  });
  test("ближайшая запись пациента: отменённые и состоявшиеся не считаются", async () => {
    const tomorrow = addDays(today, 1);
    await t.mutation(api.appointments.create, booking({ date: addDays(today, 3) }));
    const near = await t.mutation(api.appointments.create, booking({ date: tomorrow }));
    const next = () => t.query(api.patients.upcoming, { today });
    expect(await next()).toEqual([{ patientId, date: tomorrow }]);
    await t.mutation(api.appointments.cancel, { id: near });
    expect(await next()).toEqual([{ patientId, date: addDays(today, 3) }]);
  });
  test("окна врача: сегодня, завтра, на дату и ближайшее", async () => {
    const tomorrow = addDays(today, 1);
    const free = async () => (await t.query(api.doctors.list, { today }))[0];
    expect(await free()).toMatchObject({ windowsToday: [{ start: 540, end: 780 }, { start: 840, end: 1080 }], freeTomorrow: true, worksToday: true });
    await t.mutation(api.appointments.create, booking({ date: tomorrow, start: 540, duration: 240 }));
    await t.mutation(api.appointments.create, booking({ date: tomorrow, start: 840, duration: 240 }));
    expect((await free()).freeTomorrow).toBe(false);
    expect(await t.query(api.doctors.freeOn, { date: tomorrow })).toEqual([{ _id: doctorId, windows: [] }]);
    expect(await t.query(api.doctors.nextFree, { today })).toEqual([{ _id: doctorId, next: { date: addDays(today, 2), start: 540 } }]);
  });
  test("загруженность и выручка за 30 дней", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    await t.mutation(api.appointments.pay, { id, amount: 5000, method: "cash", staffId });
    expect(await t.query(api.doctors.month, { today })).toMatchObject([{ _id: doctorId, revenue: 5000 }]);
  });
});

describe("справочники", () => {
  test("ИИН — всегда дубликат, телефон можно подтвердить", async () => {
    const iin = "000000000099";
    await t.mutation(api.patients.create, patient(2, { iin }));
    const byIin = await t.mutation(api.patients.create, patient(3, { iin, force: true }));
    expect(byIin).toMatchObject({ id: null, reason: "iin" });
    const phone = "8 (700) 111-22-02";
    const byPhone = await t.mutation(api.patients.create, patient(4, { phone }));
    expect(byPhone).toMatchObject({ id: null, reason: "phone" });
    const forced = await t.mutation(api.patients.create, patient(4, { phone, force: true }));
    expect(forced.id).not.toBeNull();
  });
  test("недописанный телефон не принимается", async () => {
    const p = patient(6);
    for (const phone of ["+7 700 000 00 0", "8 700 000 00 0"])
      await expect(t.mutation(api.patients.create, { ...p, phone })).rejects.toThrow("Проверьте номер телефона");
    for (const phone of ["+7 700 000 00 66", "8 700 000 00 67", "700 000 00 68"])
      expect((await t.mutation(api.patients.create, { ...p, iin: undefined, phone })).id).not.toBeNull();
  });
  test("поиск пациента не различает «ё» и «е»", async () => {
    await t.mutation(api.patients.create, patient(5, { lastName: "Семёнов" }));
    for (const text of ["семенов", "Семёнов"]) expect((await registry()).filter(matches(text))).toHaveLength(1);
  });
  test("архив: ожидаемых пациентов не убирает, новая запись возвращает", async () => {
    const { id: free } = await t.mutation(api.patients.create, patient(5, { lastName: "Свободный" }));
    const appointment = await t.mutation(api.appointments.create, booking());
    const ids = [patientId, free!];
    const r = await t.mutation(api.patients.setArchived, { ids, archived: true });
    expect(r.done).toEqual([free]);
    expect(r.waiting).toHaveLength(1);
    const archived = async () => (await registry()).filter((p) => p.archived).map((p) => p._id);
    expect(await archived()).toEqual([free]);
    // Повторная регистрация находит карточку и в архиве.
    expect((await t.mutation(api.patients.create, patient(5))).matches.map((m) => m._id)).toEqual([free]);

    await t.mutation(api.appointments.create, booking({ patientId: free!, start: 660 }));
    expect(await archived()).toEqual([]);

    await t.mutation(api.appointments.cancel, { id: appointment });
    expect((await t.mutation(api.patients.setArchived, { ids: [patientId], archived: true })).done).toEqual([patientId]);
    await t.mutation(api.appointments.restore, { id: appointment });
    expect(await archived()).toEqual([]);
    expect((await t.mutation(api.patients.setArchived, { ids: [patientId], archived: false })).done).toEqual([]);
  });

  test("записи медкарты правятся: очищенное поле убирается, пустую запись не сохранить", async () => {
    const note = { date: today, complaints: "Кашель", diagnosis: "ОРВИ", conclusion: "" };
    await t.mutation(api.patients.addNote, { patientId, doctorId, ...note });
    const med = () => t.query(api.patients.medcard, { id: patientId });
    const [n] = (await med()).notes;
    await t.mutation(api.patients.updateNote, { id: n._id, ...note, complaints: " ", conclusion: "Здоров" });
    const [after] = (await med()).notes;
    expect(after).toMatchObject({ diagnosis: "ОРВИ", conclusion: "Здоров", doctor: null });
    expect(after.complaints).toBeUndefined();
    await expect(
      t.mutation(api.patients.updateNote, { id: n._id, date: today, complaints: "", diagnosis: "", conclusion: "" }),
    ).rejects.toThrow("хотя бы одно поле");

    const item = { date: today, kind: "drug" as const, title: "Амоксициллин", details: "7 дней" };
    await t.mutation(api.patients.addPrescription, { patientId, ...item });
    const [p] = (await med()).prescriptions;
    await t.mutation(api.patients.updatePrescription, { id: p._id, ...item, kind: "advice", title: "Больше пить", details: "" });
    const [changed] = (await med()).prescriptions;
    expect(changed).toMatchObject({ kind: "advice", title: "Больше пить" });
    expect(changed.details).toBeUndefined();
    await expect(t.mutation(api.patients.updatePrescription, { id: p._id, ...item, title: " " })).rejects.toThrow("Укажите назначение");
  });

  test("изменение графика предупреждает о будущих записях", async () => {
    const date = addDays(today, 1);
    await t.mutation(api.appointments.create, booking({ date }));
    const args = { doctorId, dateFrom: date, dateTo: date, kind: "vacation" as const };
    const list = await t.mutation(api.doctors.addException, { ...args, force: false });
    expect(list).toHaveLength(1);
    expect((await t.query(api.doctors.get, { id: doctorId }))!.exceptions).toHaveLength(0);
    await t.mutation(api.doctors.addException, { ...args, force: true });
    const day = await t.query(api.appointments.day, { date });
    expect(day[0].work).toEqual([]);
    expect(day[0].appointments).toHaveLength(1);
  });
  test("услуги включаются и выключаются пачкой, в ответе только изменённые", async () => {
    const [{ _id, categoryId }] = await t.query(api.services.list);
    const second = await t.mutation(api.services.save, { name: "УЗИ", categoryId, price: 9000, duration: 15, active: false, online: false, doctorIds: [] });
    expect(await t.mutation(api.services.setActive, { ids: [_id, second, _id], active: false })).toEqual([_id]);
    expect((await t.query(api.services.list)).every((s) => !s.active)).toBe(true);
    // Связь с врачом остаётся: включили обратно — услуга сразу доступна.
    expect(await t.mutation(api.services.setActive, { ids: [_id], active: true })).toEqual([_id]);
    expect((await t.query(api.services.list)).find((s) => s._id === _id)).toMatchObject({ active: true, doctorIds: [doctorId] });
  });
  test("услуга в архиве недоступна для записи, но сделанные записи и связь с врачом остаются", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    expect(await t.mutation(api.services.setArchived, { ids: [serviceId, serviceId], archived: true })).toEqual([serviceId]);
    expect((await t.query(api.services.list))[0]).toMatchObject({ archived: true, active: true, doctorIds: [doctorId] });
    expect((await t.query(api.appointments.options))[0].services).toEqual([]);
    expect((await t.query(api.doctors.list, { today }))[0].serviceIds).toEqual([]);
    expect((await t.query(api.appointments.get, { id }))!.serviceName).toBe("Консультация");
    await expect(t.mutation(api.appointments.create, booking({ start: 660 }))).rejects.toThrow("в архиве");
    expect(await t.mutation(api.services.setArchived, { ids: [serviceId], archived: false })).toEqual([serviceId]);
    await t.mutation(api.appointments.create, booking({ start: 660 }));
  });
  test("расходы и зарплаты повторяются сегодняшним числом, архив обратим", async () => {
    await t.mutation(api.finance.saveCategory, { name: "Аренда" });
    const [{ _id: categoryId }] = await t.query(api.finance.categories);
    const period = { from: "2020-01-01", to: today };
    await t.mutation(api.finance.saveExpense, { date: "2026-01-31", categoryId, title: "Кабинет", amount: 50000, method: "card", comment: "счёт 1" });
    await t.mutation(api.finance.saveSalary, { date: "2026-02-01", staffId, type: "bonus", periodFrom: "2026-01-01", periodTo: "2026-01-31", amount: 300000, method: "transfer" });
    const [e] = await t.query(api.finance.expenses, period);
    const [p] = await t.query(api.finance.salaries, period);
    await t.mutation(api.finance.setArchived, { ids: [e._id], archived: true });
    const made = await t.mutation(api.finance.repeat, { ids: [e._id, p._id, e._id] });
    expect(made).toHaveLength(2);
    expect(await t.query(api.finance.expenses, period)).toMatchObject([
      { date: today, title: "Кабинет", amount: 50000, comment: "счёт 1", archived: false },
      { _id: e._id, date: "2026-01-31", archived: true },
    ]);
    expect((await t.query(api.finance.salaries, period))[0]).toMatchObject({ date: today, periodFrom: "2026-02-01", periodTo: "2026-02-28", amount: 300000 });
    await t.mutation(api.finance.undoRepeat, { ids: made });
    expect(await t.query(api.finance.expenses, period)).toHaveLength(1);
    expect(await t.mutation(api.finance.setArchived, { ids: [e._id, p._id], archived: false })).toEqual([e._id]);
  });
  test("прочий доход вносится, правится и повторяется, категория переносится", async () => {
    for (const name of ["Продажа товаров", "Страховые и госпрограммы"]) await t.mutation(api.finance.saveIncomeCategory, { name });
    const [goods, insurance] = await t.query(api.finance.incomeCategories);
    const range = { from: "2026-01-01", to: today };
    const sale = { date: "2026-02-03", categoryId: goods._id, title: " Корсет ", amount: 15000, method: "transfer" as const };
    await t.mutation(api.finance.saveIncome, sale);
    await expect(t.mutation(api.finance.saveIncome, { ...sale, title: " " })).rejects.toThrow("наименование дохода");
    const [row] = await t.query(api.finance.income, range);
    if (row.kind !== "other") throw new Error("ожидали прочий доход");
    expect(row).toMatchObject({ title: "Корсет", category: "Продажа товаров", date: "2026-02-03", amount: 15000, archived: false });
    await t.mutation(api.finance.saveIncome, { ...sale, id: row._id, amount: 16000 });
    const made = await t.mutation(api.finance.repeat, { ids: [row._id] });
    expect(await t.query(api.finance.income, range)).toMatchObject([
      { date: today, title: "Корсет", amount: 16000, category: "Продажа товаров" },
      { _id: row._id, amount: 16000 },
    ]);
    await t.mutation(api.finance.undoRepeat, { ids: made });
    expect(await t.mutation(api.finance.removeIncomeCategory, { id: goods._id })).toEqual({ used: 1 });
    await t.mutation(api.finance.removeIncomeCategory, { id: goods._id, moveTo: insurance._id });
    expect(await t.query(api.finance.income, range)).toMatchObject([{ category: "Страховые и госпрограммы" }]);
    expect(await t.mutation(api.finance.setArchived, { ids: [row._id], archived: true })).toEqual([row._id]);
  });
  test("неоплаченные визиты: только где пациент пришёл и остался остаток", async () => {
    const unpaid = () => t.query(api.finance.unpaidVisits, { patientId });
    const id = await t.mutation(api.appointments.create, booking());
    expect(await unpaid()).toEqual([]);
    await t.run((ctx) => ctx.db.patch(id, { date: addDays(today, -200), status: "visited" }));
    expect(await unpaid()).toMatchObject([{ _id: id, left: 20000 }]);
    await t.mutation(api.appointments.pay, { id, amount: 5000, method: "cash", staffId });
    expect((await unpaid())[0].left).toBe(15000);
    await t.mutation(api.appointments.pay, { id, amount: 15000, method: "cash", staffId });
    expect(await unpaid()).toEqual([]);
  });
  test("поиск для оплаты смотрит всю базу вместе с архивом", async () => {
    const all = (await registry()).filter(matches(""));
    expect(all).toHaveLength(await t.run(async (ctx) => (await ctx.db.query("patients").collect()).length));
    await t.mutation(api.patients.setArchived, { ids: [patientId], archived: true });
    const { name, phone } = all.find((p) => p._id === patientId)!;
    for (const text of [name.split(" ").reverse().join(" ").toUpperCase(), phone!])
      expect((await registry()).filter(matches(text)).map((p) => p._id)).toContain(patientId);
    expect((await registry()).filter(matches("нет такого"))).toEqual([]);
  });
  test("оплата в архиве не меняет деньги пациента", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.run((ctx) => ctx.db.insert("payments", { appointmentId: id, patientId, doctorId, serviceId, amount: 20000, method: "card", staffId, paidAt: Date.now() }));
    const range = { from: today, to: today };
    const [pay] = await t.query(api.finance.income, range);
    const before = await t.query(api.appointments.get, { id });
    expect(await t.mutation(api.finance.setArchived, { ids: [pay._id], archived: true })).toEqual([pay._id]);
    expect((await t.query(api.finance.income, range))[0]).toMatchObject({ archived: true, amount: 20000 });
    expect(await t.query(api.appointments.get, { id })).toEqual(before);
    expect((await t.query(api.doctors.analytics, { id: doctorId, today })).revenue).toBe(20000);
  });
  test("категория с услугами удаляется только с переназначением", async () => {
    await t.mutation(api.services.saveCategory, { name: "Диагностика" });
    const cats = await t.query(api.services.categories);
    const id = cats.find((c) => c.name === "Приём")!._id;
    const moveTo = cats.find((c) => c.name === "Диагностика")!._id;
    expect(await t.mutation(api.services.removeCategory, { id })).toEqual({ used: 1 });
    await t.mutation(api.services.removeCategory, { id, moveTo });
    expect((await t.query(api.services.list))[0].category).toBe("Диагностика");
  });
});

test("демо-данные согласованы: записи не пересекаются, возврат не больше платежа", async () => {
  const s = setup();
  await s.mutation(internal.seed.run, {});
  await s.run(async (ctx) => {
    const appts = (await ctx.db.query("appointments").collect()).filter((a) => !a.cancelledAt);
    expect(appts.length).toBeGreaterThan(100);
    for (const a of appts)
      for (const b of appts)
        if (a._id < b._id && a.doctorId === b.doctorId && a.date === b.date)
          expect(a.start + a.duration <= b.start || b.start + b.duration <= a.start).toBe(true);
    const patients = await ctx.db.query("patients").collect();
    expect(patients.every((p) => p.stats.debt >= 0 && p.stats.paid >= 0)).toBe(true);
  });
});

test("номера страниц: края, соседи и пропуски", () => {
  expect(pageNumbers(1, 1)).toEqual([1]);
  expect(pageNumbers(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(pageNumbers(1, 10)).toEqual([1, 2, 3, 4, 5, 0, 10]);
  expect(pageNumbers(4, 10)).toEqual([1, 2, 3, 4, 5, 0, 10]);
  expect(pageNumbers(5, 10)).toEqual([1, 0, 4, 5, 6, 0, 10]);
  expect(pageNumbers(7, 10)).toEqual([1, 0, 6, 7, 8, 9, 10]);
  expect(pageNumbers(10, 10)).toEqual([1, 0, 6, 7, 8, 9, 10]);
});

describe("Сотрудники", () => {
  test("приглашение сотрудника и врача", async () => {
    const id = await t.mutation(api.staff.save, { name: " Админова Анна ", role: "Администратор", email: "" });
    expect(await t.query(api.staff.invite, { id })).toMatchObject({ name: "Админова Анна", role: "Администратор" });
    await t.mutation(api.staff.join, { id });
    const list = await t.query(api.staff.list);
    expect(list.find((s) => s._id === id)!.joinedAt).toBeTypeOf("number");
    expect(list.find((s) => s.doctorId === doctorId)!.joinedAt).toBeUndefined();
    expect(await t.query(api.staff.invite, { id: "нет-такого" })).toBeNull();
    await expect(t.mutation(api.staff.save, { id: staffId, name: "Другой", role: "Врач" })).rejects.toThrow("в его карточке");
    await expect(t.mutation(api.staff.save, { name: "Имя", role: " " })).rejects.toThrow("должность");
  });
});

describe("Документы", () => {
  const file = () => t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "application/pdf" })));
  const alive = (id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);
  const names = async () => (await t.query(api.documents.ofDoctor, { doctorId })).map((d) => d.name);

  test("удаление можно отменить, а потом файл стирается вместе с документом", async () => {
    vi.useFakeTimers();
    try {
      const storageId = await file();
      await t.mutation(api.documents.addToDoctor, { doctorId, storageId, name: " Диплом ", kind: "diploma" });
      await expect(t.mutation(api.documents.addToDoctor, { doctorId, storageId, name: " ", kind: "other" })).rejects.toThrow("название");
      const [{ _id: id, url }] = await t.query(api.documents.ofDoctor, { doctorId });
      expect(url).toBeTruthy();
      expect(await names()).toEqual(["Диплом"]);

      await t.mutation(api.documents.remove, { id });
      expect(await names()).toEqual([]);
      await t.mutation(api.documents.restore, { id });
      vi.advanceTimersByTime(61_000);
      await t.finishInProgressScheduledFunctions();
      expect(await names()).toEqual(["Диплом"]);
      expect(await alive(storageId)).toBe(true);

      await t.mutation(api.documents.remove, { id });
      vi.advanceTimersByTime(61_000);
      await t.finishInProgressScheduledFunctions();
      expect(await alive(storageId)).toBe(false);
      await expect(t.mutation(api.documents.restore, { id })).rejects.toThrow("уже удалён");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Документы пациента", () => {
  test("удалённый документ пропадает из списка, его можно вернуть", async () => {
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    vi.useFakeTimers();
    try {
      await t.mutation(api.documents.addToPatient, { patientId, storageId, name: "Анализ крови", kind: "analysis" });
      const list = () => t.query(api.documents.ofPatient, { patientId });
      const [{ _id: id }] = await list();
      await t.mutation(api.documents.remove, { id });
      expect(await list()).toEqual([]);
      await t.mutation(api.documents.restore, { id });
      expect(await list()).toMatchObject([{ name: "Анализ крови", kind: "analysis" }]);
      vi.advanceTimersByTime(61_000);
      await t.finishInProgressScheduledFunctions();
      expect(await list()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Фото в карточке", () => {
  const file = (type = "image/webp") => t.run((ctx) => ctx.storage.store(new Blob(["x"], { type })));
  const alive = (id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);
  const crop = { x: 0.5, y: 0.4, zoom: 1.5 };

  test("рамку можно подвинуть на том же снимке, ненужные файлы удаляются", async () => {
    const [photoId, sourceId, moved] = [await file(), await file(), await file()];
    await t.mutation(api.patients.setPhoto, { id: patientId, photoId, sourceId, crop });
    await t.mutation(api.patients.setPhoto, { id: patientId, photoId: moved, crop: { ...crop, zoom: 2 } });
    expect(await t.query(api.patients.get, { id: patientId })).toMatchObject({ photoId: moved, photoSourceId: sourceId, photoCrop: { zoom: 2 } });
    expect([await alive(photoId), await alive(sourceId)]).toEqual([false, true]);
    expect((await registry()).find((p) => p._id === patientId)!.photo).toBeTruthy();

    await t.mutation(api.patients.removePhoto, { id: patientId });
    expect(await t.query(api.patients.get, { id: patientId })).toMatchObject({ photo: null, photoSource: null });
    expect([await alive(moved), await alive(sourceId)]).toEqual([false, false]);
  });

  test("новое фото заменяет оба прежних файла", async () => {
    const [a, b, c, d] = [await file(), await file(), await file(), await file()];
    await t.mutation(api.doctors.setPhoto, { id: doctorId, photoId: a, sourceId: b, crop });
    await t.mutation(api.doctors.setPhoto, { id: doctorId, photoId: c, sourceId: d, crop });
    expect([await alive(a), await alive(b), await alive(c), await alive(d)]).toEqual([false, false, true, true]);
  });

  test("у прежнего фото без снимка целиком снимком становится оно само", async () => {
    const [old, next] = [await file(), await file()];
    await t.run((ctx) => ctx.db.patch(patientId, { photoId: old }));
    await t.mutation(api.patients.setPhoto, { id: patientId, photoId: next, crop });
    expect(await t.query(api.patients.get, { id: patientId })).toMatchObject({ photoId: next, photoSourceId: old });
    expect(await alive(old)).toBe(true);
  });

  test("неверное место рамки и рамка без фото не принимаются", async () => {
    const photoId = await file();
    await expect(t.mutation(api.patients.setPhoto, { id: patientId, photoId, sourceId: photoId, crop: { ...crop, x: 2 } })).rejects.toThrow("положение");
    await expect(t.mutation(api.patients.setPhoto, { id: patientId, photoId, crop })).rejects.toThrow("уже удалено");
  });
});
