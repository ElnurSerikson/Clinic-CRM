import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { dateTime, METHOD, money, STATUS, VISIT_TYPE } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction, useNow, useStaff } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { DrawerBody, DrawerFrame } from "../ui/overlay";
import { toast } from "../ui/toast";
import { DurationSelect } from "../ui/duration-select";
import { Options, Select } from "../ui/select";
import { TimeInput } from "../ui/time-picker";
import { Actions, Area, Btn, Field, Loading, MoneyInput, Note, Segmented, Tag, Toggle } from "../ui/ui";
import { PatientBlock } from "./patient-block";

type Rec = NonNullable<FunctionReturnType<typeof api.appointments.get>>;
type Doctors = FunctionReturnType<typeof api.appointments.options>;
export type Target =
  | { id: Id<"appointments"> }
  | { date: string; start?: number; doctorId?: Id<"doctors">; patientId?: Id<"patients"> };

/**
 * Универсальный дровер: создание, просмотр и редактирование записи.
 * Скелет один: при создании поля пустые, при редактировании заполнены. Отдельных подписей и блоков для одного из режимов не добавляем.
 */
export function AppointmentDrawer({ target, onClose }: { target: Target; onClose: () => void }) {
  const rec = useQuery(api.appointments.get, "id" in target ? { id: target.id } : "skip");
  const doctors = useQuery(api.appointments.options);
  const isNew = !("id" in target);
  const title = isNew ? "Новая запись" : "Запись";
  const loading = !doctors || (!isNew && rec === undefined);
  // Если данные пришлось ждать, поля проявляются мягко, а шапка дровера стоит на месте.
  const [waited] = useState(loading);
  return (
    <DrawerFrame label={title} onClose={onClose}>
      {loading ? (
        <DrawerBody title={title} onClose={onClose}>
          <Loading rows={7} />
        </DrawerBody>
      ) : !isNew && !rec ? (
        <DrawerBody title={title} onClose={onClose}>
          <Note tone="info">Запись не найдена. Возможно, её удалили.</Note>
        </DrawerBody>
      ) : (
        <div className={waited ? "drawer-fade h-full" : "h-full"}>
          <Form rec={rec ?? null} target={target} doctors={doctors} onClose={onClose} />
        </div>
      )}
    </DrawerFrame>
  );
}

type Draft = {
  date: string;
  start: number;
  duration: number;
  doctorId: Id<"doctors"> | "";
  visitType: keyof typeof VISIT_TYPE;
  patientId: Id<"patients"> | null;
  serviceId: Id<"services"> | "";
  price: number | null;
  comment: string;
  status: keyof typeof STATUS;
  rendered: boolean;
};
const fromRec = (r: Rec): Draft => ({
  date: r.date,
  start: r.start,
  duration: r.duration,
  doctorId: r.doctorId,
  visitType: r.visitType,
  patientId: r.patientId,
  serviceId: r.serviceId,
  price: r.price,
  comment: r.comment ?? "",
  status: r.status,
  rendered: r.rendered,
});

/** Чего не хватает для сохранения. */
const missing = (d: Draft) => {
  const list = [!d.doctorId && "врача", !d.patientId && "пациента", !d.serviceId && "услугу"].filter(Boolean);
  return !d.date ? "Укажите дату" : list.length ? `Выберите ${list.join(", ")}` : d.price === null ? "Укажите стоимость" : "";
};

function Form({ rec, target, doctors, onClose }: { rec: Rec | null; target: Target; doctors: Doctors; onClose: () => void }) {
  const [initial] = useState<Draft>(() =>
    rec
      ? fromRec(rec)
      : {
          date: "date" in target ? target.date : "",
          start: ("start" in target && target.start) || 540,
          duration: 30,
          doctorId: ("doctorId" in target && target.doctorId) || "",
          visitType: "primary",
          patientId: ("patientId" in target && target.patientId) || null,
          serviceId: "",
          price: null,
          comment: "",
          status: "booked",
          rendered: false,
        },
  );
  const now = useNow();
  const create = useMutation(api.appointments.create);
  const update = useMutation(api.appointments.update);
  const cancel = useMutation(api.appointments.cancel);
  const restore = useMutation(api.appointments.restore);
  const { busy, run } = useAction();

  const readOnly = rec?.cancelledAt !== undefined;
  const hasPayments = !!rec?.payments.length;
  /** Поля записи, когда обязательное выбрано. */
  const fields = ({ doctorId, serviceId, patientId, price, status: _, rendered: __, ...rest }: Draft) => ({
    ...rest,
    doctorId: doctorId as Id<"doctors">,
    serviceId: serviceId as Id<"services">,
    patientId: patientId!,
    price: price!,
  });
  const auto = useAutosave(
    rec ? fromRec(rec) : initial,
    rec && !readOnly ? (d) => update({ id: rec._id, ...fields(d), status: d.status, rendered: d.rendered }) : null,
    missing,
  );
  const { draft: d, set } = auto;
  const doctor = doctors.find((x) => x._id === d.doctorId);
  // Врач или услуга могли стать неактивными, но в старой записи их нужно показать.
  const keepsDoctor = rec && rec.doctorId === d.doctorId;
  const services = doctor?.services ?? [];
  const showOldService = keepsDoctor && !services.some((s) => s._id === rec.serviceId);

  const cancelNow = async () => {
    // Сначала дописываем начатую правку, например комментарий. Если она с ошибкой, отмене это не мешает.
    await auto.flush();
    auto.reset();
    if ((await run(() => cancel({ id: rec!._id }))) === undefined) return;
    onClose();
    toast("Запись отменена", "ok", {
      label: "Вернуть",
      onClick: () => void run(() => restore({ id: rec!._id }), "Запись возвращена"),
    });
  };

  return (
    <DrawerBody
      title={rec ? "Запись" : "Новая запись"}
      onClose={onClose}
      auto={auto}
      footer={
        !rec ? (
          <Btn
            type="submit"
            form="appointment"
            disabled={busy}
            onClick={(e) => {
              // Говорим, чего не хватает по сути. Иначе браузер укажет на пустую стоимость, хотя не выбрана услуга.
              const problem = missing(d);
              if (!problem) return;
              e.preventDefault();
              toast(problem, "bad");
            }}
          >
            Создать запись
          </Btn>
        ) : (
          !readOnly &&
          rec.status === "booked" && (
            <Btn variant="danger" disabled={busy} onClick={cancelNow}>
              Отменить запись
            </Btn>
          )
        )
      }
    >
      {readOnly && <Note tone="bad">Запись отменена {dateTime(rec!.cancelledAt!)}. Она хранится в истории.</Note>}
      {/* Форма вынесена отдельно: внутри блока пациента есть своя форма регистрации. */}
      <form
        id="appointment"
        className="hidden"
        onSubmit={async (e) => {
          e.preventDefault();
          if (rec) return void auto.flush();
          // Enter в поле тоже отправляет форму, минуя кнопку.
          const problem = missing(d);
          if (problem) return toast(problem, "bad");
          if ((await run(() => create(fields(d)), "Запись создана")) !== undefined) onClose();
        }}
      />
      <fieldset disabled={readOnly} className="grid min-w-0 content-start gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
          <Field label="Дата" className="max-sm:col-span-2">
            <DateInput form="appointment" required value={d.date} onChange={(date) => set({ date })} />
          </Field>
          <Field label="Начало">
            <TimeInput form="appointment" value={d.start} onChange={(start) => set({ start }, "pause")} />
          </Field>
          <Field label="Минут">
            <DurationSelect value={d.duration} onChange={(duration) => set({ duration })} />
          </Field>
        </div>
        <Field label="Врач">
          <Select
            disabled={hasPayments}
            value={d.doctorId}
            onChange={(e) => {
              const doctorId = e.target.value as Id<"doctors">;
              const same = doctors.find((x) => x._id === doctorId)?.services.some((s) => s._id === d.serviceId);
              set({ doctorId, ...(!same && { serviceId: "", price: null }) });
            }}
          >
            <option value="" disabled>
              Кто ведёт приём
            </option>
            {rec && !doctors.some((x) => x._id === rec.doctorId) && <option value={rec.doctorId}>{rec.doctorName} (неактивен)</option>}
            {doctors.map((x) => (
              <option key={x._id} value={x._id} data-note={x.specialization}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Тип визита">
          <Select value={d.visitType} onChange={(e) => set({ visitType: e.target.value as Draft["visitType"] })}>
            <Options of={VISIT_TYPE} />
          </Select>
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] text-tx2">Пациент</span>
          <PatientBlock value={d.patientId} locked={hasPayments || readOnly} onChange={(patientId) => set({ patientId }, patientId ? "now" : "pause")} />
        </div>
        <Field label="Услуга">
          <Select
            disabled={hasPayments || !d.doctorId}
            value={d.serviceId}
            onChange={(e) => {
              const s = services.find((x) => x._id === e.target.value);
              if (s) set({ serviceId: s._id, price: s.price, duration: s.duration });
              else if (rec) set({ serviceId: rec.serviceId, price: rec.price, duration: rec.duration });
            }}
          >
            <option value="" disabled>
              {!d.doctorId ? "Сначала выберите врача" : !services.length && !showOldService ? "Врачу не назначены услуги" : "Из списка услуг врача"}
            </option>
            {showOldService && <option value={rec.serviceId}>{rec.serviceName}</option>}
            {services.map((s) => (
              <option key={s._id} value={s._id} data-note={money(s.price)}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Стоимость услуги" hint="Только для этого визита. Цена в каталоге не изменится">
          <MoneyInput form="appointment" required placeholder="Подставится из услуги" value={d.price} onChange={(price) => set({ price }, "blur")} />
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] text-tx2">Статус визита</span>
          {/* Явку отмечают у созданной записи и не раньше дня визита. */}
          <Segmented
            label="Статус визита"
            options={STATUS}
            value={d.status}
            disabled={(k) => readOnly || (k !== "booked" && (!rec || d.date > now.date))}
            onChange={(status) => set({ status, ...(status !== "visited" && { rendered: false }) })}
          />
        </div>
        {rec && d.status === "visited" && (
          <>
            <Toggle
              label="Услуга оказана"
              hint="После этого неоплаченный остаток считается задолженностью"
              checked={d.rendered}
              onChange={(rendered) => set({ rendered })}
            />
            <Payment rec={rec} price={d.price ?? 0} beforePay={auto.flush} />
          </>
        )}
        <Field label="Комментарий">
          <Area value={d.comment} placeholder="Например, перезвонить за час до приёма" onChange={(e) => set({ comment: e.target.value }, "pause")} />
        </Field>
        <p className="text-[13px] text-mut">
          Источник записи: {rec?.source === "site" ? "сайт" : "сотрудник клиники"}
        </p>
      </fieldset>
    </DrawerBody>
  );
}

function Payment({ rec, price, beforePay }: { rec: Rec; price: number; beforePay?: () => Promise<boolean> }) {
  const left = Math.max(0, price - rec.paid);
  return (
    <section className="grid gap-3 rounded-in p-4 shadow-[inset_0_0_0_1px_var(--color-line-2)]">
      <h3 className="text-[15px]">Оплата</h3>
      <dl className="num grid gap-1">
        {(
          [
            ["Стоимость услуги", price],
            ["Оплачено", rec.paid],
            ["Остаток к оплате", left],
          ] as const
        ).map(([k, v], i) => (
          <div key={k} className={i === 2 ? "flex justify-between font-medium" : "flex justify-between"}>
            <dt className={i === 2 ? "" : "text-mut"}>{k}</dt>
            <dd>{money(v)}</dd>
          </div>
        ))}
      </dl>
      {rec.payments.map((p) => (
        <div key={p._id} className="flex items-center gap-3 rounded-fld bg-soft px-3.5 py-2.5">
          <span className="min-w-0 flex-1">
            <b className="num font-medium">{money(p.amount)}</b> · {METHOD[p.method]}
            <span className="block text-[12.5px] text-mut">
              {dateTime(p.paidAt)} · {p.staff}
            </span>
          </span>
          {p.refunded > 0 && <Tag tone="info">Возврат {money(p.refunded)}</Tag>}
        </div>
      ))}
      {left > 0 ? (
        <PayForm key={`${left}-${rec.payments.length}`} id={rec._id} left={left} before={beforePay} />
      ) : (
        price > 0 && <Note>Визит оплачен полностью</Note>
      )}
    </section>
  );
}

/** Форма фиксации платежа. Используется в расписании и при погашении долга в карточке пациента. */
export function PayForm({ id, left, before }: { id: Id<"appointments">; left: number; before?: () => Promise<boolean> }) {
  const [amount, setAmount] = useState<number | null>(left);
  const [method, setMethod] = useState<keyof typeof METHOD>("card");
  const pay = useMutation(api.appointments.pay);
  const { current } = useStaff();
  const { busy, run } = useAction();
  const tooMuch = amount !== null && amount > left;
  return (
    <div className="grid gap-3">
      <Field label="Сумма оплаты" hint={tooMuch ? `Больше остатка: ${money(left)}` : undefined}>
        <MoneyInput placeholder="Вся сумма или часть" value={amount} onChange={setAmount} aria-invalid={tooMuch} />
      </Field>
      <Segmented label="Способ оплаты" options={METHOD} value={method} onChange={setMethod} />
      <Actions>
        {current && <p className="min-w-0 text-[12.5px] text-mut">Оплату принимает {current.name}</p>}
        <Btn
          disabled={busy || !amount || tooMuch || !current}
          onClick={async () => {
            if (before && !(await before())) return;
            await run(() => pay({ id, amount: amount!, method, staffId: current!._id }), "Оплата зафиксирована");
          }}
        >
          Зафиксировать оплату
        </Btn>
      </Actions>
    </div>
  );
}
