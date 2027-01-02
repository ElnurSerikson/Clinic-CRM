import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { photoFields } from "./lib/photo";

export const sex = v.union(v.literal("m"), v.literal("f"));
/** Способ оплаты: один список для поступлений и выплат. */
export const payMethod = v.union(v.literal("cash"), v.literal("card"), v.literal("qr"), v.literal("transfer"));
export const salaryType = v.union(v.literal("salary"), v.literal("advance"), v.literal("bonus"));
export const visitType = v.union(
  v.literal("primary"),
  v.literal("repeat"),
  v.literal("procedure"),
  v.literal("surgery"),
);
export const visitStatus = v.union(
  v.literal("booked"),
  v.literal("visited"),
  v.literal("noshow"),
);
export const workDay = v.object({
  day: v.number(),
  start: v.number(),
  end: v.number(),
  breaks: v.array(v.object({ start: v.number(), end: v.number() })),
});
export const exceptionKind = v.union(
  v.literal("vacation"),
  v.literal("sick"),
  v.literal("dayoff"),
  v.literal("custom"),
);
export const patientDocumentKind = v.union(
  v.literal("analysis"),
  v.literal("exam"),
  v.literal("image"),
  v.literal("other"),
);
export const doctorDocumentKind = v.union(
  v.literal("identity"),
  v.literal("diploma"),
  v.literal("certificate"),
  v.literal("other"),
);
export const person = {
  lastName: v.string(),
  firstName: v.string(),
  middleName: v.optional(v.string()),
  phone: v.optional(v.string()),
  birthDate: v.optional(v.string()),
  sex: v.optional(sex),
  iin: v.optional(v.string()),
  email: v.optional(v.string()),
};
export const doctorFields = {
  ...person,
  /** Пусто, пока не заполнили на странице врача: в форме нового врача её нет. */
  specialization: v.string(),
  /** Год начала практики: стаж считается от него и не устаревает. */
  practiceSince: v.optional(v.number()),
  hiredAt: v.optional(v.string()),
  active: v.boolean(),
};
export const serviceFields = {
  name: v.string(),
  categoryId: v.id("serviceCategories"),
  price: v.number(),
  duration: v.number(),
  description: v.optional(v.string()),
  active: v.boolean(),
  online: v.boolean(),
};

export default defineSchema({
  /** Общий справочник сотрудников. Врачи попадают сюда автоматически. */
  staff: defineTable({
    name: v.string(),
    role: v.string(),
    /** Почта сотрудника. У врачей берётся из их карточки. */
    email: v.optional(v.string()),
    doctorId: v.optional(v.id("doctors")),
    /** Когда сотрудник впервые открыл CRM по ссылке-приглашению. */
    joinedAt: v.optional(v.number()),
  }).index("by_doctor", ["doctorId"]),

  doctors: defineTable({
    ...doctorFields,
    ...photoFields,
    week: v.array(workDay),
  }),
  doctorExceptions: defineTable({
    doctorId: v.id("doctors"),
    dateFrom: v.string(),
    dateTo: v.string(),
    kind: exceptionKind,
    start: v.optional(v.number()),
    end: v.optional(v.number()),
    note: v.optional(v.string()),
  }).index("by_doctor", ["doctorId"]),

  doctorDocuments: defineTable({
    doctorId: v.id("doctors"),
    name: v.string(),
    kind: doctorDocumentKind,
    storageId: v.id("_storage"),
    /** Удалён, но файл ещё не стёрт: удаление можно отменить. */
    removedAt: v.optional(v.number()),
  }).index("by_doctor", ["doctorId"]),

  serviceCategories: defineTable({ name: v.string() }),
  services: defineTable({
    ...serviceFields,
    /** Когда услугу убрали в архив. Записи, платежи и связи с врачами при этом остаются. */
    archivedAt: v.optional(v.number()),
  }).index("by_category", ["categoryId"]),
  doctorServices: defineTable({
    doctorId: v.id("doctors"),
    serviceId: v.id("services"),
  })
    .index("by_doctor", ["doctorId", "serviceId"])
    .index("by_service", ["serviceId"]),

  patients: defineTable({
    ...person,
    /** Телефон без форматирования — для поиска и проверки совпадений. */
    phoneDigits: v.string(),
    ...photoFields,
    allergies: v.optional(v.string()),
    chronic: v.optional(v.string()),
    contraindications: v.optional(v.string()),
    /** Когда карточку убрали в архив. История, записи и платежи при этом остаются. */
    archivedAt: v.optional(v.number()),
    /** Производные показатели. Меняются только через recomputePatient. */
    stats: v.object({
      visits: v.number(),
      lastVisit: v.optional(v.string()),
      lastNoShow: v.optional(v.string()),
      rendered: v.number(),
      paid: v.number(),
      debt: v.number(),
      doctorIds: v.array(v.id("doctors")),
    }),
    /** Когда менялась строка реестра: по ней браузер догружает только новое. Ставит touchPatient. */
    changedAt: v.optional(v.commitTs()),
  })
    .index("by_changed", ["changedAt"])
    .index("by_iin", ["iin"])
    .index("by_phone", ["phoneDigits"]),

  medicalNotes: defineTable({
    patientId: v.id("patients"),
    doctorId: v.optional(v.id("doctors")),
    date: v.string(),
    complaints: v.optional(v.string()),
    diagnosis: v.optional(v.string()),
    conclusion: v.optional(v.string()),
  }).index("by_patient", ["patientId", "date"]),
  prescriptions: defineTable({
    patientId: v.id("patients"),
    doctorId: v.optional(v.id("doctors")),
    date: v.string(),
    kind: v.union(v.literal("drug"), v.literal("procedure"), v.literal("advice")),
    title: v.string(),
    details: v.optional(v.string()),
  }).index("by_patient", ["patientId", "date"]),
  documents: defineTable({
    patientId: v.id("patients"),
    name: v.string(),
    kind: patientDocumentKind,
    storageId: v.id("_storage"),
    removedAt: v.optional(v.number()),
  }).index("by_patient", ["patientId"]),

  appointments: defineTable({
    date: v.string(),
    start: v.number(),
    duration: v.number(),
    doctorId: v.id("doctors"),
    patientId: v.id("patients"),
    serviceId: v.id("services"),
    visitType,
    /** Согласованная стоимость этого визита, а не каталожная цена. */
    price: v.number(),
    status: visitStatus,
    /** Услуга фактически оказана. Только с этого момента возможна задолженность. */
    rendered: v.boolean(),
    cancelledAt: v.optional(v.number()),
    comment: v.optional(v.string()),
    source: v.union(v.literal("staff"), v.literal("site")),
  })
    .index("by_date", ["date"])
    .index("by_doctor", ["doctorId", "date"])
    .index("by_patient", ["patientId", "date"])
    .index("by_service", ["serviceId"]),

  payments: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    doctorId: v.id("doctors"),
    serviceId: v.id("services"),
    amount: v.number(),
    method: payMethod,
    staffId: v.id("staff"),
    comment: v.optional(v.string()),
    paidAt: v.number(),
    /** Операцию убрали в архив. У оплат и возвратов это только вид списка: деньги у пациента и врача не меняются. */
    archivedAt: v.optional(v.number()),
  })
    .index("by_appointment", ["appointmentId"])
    .index("by_patient", ["patientId"])
    .index("by_doctor", ["doctorId", "paidAt"])
    .index("by_time", ["paidAt"]),
  refunds: defineTable({
    /** Что вернули: оплату визита или доход без визита. Указано ровно одно. */
    paymentId: v.optional(v.id("payments")),
    incomeId: v.optional(v.id("incomes")),
    /** Визит и врач есть только у возврата оплаты визита, пациента нет у продажи без него. */
    appointmentId: v.optional(v.id("appointments")),
    patientId: v.optional(v.id("patients")),
    doctorId: v.optional(v.id("doctors")),
    amount: v.number(),
    /** Нет — вернули тем же способом, каким платили. */
    method: v.optional(payMethod),
    reason: v.string(),
    staffId: v.id("staff"),
    refundedAt: v.number(),
    /** Операцию убрали в архив. У оплат и возвратов это только вид списка: деньги у пациента и врача не меняются. */
    archivedAt: v.optional(v.number()),
  })
    .index("by_payment", ["paymentId"])
    .index("by_income", ["incomeId"])
    .index("by_appointment", ["appointmentId"])
    .index("by_patient", ["patientId"])
    .index("by_doctor", ["doctorId", "refundedAt"])
    .index("by_time", ["refundedAt"]),

  /**
   * Доходы без привязки к визиту: от пациента (аванс, оплата без записи) и прочие. Оплаты визитов лежат в payments.
   * Без категории — «Оплата услуг».
   */
  incomeCategories: defineTable({ name: v.string() }),
  incomes: defineTable({
    date: v.string(),
    categoryId: v.optional(v.id("incomeCategories")),
    patientId: v.optional(v.id("patients")),
    /** Какую услугу оплатили. Нет у остатка после зачёта за визит. */
    serviceId: v.optional(v.id("services")),
    title: v.string(),
    amount: v.number(),
    method: payMethod,
    comment: v.optional(v.string()),
    /** Операцию убрали в архив: в списке её нет. */
    archivedAt: v.optional(v.number()),
  })
    .index("by_date", ["date"])
    .index("by_patient", ["patientId"])
    .index("by_category", ["categoryId"]),
  expenseCategories: defineTable({ name: v.string() }),
  expenses: defineTable({
    date: v.string(),
    categoryId: v.id("expenseCategories"),
    title: v.string(),
    amount: v.number(),
    method: payMethod,
    comment: v.optional(v.string()),
    /** Операцию убрали в архив: в списке её нет. */
    archivedAt: v.optional(v.number()),
  })
    .index("by_date", ["date"])
    .index("by_category", ["categoryId"]),
  salaries: defineTable({
    date: v.string(),
    staffId: v.id("staff"),
    /** Без значения — выплата, внесённая до появления типов: это оклад. */
    type: v.optional(salaryType),
    periodFrom: v.string(),
    periodTo: v.string(),
    amount: v.number(),
    method: payMethod,
    comment: v.optional(v.string()),
    /** Операцию убрали в архив: в списке её нет. */
    archivedAt: v.optional(v.number()),
  }).index("by_date", ["date"]),
});
