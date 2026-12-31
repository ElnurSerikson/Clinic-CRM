import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test } from "vitest";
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
  test("возврат ограничен платежом, платёж сохраняется", async () => {
    const id = await t.mutation(api.appointments.create, booking());
    await t.mutation(api.appointments.update, { id, ...booking(), ...visited });
    await t.mutation(api.appointments.pay, { id, amount: 20000, method: "card", staffId });
    const range = { from: today, to: today };
    const [p] = await t.query(api.finance.income, range);
    const back = { paymentId: p.paymentId, reason: "Ошибка", staffId };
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
  test("поиск пациента не различает «ё» и «е»", async () => {
    await t.mutation(api.patients.create, patient(5, { lastName: "Семёнов" }));
    for (const text of ["семенов", "Семёнов"])
      expect(await t.query(api.patients.search, { text })).toHaveLength(1);
  });
  test("архив: ожидаемых пациентов не убирает, из поиска скрывает, новая запись возвращает", async () => {
    const { id: free } = await t.mutation(api.patients.create, patient(5, { lastName: "Свободный" }));
    const appointment = await t.mutation(api.appointments.create, booking());
    const ids = [patientId, free!];
    const r = await t.mutation(api.patients.setArchived, { ids, archived: true });
    expect(r.done).toEqual([free]);
    expect(r.waiting).toHaveLength(1);
    const archived = async () => (await t.query(api.patients.list, { today })).filter((p) => p.archived).map((p) => p._id);
    expect(await archived()).toEqual([free]);
    expect(await t.query(api.patients.search, { text: "Свободный" })).toHaveLength(0);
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
