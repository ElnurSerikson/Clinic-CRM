import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { photoFields } from "./lib/photo";

export const sex = v.union(v.literal("m"), v.literal("f"));
export const payMethod = v.union(v.literal("cash"), v.literal("card"), v.literal("qr"));
/** Для расходов и зарплат дополнительно нужен банковский перевод. */
export const outMethod = v.union(payMethod, v.literal("transfer"));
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
  })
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
  })
    .index("by_appointment", ["appointmentId"])
    .index("by_patient", ["patientId"])
    .index("by_doctor", ["doctorId", "paidAt"])
    .index("by_time", ["paidAt"]),
  refunds: defineTable({
    paymentId: v.id("payments"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    doctorId: v.id("doctors"),
    amount: v.number(),
    reason: v.string(),
    staffId: v.id("staff"),
    refundedAt: v.number(),
  })
    .index("by_payment", ["paymentId"])
    .index("by_appointment", ["appointmentId"])
    .index("by_patient", ["patientId"])
    .index("by_doctor", ["doctorId", "refundedAt"])
    .index("by_time", ["refundedAt"]),

  expenseCategories: defineTable({ name: v.string() }),
  expenses: defineTable({
    date: v.string(),
    categoryId: v.id("expenseCategories"),
    title: v.string(),
    amount: v.number(),
    method: outMethod,
    comment: v.optional(v.string()),
  })
    .index("by_date", ["date"])
    .index("by_category", ["categoryId"]),
  salaries: defineTable({
    date: v.string(),
    staffId: v.id("staff"),
    periodFrom: v.string(),
    periodTo: v.string(),
    amount: v.number(),
    method: outMethod,
    comment: v.optional(v.string()),
  }).index("by_date", ["date"]),
});
