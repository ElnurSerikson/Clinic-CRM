import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { FolderOpen, HandCoins, Plus, ReceiptText, Wallet } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { addDays, isDate } from "../../convex/lib/schedule";
import { dateShort, dateTime, METHOD, money, OUT_METHOD } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction, useLast, useNow, useStaff } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { Drawer } from "../ui/overlay";
import { Filters, PageHead, SearchBox } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { Area, Btn, Card, Cell, Empty, Field, Info, Input, Loading, MoneyInput, Row, Table, Tabs, Tag } from "../ui/ui";
import { CategoriesDrawer } from "./categories";

const TABS = {
  income: { label: "Доходы", icon: Wallet },
  expenses: { label: "Расходы", icon: ReceiptText },
  salaries: { label: "Зарплаты", icon: HandCoins },
};
type Tab = keyof typeof TABS;
type Range = { from: string; to: string };
type Income = FunctionReturnType<typeof api.finance.income>[number];
type Expense = FunctionReturnType<typeof api.finance.expenses>[number];
type Salary = FunctionReturnType<typeof api.finance.salaries>[number];
type OutMethod = keyof typeof OUT_METHOD;

export function FinancePage() {
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const tab: Tab = raw in TABS ? (raw as Tab) : "income";
  const [range, setRange] = useState<Range>({ from: today.slice(0, 8) + "01", to: today });
  const [action, setAction] = useState<"add" | "categories" | null>(null);
  const change = (p: Partial<Range>) => {
    const next = { ...range, ...p };
    if (isDate(next.from) && isDate(next.to) && next.from <= next.to) setRange(next);
  };
  const props = { range, today, action, onAction: setAction, dates: <Dates range={range} today={today} onChange={change} /> };
  return (
    <>
      <PageHead
        title="Финансы"
        bar={
          <Tabs
            tabs={TABS}
            value={tab}
            onChange={(t) => {
              setAction(null);
              setParams(t === "income" ? {} : { tab: t }, { replace: true });
            }}
          />
        }
      >
        {tab === "expenses" && (
          <Btn variant="white" icon={FolderOpen} onClick={() => setAction("categories")}>
            Категории
          </Btn>
        )}
        {tab !== "income" && (
          <Btn icon={Plus} onClick={() => setAction("add")}>
            {tab === "expenses" ? "Добавить расход" : "Добавить выплату"}
          </Btn>
        )}
      </PageHead>
      {tab === "income" && <IncomeTab {...props} />}
      {tab === "expenses" && <ExpensesTab {...props} />}
      {tab === "salaries" && <SalariesTab {...props} />}
    </>
  );
}

function Dates({ range, today, onChange }: { range: Range; today: string; onChange: (p: Partial<Range>) => void }) {
  const quick: [string, Range][] = [
    ["Сегодня", { from: today, to: today }],
    ["7 дней", { from: addDays(today, -6), to: today }],
    ["Месяц", { from: today.slice(0, 8) + "01", to: today }],
  ];
  const field = { className: "w-[150px] max-md:w-auto max-md:min-w-[130px] max-md:flex-1", inputClassName: "h-[42px] rounded-full bg-white pl-4" };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateInput aria-label="С даты" {...field} value={range.from} max={range.to} onChange={(from) => onChange({ from })} />
      –
      <DateInput aria-label="По дату" {...field} value={range.to} min={range.from} onChange={(to) => onChange({ to })} />
      {quick.map(([label, r]) => (
        <Btn key={label} variant={r.from === range.from && r.to === range.to ? "sec" : "white"} onClick={() => onChange(r)}>
          {label}
        </Btn>
      ))}
    </div>
  );
}

type TabProps = {
  range: Range;
  today: string;
  dates: ReactNode;
  action: "add" | "categories" | null;
  onAction: (a: "add" | "categories" | null) => void;
};
const has = (q: string, ...s: (string | undefined)[]) => s.join(" ").toLowerCase().includes(q.trim().toLowerCase());
const total = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);

const Totals = ({ items }: { items: [string, number][] }) => (
  <dl className="num flex flex-wrap gap-x-8 gap-y-2 px-1">
    {items.map(([k, v]) => (
      <div key={k}>
        <dt className="text-[13px] text-mut">{k}</dt>
        <dd className="text-xl font-medium">{money(v)}</dd>
      </div>
    ))}
  </dl>
);

const NoRows = ({ any, what }: { any: boolean; what: string }) => (
  <Empty title={any ? "Ничего не нашли" : `За этот период ${what} нет`} text={any ? "Измените запрос или фильтры." : "Выберите другой период."} />
);

/* ---------- Доходы ---------- */

const NO_INCOME = { method: "", kind: "" };

function IncomeTab({ range, dates }: TabProps) {
  const rows = useLast(useQuery(api.finance.income, range));
  const [q, setQ] = useState("");
  const [f, setF] = useState(NO_INCOME);
  const [openId, open] = useState<string | null>(null);
  const shown = (rows ?? []).filter(
    (r) => has(q, r.patient, r.doctor, r.service) && (!f.method || r.method === f.method) && (!f.kind || r.kind === f.kind),
  );
  const row = rows?.find((r) => r._id === openId);
  return (
    <>
      {dates}
      <div className="flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Пациент, врач или услуга" />
        <Filters count={Object.values(f).filter(Boolean).length} value={f} initial={NO_INCOME} onApply={setF}>
          {(f, set) => (
            <>
              <Field label="Способ оплаты">
                <Select value={f.method} onChange={(e) => set({ method: e.target.value })}>
                  <option value="">Все</option>
                  <Options of={METHOD} />
                </Select>
              </Field>
              <Field label="Операция">
                <Select value={f.kind} onChange={(e) => set({ kind: e.target.value })}>
                  <option value="">Все</option>
                  <Options of={{ payment: "Оплаты", refund: "Возвраты" }} />
                </Select>
              </Field>
            </>
          )}
        </Filters>
      </div>
      <Totals
        items={[
          ["Оплаты", total(shown.filter((r) => r.kind === "payment"))],
          ["Возвраты", total(shown.filter((r) => r.kind === "refund"))],
          ["Итого поступило", total(shown)],
        ]}
      />
      <Card>
        {!rows ? (
          <Loading rows={8} />
        ) : shown.length ? (
          <Table head={["Дата и время", "Пациент", "Услуга", "Врач", "Способ", ["Сумма", "right"]]} min={900}>
            {shown.map((r) => (
              <Row key={r._id} onClick={() => open(r._id)}>
                <Cell className="num whitespace-nowrap">
                  <button type="button">{dateTime(r.at)}</button>
                </Cell>
                <Cell className="font-medium">{r.patient}</Cell>
                <Cell>{r.service}</Cell>
                <Cell>{r.doctor}</Cell>
                <Cell>{METHOD[r.method]}</Cell>
                <Cell right className={r.kind === "refund" ? "text-red-h" : undefined}>
                  {r.kind === "refund" && "Возврат "}
                  {money(r.amount)}
                </Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <NoRows any={rows.length > 0} what="поступлений" />
        )}
      </Card>
      {row && <IncomeDrawer key={row._id} r={row} onClose={() => open(null)} />}
    </>
  );
}

function IncomeDrawer({ r, onClose }: { r: Income; onClose: () => void }) {
  const rest = r.paymentAmount - r.refunded;
  const [refunding, setRefunding] = useState(false);
  const [amount, setAmount] = useState<number | null>(rest);
  const [reason, setReason] = useState("");
  const refund = useMutation(api.finance.refund);
  const { current } = useStaff();
  const { busy, run } = useAction();
  const isRefund = r.kind === "refund";
  const submit = async () => {
    if (!amount || !current) return;
    const ok = await run(() => refund({ paymentId: r.paymentId, amount, reason, staffId: current._id }), "Возврат оформлен");
    if (ok !== undefined) onClose();
  };
  return (
    <Drawer
      title={isRefund ? "Возврат" : "Оплата"}
      onClose={onClose}
      footer={
        isRefund ? undefined : refunding ? (
          <>
            <Btn variant="soft" onClick={() => setRefunding(false)}>
              Назад
            </Btn>
            <Btn type="submit" form="refund" disabled={busy || !amount || amount > rest}>
              Оформить возврат
            </Btn>
          </>
        ) : (
          <Btn disabled={rest === 0} onClick={() => { setAmount(rest); setRefunding(true); }}>
            {rest === 0 ? "Возвращено полностью" : "Оформить возврат"}
          </Btn>
        )
      }
    >
      <dl className="grid gap-3">
        <Info label={isRefund ? "Дата и время возврата" : "Дата и время оплаты"}>{dateTime(r.at)}</Info>
        <Info label="Пациент">
          <Link to={`/patients/${r.patientId}?tab=finance`} className="underline underline-offset-4">
            {r.patient}
          </Link>
        </Info>
        <Info label="Врач">{r.doctor}</Info>
        <Info label="Услуга">{r.service}</Info>
        <Info label={isRefund ? "Сумма возврата" : "Фактическая сумма оплаты"}>
          <b className="num text-xl font-medium">{money(Math.abs(r.amount))}</b>
        </Info>
        <Info label="Способ оплаты">{METHOD[r.method]}</Info>
        <Info label={isRefund ? "Сотрудник, оформивший возврат" : "Сотрудник, принявший оплату"}>{r.staff}</Info>
        <Info label={isRefund ? "Причина возврата" : "Комментарий"}>{r.comment}</Info>
        {isRefund ? (
          <Info label="Исходный платёж">
            {money(r.paymentAmount)}, {dateTime(r.paidAt)}
          </Info>
        ) : (
          r.refunded > 0 && (
            <div>
              <Tag tone="info">Возвращено {money(r.refunded)}</Tag>
            </div>
          )
        )}
      </dl>
      {refunding && (
        <form
          id="refund"
          className="grid gap-3 rounded-in p-4 shadow-[inset_0_0_0_1px_var(--color-line-2)]"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <h3 className="text-[15px]">Возврат</h3>
          <Field label="Сумма возврата" hint={`Можно вернуть до ${money(rest)}`}>
            <MoneyInput required placeholder="Вся сумма или часть" value={amount} onChange={setAmount} />
          </Field>
          <Field label="Причина возврата">
            <Area required placeholder="Например, пациент отказался от процедуры" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <p className="text-[13px] text-mut">
            CRM только учитывает возврат, деньги нужно вернуть пациенту отдельно. Если услуга оказана, а её стоимость не снижена, сумма
            возврата станет долгом: после возврата измените стоимость визита в записи.
          </p>
        </form>
      )}
    </Drawer>
  );
}

/* ---------- Расходы ---------- */

const NO_EXPENSE = { category: "", method: "" };

function ExpensesTab({ range, today, dates, action, onAction }: TabProps) {
  const rows = useLast(useQuery(api.finance.expenses, range));
  const categories = useQuery(api.finance.categories);
  const saveCategory = useMutation(api.finance.saveCategory);
  const removeCategory = useMutation(api.finance.removeCategory);
  const [q, setQ] = useState("");
  const [f, setF] = useState(NO_EXPENSE);
  const [row, open] = useState<Expense | null>(null);
  const shown = (rows ?? []).filter(
    (r) => has(q, r.title, r.comment) && (!f.category || r.categoryId === f.category) && (!f.method || r.method === f.method),
  );
  return (
    <>
      {dates}
      <div className="flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Наименование расхода" />
        <Filters count={Object.values(f).filter(Boolean).length} value={f} initial={NO_EXPENSE} onApply={setF}>
          {(f, set) => (
            <>
              <Field label="Категория">
                <Select value={f.category} onChange={(e) => set({ category: e.target.value })}>
                  <option value="">Все</option>
                  {categories?.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <MethodFilter value={f.method} onChange={(method) => set({ method })} />
            </>
          )}
        </Filters>
      </div>
      <Totals items={[["Итого расходов", total(shown)]]} />
      <Card>
        {!rows ? (
          <Loading />
        ) : shown.length ? (
          <Table head={["Дата", "Наименование", "Категория", "Способ", ["Сумма", "right"]]}>
            {shown.map((r) => (
              <Row key={r._id} onClick={() => open(r)}>
                <Cell className="whitespace-nowrap">{dateShort(r.date)}</Cell>
                <Cell>
                  <button type="button" className="text-left font-medium">
                    {r.title}
                  </button>
                </Cell>
                <Cell>{r.category}</Cell>
                <Cell>{OUT_METHOD[r.method]}</Cell>
                <Cell right>{money(r.amount)}</Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <NoRows any={rows.length > 0} what="расходов" />
        )}
      </Card>
      {action === "categories" && categories && (
        <CategoriesDrawer
          title="Категории расходов"
          usedBy="расходов"
          example="Например, аренда"
          items={categories}
          onSave={(name, id) => saveCategory({ name, id })}
          onRemove={(id, moveTo) => removeCategory({ id, moveTo })}
          onClose={() => onAction(null)}
        />
      )}
      {(action === "add" || row) && categories && (
        <ExpenseDrawer
          e={row}
          today={today}
          categories={categories}
          onClose={() => {
            open(null);
            onAction(null);
          }}
        />
      )}
    </>
  );
}

const MethodFilter = ({ value, onChange }: { value: string; onChange: (m: string) => void }) => (
  <Field label="Способ оплаты">
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Все</option>
      <Options of={OUT_METHOD} />
    </Select>
  </Field>
);

function AmountAndMethod({ f, set }: { f: { amount: number | null; method: OutMethod }; set: (p: { amount?: number | null; method?: OutMethod }) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Сумма">
        <MoneyInput required placeholder="Например, 50 000" value={f.amount} onChange={(amount) => set({ amount })} />
      </Field>
      <Field label="Способ оплаты">
        <Select value={f.method} onChange={(e) => set({ method: e.target.value as OutMethod })}>
          <Options of={OUT_METHOD} />
        </Select>
      </Field>
    </div>
  );
}

function ExpenseDrawer({ e, today, categories, onClose }: { e: Expense | null; today: string; categories: { _id: Id<"expenseCategories">; name: string }[]; onClose: () => void }) {
  const [initial] = useState(() => ({
    date: e?.date ?? today,
    categoryId: (e?.categoryId ?? "") as Id<"expenseCategories"> | "",
    title: e?.title ?? "",
    amount: e?.amount ?? (null as number | null),
    method: (e?.method ?? "card") as OutMethod,
    comment: e?.comment ?? "",
  }));
  const save = useMutation(api.finance.saveExpense);
  const { busy, run } = useAction();
  const send = (f: typeof initial) => save({ ...f, id: e?._id, categoryId: f.categoryId as Id<"expenseCategories">, amount: f.amount! });
  const auto = useAutosave(initial, e ? send : null, (f) =>
    !f.date ? "Укажите дату" : !f.categoryId ? "Выберите категорию" : !f.title.trim() ? "Укажите наименование расхода" : !f.amount ? "Укажите сумму" : "",
  );
  const { draft: f, set } = auto;
  return (
    <Drawer
      title={e ? "Расход" : "Новый расход"}
      onClose={onClose}
      auto={auto}
      footer={
        e ? undefined : (
          <Btn type="submit" form="expense" disabled={busy}>
            Добавить расход
          </Btn>
        )
      }
    >
      <form
        id="expense"
        className="grid gap-4"
        onSubmit={async (ev) => {
          ev.preventDefault();
          if (e) return void auto.flush();
          if (f.amount && (await run(() => send(f), "Расход добавлен")) !== undefined) onClose();
        }}
      >
        <Field label="Дата">
          <DateInput required value={f.date} onChange={(date) => set({ date })} />
        </Field>
        <Field label="Категория расхода">
          <Select required value={f.categoryId} onChange={(x) => set({ categoryId: x.target.value as Id<"expenseCategories"> })}>
            <option value="" disabled>
              На что потратили
            </option>
            {categories.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Наименование расхода">
          <Input required placeholder="Например, перчатки и маски" value={f.title} onChange={(x) => set({ title: x.target.value }, "pause")} />
        </Field>
        <AmountAndMethod f={f} set={set} />
        <Field label="Комментарий">
          <Area placeholder="Например, поставщик и номер счёта" value={f.comment} onChange={(x) => set({ comment: x.target.value }, "pause")} />
        </Field>
      </form>
    </Drawer>
  );
}

/* ---------- Зарплаты ---------- */

const NO_SALARY = { method: "" };

function SalariesTab({ range, today, dates, action, onAction }: TabProps) {
  const rows = useLast(useQuery(api.finance.salaries, range));
  const [q, setQ] = useState("");
  const [f, setF] = useState(NO_SALARY);
  const [row, open] = useState<Salary | null>(null);
  const shown = (rows ?? []).filter((r) => has(q, r.staff, r.role) && (!f.method || r.method === f.method));
  return (
    <>
      {dates}
      <div className="flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Сотрудник" />
        <Filters count={f.method ? 1 : 0} value={f} initial={NO_SALARY} onApply={setF}>
          {(f, set) => (
            <>
              <MethodFilter value={f.method} onChange={(method) => set({ method })} />
            </>
          )}
        </Filters>
      </div>
      <Totals items={[["Итого выплачено", total(shown)]]} />
      <Card>
        {!rows ? (
          <Loading />
        ) : shown.length ? (
          <Table head={["Дата выплаты", "Сотрудник", "Период", "Способ", ["Сумма", "right"]]}>
            {shown.map((r) => (
              <Row key={r._id} onClick={() => open(r)}>
                <Cell className="whitespace-nowrap">{dateShort(r.date)}</Cell>
                <Cell>
                  <button type="button" className="text-left font-medium">
                    {r.staff}
                  </button>
                  <span className="block text-[12.5px] text-mut">{r.role}</span>
                </Cell>
                <Cell>
                  {dateShort(r.periodFrom)} – {dateShort(r.periodTo)}
                </Cell>
                <Cell>{OUT_METHOD[r.method]}</Cell>
                <Cell right>{money(r.amount)}</Cell>
              </Row>
            ))}
          </Table>
        ) : (
          <NoRows any={rows.length > 0} what="выплат" />
        )}
      </Card>
      {(action === "add" || row) && (
        <SalaryDrawer
          s={row}
          today={today}
          onClose={() => {
            open(null);
            onAction(null);
          }}
        />
      )}
    </>
  );
}

function SalaryDrawer({ s, today, onClose }: { s: Salary | null; today: string; onClose: () => void }) {
  const [initial] = useState(() => ({
    date: s?.date ?? today,
    staffId: (s?.staffId ?? "") as Id<"staff"> | "",
    periodFrom: s?.periodFrom ?? today.slice(0, 8) + "01",
    periodTo: s?.periodTo ?? today,
    amount: s?.amount ?? (null as number | null),
    method: (s?.method ?? "transfer") as OutMethod,
    comment: s?.comment ?? "",
  }));
  const staff = useQuery(api.staff.list);
  const save = useMutation(api.finance.saveSalary);
  const { busy, run } = useAction();
  const send = (f: typeof initial) => save({ ...f, id: s?._id, staffId: f.staffId as Id<"staff">, amount: f.amount! });
  const auto = useAutosave(initial, s ? send : null, (f) =>
    !f.date || !f.periodFrom || !f.periodTo
      ? "Укажите дату"
      : f.periodFrom > f.periodTo
        ? "Период закончился раньше, чем начался"
        : !f.staffId
          ? "Выберите сотрудника"
          : !f.amount
            ? "Укажите сумму"
            : "",
  );
  const { draft: f, set } = auto;
  return (
    <Drawer
      title={s ? "Выплата" : "Новая выплата"}
      onClose={onClose}
      auto={auto}
      footer={
        s ? undefined : (
          <Btn type="submit" form="salary" disabled={busy}>
            Добавить выплату
          </Btn>
        )
      }
    >
      <form
        id="salary"
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (s) return void auto.flush();
          if (f.amount && (await run(() => send(f), "Выплата добавлена")) !== undefined) onClose();
        }}
      >
        <Field label="Дата выплаты">
          <DateInput required value={f.date} onChange={(date) => set({ date })} />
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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Период с">
            <DateInput required value={f.periodFrom} onChange={(periodFrom) => set({ periodFrom })} />
          </Field>
          <Field label="Период по">
            <DateInput required min={f.periodFrom} value={f.periodTo} onChange={(periodTo) => set({ periodTo })} />
          </Field>
        </div>
        <AmountAndMethod f={f} set={set} />
        <Field label="Комментарий">
          <Area placeholder="Например, аванс или премия" value={f.comment} onChange={(e) => set({ comment: e.target.value }, "pause")} />
        </Field>
      </form>
    </Drawer>
  );
}
