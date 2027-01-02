import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import { emptyStats, fail, fullName, phoneDigits, recomputePatient } from "./lib/model";
import {
  addDays,
  clinicNow,
  dayStartTs,
  freeWindows,
  workingIntervals,
  type WorkDay,
} from "./lib/schedule";

/** Вымышленные данные для демонстрации. Запуск: npm run seed. На непустой базе не сработает. */
export const run = internalMutation({
  args: {},
  handler: async (ctx) => {
    if ((await ctx.db.query("staff").first()) || (await ctx.db.query("patients").first()))
      fail("В базе уже есть данные — демо-набор не загружен");

    let state = 20260921;
    const rnd = () => (state = (state * 48271) % 2147483647) / 2147483647;
    const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
    const now = clinicNow(Date.now());
    const today = now.date;

    const admins: Id<"staff">[] = [];
    for (const [name, role, email] of [
      ["Оспанова Мадина", "Администратор", "ospanova@example.com"],
      ["Калиева Айдана", "Администратор", "kalieva@example.com"],
      ["Жумабаев Ерлан", "Руководитель", "zhumabaev@example.com"],
      ["Садыкова Гульнара", "Медсестра", "sadykova@example.com"],
    ])
      admins.push(await ctx.db.insert("staff", { name, role, email }));

    const cat: Record<string, Id<"serviceCategories">> = {};
    for (const name of ["Приём", "Диагностика", "Процедуры", "Операции"])
      cat[name] = await ctx.db.insert("serviceCategories", { name });

    const svc: Record<string, { id: Id<"services">; price: number; duration: number }> = {};
    for (const [name, c, price, duration, active, online] of [
      ["Консультация терапевта", "Приём", 10000, 30, true, true],
      ["Консультация кардиолога", "Приём", 15000, 40, true, true],
      ["Консультация невролога", "Приём", 14000, 40, true, true],
      ["Консультация эндокринолога", "Приём", 14000, 40, true, true],
      ["Консультация хирурга", "Приём", 15000, 30, true, true],
      ["ЭКГ с расшифровкой", "Диагностика", 6000, 20, true, true],
      ["УЗИ сердца", "Диагностика", 18000, 40, true, true],
      ["УЗИ щитовидной железы", "Диагностика", 12000, 30, true, true],
      ["Суточное мониторирование давления", "Диагностика", 16000, 30, true, false],
      ["Внутривенная капельница", "Процедуры", 8000, 60, true, false],
      ["Блокада при болях в спине", "Процедуры", 20000, 30, true, false],
      ["Удаление новообразования кожи", "Операции", 45000, 60, true, false],
      ["Массаж спины", "Процедуры", 9000, 45, true, false],
      ["Реоэнцефалография", "Диагностика", 7000, 30, false, false],
    ] as [string, string, number, number, boolean, boolean][]) {
      const id = await ctx.db.insert("services", {
        name,
        categoryId: cat[c],
        price,
        duration,
        active,
        online,
      });
      svc[name] = { id, price, duration };
    }

    const week = (days: number[], start: number, end: number): WorkDay[] =>
      days.map((day) => ({ day, start, end, breaks: [{ start: 780, end: 840 }] }));
    const doctors: {
      id: Id<"doctors">;
      week: WorkDay[];
      services: string[];
      active: boolean;
    }[] = [];
    for (const d of [
      ["Омаров", "Данияр", "Серикович", "m", "Кардиолог", 2012, week([1, 2, 3, 4, 5], 540, 1080), ["Консультация кардиолога", "ЭКГ с расшифровкой", "УЗИ сердца", "Суточное мониторирование давления"], true],
      ["Сейтова", "Аружан", "Маратовна", "f", "Терапевт", 2017, week([1, 2, 3, 4, 5, 6], 540, 1020), ["Консультация терапевта", "ЭКГ с расшифровкой", "Внутривенная капельница"], true],
      ["Ким", "Лаура", "Викторовна", "f", "Эндокринолог", 2014, week([1, 3, 4, 5], 600, 1140), ["Консультация эндокринолога", "УЗИ щитовидной железы"], true],
      ["Лебедев", "Виктор", "Павлович", "m", "Невролог", 1998, week([1, 2, 4, 5, 6], 540, 1080), ["Консультация невролога", "Блокада при болях в спине"], true],
      ["Ахметова", "Динара", "Кайратовна", "f", "Хирург", 2009, week([2, 3, 4, 5], 540, 1080), ["Консультация хирурга", "Удаление новообразования кожи"], true],
      ["Петров", "Игорь", "Андреевич", "m", "Терапевт", 2005, week([1, 2, 3], 540, 900), ["Консультация терапевта"], false],
    ] as [string, string, string, "m" | "f", string, number, WorkDay[], string[], boolean][]) {
      const [lastName, firstName, middleName, sex, specialization, practiceSince, w, services, active] = d;
      const n = doctors.length + 1;
      const base = { lastName, firstName, middleName, sex, specialization, practiceSince, active };
      const id = await ctx.db.insert("doctors", {
        ...base,
        week: w,
        birthDate: `${practiceSince - 26}-0${n}-1${n}`,
        phone: `+7 700 000 01 0${n}`,
        email: `doctor${n}@example.com`,
        hiredAt: `202${n % 5}-03-01`,
      });
      await ctx.db.insert("staff", { name: fullName(base), role: specialization, doctorId: id });
      for (const s of services)
        await ctx.db.insert("doctorServices", { doctorId: id, serviceId: svc[s].id });
      doctors.push({ id, week: w, services, active });
    }
    await ctx.db.insert("doctorExceptions", {
      doctorId: doctors[2].id,
      dateFrom: addDays(today, 12),
      dateTo: addDays(today, 18),
      kind: "vacation",
      note: "Ежегодный отпуск",
    });

    const patients: Id<"patients">[] = [];
    const people: [string, string, string, "m" | "f", number][] = [
      ["Нурланова", "Айгерим", "Сериковна", "f", 1988],
      ["Ахметов", "Тимур", "Болатович", "m", 1975],
      ["Полунов", "Иван", "Сергеевич", "m", 1991],
      ["Мирная", "Ольга", "Николаевна", "f", 1969],
      ["Беков", "Руслан", "Асхатович", "m", 1983],
      ["Алиева", "Салтанат", "Ержановна", "f", 1995],
      ["Сериков", "Бауыржан", "Талгатович", "m", 1960],
      ["Тен", "Марина", "Олеговна", "f", 1979],
      ["Юсупов", "Камиль", "Рашидович", "m", 2001],
      ["Омарова", "Гаухар", "Нурлановна", "f", 1957],
      ["Садыков", "Нурлан", "Кенесович", "m", 1972],
      ["Петрова", "Людмила", "Ивановна", "f", 1948],
      ["Ким", "Асель", "Дмитриевна", "f", 1999],
      ["Жаксыбеков", "Арман", "Маратович", "m", 1986],
      ["Волкова", "Екатерина", "Андреевна", "f", 1993],
      ["Тулегенов", "Санжар", "Ерланович", "m", 2008],
      ["Иманова", "Жанна", "Бахытовна", "f", 1981],
      ["Громов", "Алексей", "Петрович", "m", 1965],
      ["Касымова", "Дана", "Аскаровна", "f", 1990],
      ["Ли", "Александр", "", "m", 1977],
      ["Рахимова", "Мадина", "Тимуровна", "f", 2003],
      ["Досжанов", "Ерасыл", "Канатович", "m", 1997],
      ["Соколова", "Анна", "Викторовна", "f", 1984],
      ["Бейсенов", "Алмас", "Жанатович", "m", 1970],
    ];
    for (const [i, [lastName, firstName, middleName, sex, year]] of people.entries()) {
      const nn = String(i + 1).padStart(2, "0");
      const phone = `+7 700 000 00 ${nn}`;
      const month = String((i % 12) + 1).padStart(2, "0");
      patients.push(
        await ctx.db.insert("patients", {
          lastName,
          firstName,
          middleName: middleName || undefined,
          sex,
          birthDate: `${year}-${month}-${String((i % 27) + 1).padStart(2, "0")}`,
          phone,
          phoneDigits: phoneDigits(phone),
          // Заведомо ненастоящие номера.
          iin: `0000000000${nn}`,
          stats: emptyStats,
          changedAt: ctx.db.vars.commitTs,
          ...(i === 0 && {
            allergies: "Пенициллин: сыпь, отёк",
            chronic: "Артериальная гипертензия 2 степени",
          }),
        }),
      );
    }

    // Последние двое пациентов зарегистрированы, но ещё не приходили.
    const visitors = patients.slice(0, -2);
    for (let offset = -60; offset <= 12; offset++) {
      const date = addDays(today, offset);
      for (const d of doctors) {
        if (!d.active || (d === doctors[2] && offset >= 12)) continue;
        const chance = offset < 0 ? 0.3 : offset === 0 ? 0.75 : 0.45 - offset * 0.025;
        const busy: { start: number; end: number }[] = [];
        for (const w of workingIntervals(d.week, [], date)) {
          for (let t = w.start; t < w.end; t += 60) {
            if (rnd() > chance * 0.6) continue;
            const name = pick(d.services);
            const s = svc[name];
            if (!freeWindows([w], busy).some((f) => f.start <= t && t + s.duration <= f.end))
              continue;
            busy.push({ start: t, end: t + s.duration });
            const patientId = pick(visitors);
            const past = offset < 0 || (offset === 0 && t + s.duration <= now.minute);
            const roll = rnd();
            const status = !past ? "booked" : roll < 0.1 ? "noshow" : "visited";
            const cancelled = roll > 0.95;
            const price = rnd() < 0.1 ? Math.round((s.price * 0.8) / 500) * 500 : s.price;
            const created = dayStartTs(date) + t * 60_000;
            const appointmentId = await ctx.db.insert("appointments", {
              date,
              start: t,
              duration: s.duration,
              doctorId: d.id,
              patientId,
              serviceId: s.id,
              visitType: name.startsWith("Удаление")
                ? "surgery"
                : name.startsWith("Консультация")
                  ? pick(["primary", "repeat"])
                  : "procedure",
              price,
              status: cancelled ? "booked" : status,
              rendered: status === "visited" && !cancelled,
              source: rnd() < 0.25 ? "site" : "staff",
              ...(cancelled && { cancelledAt: Math.min(created - 86_400_000, Date.now()) }),
            });
            if (status !== "visited" || cancelled) continue;
            const part = rnd();
            const amount = part < 0.015 ? 0 : part < 0.035 ? Math.round(price / 2000) * 1000 : price;
            if (!amount) continue;
            const paymentId = await ctx.db.insert("payments", {
              appointmentId,
              patientId,
              doctorId: d.id,
              serviceId: s.id,
              amount,
              method: pick(["cash", "card", "card", "qr", "qr"]),
              staffId: pick(admins.slice(0, 2)),
              paidAt: created + s.duration * 60_000,
            });
            if (rnd() < 0.015) {
              // Часть услуги вернули и на столько же снизили стоимость визита.
              const back = Math.round(amount / 4000) * 1000;
              await ctx.db.insert("refunds", {
                paymentId,
                appointmentId,
                patientId,
                doctorId: d.id,
                amount: back,
                reason: "Часть услуги не оказана",
                staffId: admins[0],
                refundedAt: Math.min(created + 7_200_000, Date.now()),
              });
              await ctx.db.patch(appointmentId, { price: price - back });
            }
          }
        }
      }
    }
    for (const p of patients) await recomputePatient(ctx, p);

    await ctx.db.insert("medicalNotes", {
      patientId: patients[0],
      doctorId: doctors[0].id,
      date: addDays(today, -20),
      complaints: "Головная боль по утрам, эпизоды повышения давления до 150/95",
      diagnosis: "Артериальная гипертензия 2 степени",
      conclusion: "Рекомендован контроль давления дважды в день, повторный приём через месяц",
    });
    await ctx.db.insert("prescriptions", {
      patientId: patients[0],
      doctorId: doctors[0].id,
      date: addDays(today, -20),
      kind: "advice",
      title: "Дневник давления",
      details: "Утром и вечером, записывать показания",
    });

    for (const name of ["Продажа товаров", "Страховые и госпрограммы"]) await ctx.db.insert("incomeCategories", { name });
    const exp: Record<string, Id<"expenseCategories">> = {};
    for (const name of ["Аренда", "Коммунальные услуги", "Маркетинг", "Медикаменты", "Оборудование", "Прочее"])
      exp[name] = await ctx.db.insert("expenseCategories", { name });
    for (const [offset, c, title, amount, method] of [
      [-2, "Медикаменты", "Перевязочные материалы", 86000, "card"],
      [-6, "Маркетинг", "Реклама в Instagram", 120000, "card"],
      [-11, "Коммунальные услуги", "Электроэнергия и вода", 74500, "transfer"],
      [-15, "Прочее", "Канцелярия", 12400, "cash"],
      [-27, "Аренда", "Аренда помещения", 650000, "transfer"],
      [-34, "Медикаменты", "Препараты для процедурного кабинета", 142000, "transfer"],
      [-48, "Оборудование", "Обслуживание аппарата УЗИ", 95000, "transfer"],
      [-57, "Аренда", "Аренда помещения", 650000, "transfer"],
    ] as [number, string, string, number, "cash" | "card" | "transfer"][])
      await ctx.db.insert("expenses", {
        date: addDays(today, offset),
        categoryId: exp[c],
        title,
        amount,
        method,
      });

    const staff = await ctx.db.query("staff").collect();
    for (const [i, s] of staff.slice(0, 9).entries())
      await ctx.db.insert("salaries", {
        date: addDays(today, -5),
        staffId: s._id,
        periodFrom: addDays(today, -35),
        periodTo: addDays(today, -6),
        amount: s.doctorId ? 420000 + i * 15000 : 220000 + i * 20000,
        method: "transfer",
      });
    return "Демо-данные загружены";
  },
});
