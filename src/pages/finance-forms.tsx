import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Briefcase, TrendingDown, TrendingUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { useAutosave } from "../lib/autosave";
import { dateShort, dateTime, money, SALARY } from "../lib/format";
import { useAction, useLast, useQuery, useStaff } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { Options, Select } from "../ui/select";
import { toast } from "../ui/toast";
import { Area, Btn, Fact, Facts, Field, Input, MoneyInput, Segmented } from "../ui/ui";
import { MethodPicker, type Method } from "./method-picker";
import { PatientSearch, ServiceSearch, type Found, type FoundService } from "./finance-search";

export type Kind = "income" | "expenses" | "salaries";
export type Income = FunctionReturnType<typeof api.finance.income>[number];
/** Оплата визита и возврат. */
export type Payment = Exclude<Income, { kind: "other" }>;
/** Доход не за визит: его вносят вручную. */
export type OtherIncome = Extract<Income, { kind: "other" }>;
export type Expense = FunctionReturnType<typeof api.finance.expenses>[number];
export type Salary = FunctionReturnType<typeof api.finance.salaries>[number];
type Category<T extends "expenseCategories" | "incomeCategories"> = { _id: Id<T>; name: string };
export type ExpenseCategory = Category<"expenseCategories">;
export type IncomeCategory = Category<"incomeCategories">;
/** Главная категория дохода. Она не из справочника: к ней относятся оплаты визитов и деньги пациента без визита. */
export const SERVICES = "services";
/** Доход решили не привязывать к визиту. */
const FREE = "free";

/* ---------- Черновик ---------- */

/** Один на все три вида: дата, сумма, способ и комментарий при переключении остаются. */
type Saved = Partial<Pick<OtherIncome, "date" | "amount" | "method" | "comment" | "title" | "patient" | "patientId" | "service" | "serviceId"> & Pick<Salary, "type" | "staffId" | "periodFrom" | "periodTo">> & {
  /** Визит, за который внесена оплата. */
  appointmentId?: Id<"appointments">;
  categoryId?: string;
};
const draftOf = (today: string, kind: Kind, r?: Saved) => ({
  kind,
  date: r?.date ?? today,
  amount: r?.amount ?? null,
  /** Пусто — способ не выбирали, берётся обычный для этого вида. */
  method: (r?.method ?? "") as Method | "",
  comment: r?.comment ?? "",
  title: r?.title ?? "",
  incomeCategory: ((kind === "income" && r?.categoryId) || SERVICES) as Id<"incomeCategories"> | typeof SERVICES,
  patient: (r?.patientId ? { _id: r.patientId, name: r.patient ?? "—" } : null) as Found | null,
  service: (r?.serviceId ? { _id: r.serviceId, name: r.service ?? "—" } : null) as FoundService | null,
  /** Пусто — визит ещё не выбирали. */
  visitId: (r?.appointmentId ?? "") as Id<"appointments"> | typeof FREE | "",
  expenseCategory: ((kind === "expenses" && r?.categoryId) || "") as Id<"expenseCategories"> | "",
  type: (r?.type ?? "salary") as keyof typeof SALARY,
  staffId: (r?.staffId ?? "") as Id<"staff"> | "",
  periodFrom: r?.periodFrom ?? today.slice(0, 8) + "01",
  periodTo: r?.periodTo ?? today,
});
type Draft = ReturnType<typeof draftOf>;
/** Второй аргумент нужен автосохранению: текст ждёт паузы. */
type Form = { f: Draft; set: (p: Partial<Draft>, when?: "now" | "pause") => void };

/** Визит, за который засчитываем доход. */
const visitOf = (f: Draft) => (f.kind === "income" && f.incomeCategory === SERVICES && f.visitId !== FREE && f.visitId ? f.visitId : undefined);
const methodOf = (f: Draft): Method => f.method || (f.kind === "salaries" ? "transfer" : "card");

/** Чего не хватает, по порядку полей. */
function problemOf(f: Draft) {
  if (!f.date) return "Укажите дату";
  if (!f.amount) return "Укажите сумму";
  if (f.kind === "salaries") {
    if (!f.staffId) return "Выберите сотрудника";
    if (!f.periodFrom || !f.periodTo) return "Укажите период";
    return f.periodFrom > f.periodTo ? "Период закончился раньше, чем начался" : "";
  }
  if (f.kind === "income" && f.incomeCategory === SERVICES) return f.patient ? "" : "Выберите пациента";
  // У дохода от пациента наименование не нужно: и так понятно, чей он.
  if (f.kind === "income" && f.patient) return "";
  if (f.kind === "expenses" && !f.expenseCategory) return "Выберите категорию";
  return f.title.trim() ? "" : "Укажите наименование";
}

/** По услугам считают продажи, поэтому новый доход без неё не принимаем. Старый или остаток после визита править можно. */
const needsService = (f: Draft) => f.kind === "income" && f.incomeCategory === SERVICES && !visitOf(f) && !f.service;

function useSave() {
  const { current } = useStaff();
  const income = useMutation(api.finance.saveIncome);
  const expense = useMutation(api.finance.saveExpense);
  const salary = useMutation(api.finance.saveSalary);
  return (f: Draft, id?: Id<"incomes"> | Id<"payments"> | Id<"expenses"> | Id<"salaries">) => {
    const visit = visitOf(f);
    const common = { date: f.date, amount: f.amount!, method: methodOf(f), comment: f.comment };
    if (f.kind === "salaries")
      return salary({ ...common, id: id as Id<"salaries">, staffId: f.staffId as Id<"staff">, type: f.type, periodFrom: f.periodFrom, periodTo: f.periodTo });
    if (f.kind === "expenses")
      return expense({ ...common, id: id as Id<"expenses">, title: f.title, categoryId: f.expenseCategory as Id<"expenseCategories"> });
    return income({
      ...common,
      id: id as Id<"incomes"> | Id<"payments">,
      // Наименование у оплаты услуг бывает только в старых записях, в новую не попадает даже набранное до смены категории.
      title: f.incomeCategory === SERVICES && (f.service || !id) ? "" : f.title,
      categoryId: f.incomeCategory === SERVICES ? undefined : f.incomeCategory,
      patientId: f.patient?._id,
      // У нового платежа за визит услуга своя, из записи.
      serviceId: visit ? undefined : f.service?._id,
      visit: visit && { id: visit, staffId: current!._id },
    });
  };
}

/* ---------- Поля ---------- */

const KINDS: Record<Kind, string> = { income: "Доход", expenses: "Расход", salaries: "Зарплата" };
const KIND_ICONS = { income: TrendingUp, expenses: TrendingDown, salaries: Briefcase };

type Lists = { today: string; expenseCategories: ExpenseCategory[]; incomeCategories: IncomeCategory[] };

/** Порядок один для всех видов: вид, дата, сумма, свои поля, под линией способ и комментарий. */
function Fields({ f, set, edit, paymentId, today, expenseCategories, incomeCategories }: Form & Lists & { edit?: boolean; /** Открыта оплата визита. */ paymentId?: Id<"payments"> }) {
  return (
    <>
      <Segmented label="Вид транзакции" options={KINDS} icons={KIND_ICONS} value={f.kind} onChange={(kind) => set({ kind })} disabled={edit ? (k) => k !== f.kind : undefined} />
      <Field label="Дата операции">
        {/* Визит оплачивают по факту, будущей такая оплата не бывает. */}
        <DateInput required max={visitOf(f) ? today : undefined} value={f.date} onChange={(date) => set({ date })} />
      </Field>
      <Field label="Сумма операции">
        <MoneyInput required placeholder="Например, 50 000" value={f.amount} onChange={(amount) => set({ amount }, "pause")} />
      </Field>
      {f.kind === "income" && (
        <Field label="Категория дохода">
          <Select
            value={f.incomeCategory}
            onChange={(e) => set({ incomeCategory: e.target.value as Draft["incomeCategory"], visitId: "" })}
          >
            <option value={SERVICES}>Оплата услуг</option>
            {incomeCategories.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {f.kind === "expenses" && (
        <Field label="Категория расхода">
          <Select required value={f.expenseCategory} onChange={(e) => set({ expenseCategory: e.target.value as Draft["expenseCategory"] })}>
            <option value="" disabled>
              На что потратили
            </option>
            {expenseCategories.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {f.kind === "income" && <PatientField f={f} set={set} edit={edit} paymentId={paymentId} />}
      {f.kind === "salaries" && <SalaryFields f={f} set={set} />}
      {f.kind === "income" && f.incomeCategory === SERVICES && !visitOf(f) && (
        <Field label="Услуга">
          <ServiceSearch
            value={f.service}
            onChange={(service) =>
              // Сумма всегда берётся из прайса вместе с услугой, после этого её можно вписать свою.
              set({ service, ...(service && { title: "", amount: service.price || f.amount }) })
            }
          />
        </Field>
      )}
      {(f.kind === "expenses" || (f.kind === "income" && f.incomeCategory !== SERVICES)) && (
        <Field label="Наименование">
          <Input
            placeholder={f.kind === "expenses" ? "Например, перчатки и маски" : "Например, ортопедический корсет"}
            value={f.title}
            onChange={(e) => set({ title: e.target.value }, "pause")}
          />
        </Field>
      )}
      <hr className="border-line" />
      <MethodPicker value={methodOf(f)} onChange={(method) => set({ method })} />
      <Field label="Комментарий">
        <Area placeholder="Заметка к транзакции" value={f.comment} onChange={(e) => set({ comment: e.target.value }, "pause")} />
      </Field>
    </>
  );
}

function SalaryFields({ f, set }: Form) {
  const staff = useQuery(api.staff.list);
  return (
    <>
      <Field label="Тип выплаты">
        <Select value={f.type} onChange={(e) => set({ type: e.target.value as Draft["type"] })}>
          <Options of={SALARY} />
        </Select>
      </Field>
      <Field label="Сотрудник">
        <Select required value={f.staffId} onChange={(e) => set({ staffId: e.target.value as Id<"staff"> })}>
          <option value="" disabled>
            Кому выплачиваем
          </option>
          {staff?.map((x) => (
            <option key={x._id} value={x._id}>
              {x.name} · {x.role}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Период с">
        <DateInput required value={f.periodFrom} onChange={(periodFrom) => set({ periodFrom })} />
      </Field>
      <Field label="Период по">
        <DateInput required min={f.periodFrom} value={f.periodTo} onChange={(periodTo) => set({ periodTo })} />
      </Field>
    </>
  );
}

/** Пациент из всей базы. Запись и долг для дохода не нужны. */
function PatientField({ f, set, edit, paymentId }: Form & { edit?: boolean; paymentId?: Id<"payments"> }) {
  const service = f.incomeCategory === SERVICES;
  return (
    <>
      <Field label={service ? "Пациент" : "Пациент, если есть"}>
        <PatientSearch optional={!service} value={f.patient} onChange={(patient) => set({ patient, visitId: "" })} />
      </Field>
      {service && f.patient && <VisitField key={f.patient._id} patientId={f.patient._id} f={f} set={set} edit={edit} paymentId={paymentId} />}
    </>
  );
}

/** Поле есть, только когда у пациента есть неоплаченный визит или правят оплату визита. */
function VisitField({ patientId, f, set, edit, paymentId }: Form & { patientId: Id<"patients">; edit?: boolean; paymentId?: Id<"payments"> }) {
  const found = useLast(useQuery(api.finance.unpaidVisits, { patientId, paymentId }));
  // Выбранный визит после сохранения на миг пропадает из неоплаченных: держим его, чтобы поле не мигало.
  const [kept, keep] = useState<NonNullable<typeof found>[number]>();
  const visit = found?.find((v) => v._id === f.visitId);
  if (visit && visit !== kept) keep(visit);
  const visits = !found || visit || kept?._id !== f.visitId ? found : [kept, ...found];
  const left = visit?.left;
  const take = (id: Draft["visitId"]) => {
    const v = visits?.find((x) => x._id === id);
    // Новая оплата берёт остаток визита. У внесённой деньги уже получены, их сумму выбор визита не меняет.
    if (!edit) set({ visitId: id, amount: v?.left ?? f.amount });
    // Если визит потом снимут, у дохода останется его услуга.
    else set({ visitId: id, ...(v && { service: { _id: v.serviceId, name: v.service } }) });
  };
  // Один неоплаченный визит — скорее всего платят за него. Если услугу уже выбрали сами, не вмешиваемся.
  const only = !edit && f.visitId === "" && !f.service && visits?.length === 1 ? visits[0] : undefined;
  useEffect(() => {
    // Визит подставился сам, его не выбирали: введённую сумму оставляем.
    if (only) set({ visitId: only._id, amount: f.amount ?? only.left });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only?._id]);
  if (!visits?.length) return null;
  return (
    <Field
      label="Засчитать за визит"
      hint={left !== undefined && !visit?.own && f.amount !== null && f.amount > left ? `За визит ${money(left)}, остальные ${money(f.amount - left)} останутся на пациенте` : undefined}
    >
      <Select value={f.visitId || FREE} onChange={(e) => take(e.target.value as Draft["visitId"])}>
        <option value={FREE}>Без визита</option>
        {visits.map((v) => (
          <option key={v._id} value={v._id} data-note={money(v.left)}>
            {dateShort(v.date)}, {v.service}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/* ---------- Дроверы ---------- */

export function NewTransaction({ initial, period, onClose, onAdded, ...lists }: Lists & { initial: Kind; /** Что сейчас показывает список. */ period: { from: string; to: string }; onClose: () => void; onAdded: (k: Kind) => void }) {
  const [f, setF] = useState(() => draftOf(lists.today, initial));
  const save = useSave();
  const { current } = useStaff();
  const { busy, run } = useAction();

  const problem = () => problemOf(f) || (needsService(f) ? "Выберите услугу" : "") || (visitOf(f) && !current ? "Сначала войдите как сотрудник" : "");
  const submit = async () => {
    const p = problem();
    if (p) return toast(p, "bad");
    const seen = f.date >= period.from && f.date <= period.to;
    if ((await run(() => save(f), seen ? "Транзакция сохранена" : "Сохранено. В списке её нет: дата вне выбранного периода")) === undefined) return;
    onClose();
    onAdded(f.kind);
  };
  return (
    <Drawer
      title="Новая транзакция"
      onClose={onClose}
      footer={
        <>
          <Btn variant="soft" onClick={onClose}>
            Отмена
          </Btn>
          <Btn type="submit" form="transaction" disabled={busy}>
            Сохранить транзакцию
          </Btn>
        </>
      }
    >
      {/* Чего не хватает, говорим сами: подсказка браузера выглядит чужой. */}
      <form
        id="transaction"
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Fields f={f} set={(p) => setF((x) => ({ ...x, ...p }))} {...lists} />
      </form>
    </Drawer>
  );
}

/**
 * Тот же дровер для внесённой транзакции: правки сохраняются сами, вид уже не меняется.
 * Оплату визита правят здесь же. Если её отвязали от визита или доход засчитали за визит, запись в базе уже другая,
 * но дровер остаётся на ней (now), и выбор можно сразу вернуть.
 */
export function EditTransaction({
  r,
  kind,
  find,
  onClose,
  ...lists
}: Lists & { r: OtherIncome | Payment | Expense | Salary; kind: Kind; /** Свежая запись из списка. */ find: (id: string) => Income | undefined; onClose: () => void }) {
  const [value, setValue] = useState(() => draftOf(lists.today, kind, r));
  const [legacy] = useState(() => needsService(value));
  const [id, setId] = useState(r._id);
  // Сохранения идут по очереди, и следующему нужен уже новый id.
  const live = useRef(r._id);
  const [refunding, setRefunding] = useState(false);
  const save = useSave();
  const { current } = useStaff();
  const auto = useAutosave(
    value,
    async (f) => {
      const made = await save(f, live.current as OtherIncome["_id"]);
      if (!made) return;
      if (made.amount !== f.amount) {
        toast(`За визит ${money(made.amount)}, остальные ${money(f.amount! - made.amount)} остались на пациенте отдельной транзакцией`);
        setValue({ ...f, amount: made.amount });
      }
      live.current = made.id;
      setId(made.id);
    },
    (f) => problemOf(f) || (!legacy && needsService(f) ? "Выберите услугу" : "") || (visitOf(f) && !current ? "Сначала войдите как сотрудник" : ""),
  );
  const now = kind === "income" ? (find(id) ?? (id === r._id ? (r as Income) : undefined)) : undefined;
  if (now && refunding)
    return <RefundForm source={{ sourceId: now.kind === "other" ? now._id : now.sourceId, amount: now.amount, refunded: now.refunded, method: now.method, visit: now.kind === "payment" }} today={lists.today} onBack={() => setRefunding(false)} onClose={onClose} />;
  const spent = now && now.refunded >= now.amount;
  return (
    <Drawer
      title="Транзакция"
      onClose={onClose}
      auto={auto}
      footer={
        now && (
          <Btn variant="danger" disabled={spent} onClick={async () => (await auto.flush()) && setRefunding(true)}>
            {spent ? "Возвращено полностью" : "Оформить возврат"}
          </Btn>
        )
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void auto.flush();
        }}
      >
        <Fields edit f={auto.draft} set={auto.set} paymentId={visitOf(auto.draft) && now?.kind === "payment" ? (now._id as Id<"payments">) : undefined} {...lists} />
      </form>
      {now && (now.kind === "payment" || now.refunded > 0) && (
        <Facts>
          {now.kind === "payment" && (
            <>
              <Fact label="Врач">{now.doctor}</Fact>
              <Fact label="Сотрудник">{now.staff}</Fact>
            </>
          )}
          {now.refunded > 0 && (
            <Fact label="Возвращено">
              <span className="text-red-h">{money(now.refunded)}</span>
            </Fact>
          )}
        </Facts>
      )}
    </Drawer>
  );
}

/* ---------- Возврат ---------- */

type Back = { date: string; amount: number | null; method: Method; reason: string };
const backProblem = (b: Back, rest: number) =>
  !b.date ? "Укажите дату" : !b.amount ? "Укажите сумму" : b.amount > rest ? `Вернуть можно не больше ${money(rest)}` : b.reason.trim() ? "" : "Укажите причину возврата";

/** Порядок тот же, что у транзакции. */
function BackFields({ b, set, rest, today }: { b: Back; set: (p: Partial<Back>, when?: "now" | "pause") => void; rest: number; today: string }) {
  return (
    <>
      <Field label="Дата возврата">
        <DateInput required max={today} value={b.date} onChange={(date) => set({ date })} />
      </Field>
      <Field label="Сумма возврата" hint={`Можно вернуть до ${money(rest)}`}>
        <MoneyInput required placeholder="Вся сумма или часть" value={b.amount} onChange={(amount) => set({ amount }, "pause")} />
      </Field>
      <hr className="border-line" />
      <MethodPicker value={b.method} onChange={(method) => set({ method })} />
      <Field label="Причина возврата">
        <Area placeholder="Например, пациент отказался от процедуры" value={b.reason} onChange={(e) => set({ reason: e.target.value }, "pause")} />
      </Field>
    </>
  );
}

function RefundForm({
  source,
  today,
  onBack,
  onClose,
}: {
  source: { sourceId: Payment["sourceId"]; amount: number; refunded: number; method: Method; /** Оплата визита: возврат влияет на долг. */ visit: boolean };
  today: string;
  onBack: () => void;
  onClose: () => void;
}) {
  const rest = source.amount - source.refunded;
  const [b, setB] = useState<Back>({ date: today, amount: rest, method: source.method, reason: "" });
  const refund = useMutation(api.finance.refund);
  const { current } = useStaff();
  const { busy, run } = useAction();
  const submit = async () => {
    const p = backProblem(b, rest) || (current ? "" : "Сначала войдите как сотрудник");
    if (p) return toast(p, "bad");
    const ok = await run(() => refund({ ...b, amount: b.amount!, sourceId: source.sourceId, staffId: current!._id }), "Возврат оформлен");
    if (ok !== undefined) onClose();
  };
  return (
    <Drawer
      title="Возврат"
      onClose={onClose}
      footer={
        <>
          <Btn variant="soft" onClick={onBack}>
            Назад
          </Btn>
          <Btn type="submit" form="refund" disabled={busy}>
            Оформить возврат
          </Btn>
        </>
      }
    >
      <form
        id="refund"
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <BackFields b={b} set={(p) => setB((x) => ({ ...x, ...p }))} rest={rest} today={today} />
      </form>
      <p className="text-[13px] text-mut">
        CRM только учитывает возврат, деньги нужно вернуть отдельно.
        {source.visit && " Если услуга оказана, а её стоимость не снижена, сумма возврата станет долгом: измените стоимость визита в записи."}
      </p>
    </Drawer>
  );
}

/** Оформленный возврат: правки сохраняются сами, ошибочный отменяют. */
export function EditRefund({ r, today, onClose }: { r: Payment; today: string; onClose: () => void }) {
  const rest = r.paymentAmount - r.refunded - r.amount;
  const [initial] = useState<Back>({ date: r.date, amount: -r.amount, method: r.method, reason: r.comment ?? "" });
  const refund = useMutation(api.finance.refund);
  const cancel = useMutation(api.finance.cancelRefund);
  const { current } = useStaff();
  const { busy, run } = useAction();
  const auto = useAutosave(
    initial,
    (b) => refund({ ...b, amount: b.amount!, id: r._id as Id<"refunds">, sourceId: r.sourceId, staffId: current!._id }),
    (b) => backProblem(b, rest) || (current ? "" : "Сначала войдите как сотрудник"),
  );
  const drop = async () => {
    await auto.flush();
    const old = await run(() => cancel({ id: r._id as Id<"refunds"> }));
    if (!old) return;
    auto.reset();
    onClose();
    toast(`Возврат отменён: ${money(old.amount)}`, "ok", { label: "Вернуть", onClick: () => void run(() => refund(old)) });
  };
  return (
    <Drawer
      title="Возврат"
      onClose={onClose}
      auto={auto}
      footer={
        <Btn variant="danger" disabled={busy} onClick={drop}>
          Отменить возврат
        </Btn>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void auto.flush();
        }}
      >
        <BackFields b={auto.draft} set={auto.set} rest={rest} today={today} />
      </form>
      <Facts>
        {r.patient && <Fact label="Пациент">{r.patient}</Fact>}
        <Fact label="За что">{r.service}</Fact>
        {r.doctor && <Fact label="Врач">{r.doctor}</Fact>}
        <Fact label="Платёж">
          {money(r.paymentAmount)}, {dateTime(r.paidAt)}
        </Fact>
        <Fact label="Сотрудник">{r.staff}</Fact>
      </Facts>
    </Drawer>
  );
}
