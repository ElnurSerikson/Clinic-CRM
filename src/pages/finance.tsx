import { useMutation, useQuery } from "convex/react";
import { Archive, ArchiveRestore, FolderOpen, Pencil, Plus, Repeat } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { api } from "../../convex/_generated/api";
import { addDays } from "../../convex/lib/schedule";
import { plain } from "../../convex/lib/text";
import { dateShort, METHOD, money, plural, SALARY } from "../lib/format";
import { useAction, useLast, useMedia, useNow } from "../lib/hooks";
import { DateInput } from "../ui/date-picker";
import { BulkBar, Check44, Pagination, RowActions, usePageSize, useSelection, type RowAction } from "../ui/list-tools";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortOption } from "../ui/toolbar";
import { Options, Select } from "../ui/select";
import { toast } from "../ui/toast";
import { Btn, Card, Cell, Empty, Field, Loading, Row, Table, Segmented, Tag, cx } from "../ui/ui";
import { CategoriesDrawer } from "./categories";
import {
  EditRefund,
  EditTransaction,
  NewTransaction,
  SERVICES,
  type Expense,
  type ExpenseCategory,
  type Income,
  type IncomeCategory,
  type Kind,
  type OtherIncome,
  type Salary,
} from "./finance-forms";

type Chip = "all" | Kind;
const CHIPS: Record<Chip, string> = { all: "Все", income: "Доходы", expenses: "Расходы", salaries: "Зарплаты" };

const PERIODS = { month: "Последний месяц", today: "Сегодня", week: "Последние 7 дней", quarter: "Последние 3 месяца", year: "Последний год", own: "Свои даты" };
const NONE = { period: "month" as keyof typeof PERIODS, from: "", to: "", method: "", operation: "", category: "", type: "", archive: "" };
type Filter = typeof NONE;
/** Поля, которые есть не во всех списках: при переходе к другому списку сбрасываются. */
const OWN = { operation: "", category: "", type: "" };

/** Та же дата n месяцев назад: 31 марта минус месяц — последний день февраля. */
function monthsBack(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 - n, Math.min(d, last))).toISOString().slice(0, 10);
}
function rangeOf({ period, from, to }: Filter, today: string) {
  const back = (n: number) => ({ from: addDays(monthsBack(today, n), 1), to: today });
  if (period === "today") return { from: today, to: today };
  if (period === "week") return { from: addDays(today, -6), to: today };
  if (period === "quarter") return back(3);
  if (period === "year") return back(12);
  if (period === "month") return back(1);
  // Одну из своих дат можно не указывать, порядок дат не важен.
  const [a, b] = [from || "2000-01-01", to || today];
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

type Operation = Income | Expense | Salary;
/** Чем операция называется в списке: у оплаты визита это пациент. */
const nameOf = (r: Operation) => ("patient" in r && r.patient ? r.patient : "sourceId" in r ? r.service : "title" in r ? r.title : "staff" in r ? r.staff : "—");
const SORT = {
  fresh: { label: "Сначала новые", by: (r) => r.at, desc: true },
  old: { label: "Сначала старые", by: (r) => r.at },
  big: { label: "Сначала больше сумма", by: (r) => Math.abs(r.amount), desc: true },
  small: { label: "Сначала меньше сумма", by: (r) => Math.abs(r.amount) },
  name: { label: "По алфавиту, от А до Я", by: (r) => nameOf(r) },
} satisfies Record<string, SortOption<Operation>>;
const SORT0: keyof typeof SORT = "fresh";

export function FinancePage() {
  const { date: today } = useNow();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab") ?? "";
  const kind: Chip = raw in CHIPS ? (raw as Chip) : "all";
  const [q, setQ] = useState("");
  const [f, setF] = useState<Filter>(NONE);
  const [sort, setSort] = useState<keyof typeof SORT>(SORT0);
  const [action, setAction] = useState<"add" | "categories" | null>(null);
  const [row, setRow] = useState<Operation | null>(null);
  const close = () => setAction(null);

  const range = rangeOf(f, today);
  const count = [f.period !== NONE.period, f.method, f.operation, f.category, f.type, f.archive].filter(Boolean).length;
  const income = useLast(useQuery(api.finance.income, range));
  const expenses = useLast(useQuery(api.finance.expenses, range));
  const salaries = useLast(useQuery(api.finance.salaries, range));
  const categories = useQuery(api.finance.categories);
  const incomeCategories = useQuery(api.finance.incomeCategories);

  const words = plain(q).split(/\s+/);
  /** Поиск и фильтры, общие для всех списков. */
  const pick = <R extends Operation>(rows: R[] | undefined, text: (r: R) => (string | undefined)[]) =>
    (rows ?? []).filter((r) => {
      const t = plain(text(r).join(" "));
      return r.archived === !!f.archive && words.every((w) => t.includes(w)) && (!f.method || r.method === f.method);
    });
  const base = {
    income: pick(income, (r) => (r.kind === "other" ? [r.patient, r.service, r.title, r.category, r.comment] : [r.patient, r.doctor, r.service])),
    expenses: pick(expenses, (r) => [r.title, r.category, r.comment]),
    salaries: pick(salaries, (r) => [r.staff, r.role]),
  };
  /** Свои фильтры есть только у списка на экране: у соседних число на чипсе — то, что откроется по нажатию. */
  const found: Record<Chip, Operation[]> = {
    all: [...base.income, ...base.expenses, ...base.salaries],
    income: base.income.filter(
      (r) =>
        (!f.operation || (f.operation === "refund") === (r.kind === "refund")) &&
        (!f.category || kind !== "income" || (r.categoryId || SERVICES) === f.category),
    ),
    expenses: base.expenses.filter((r) => !f.category || kind !== "expenses" || r.categoryId === f.category),
    salaries: base.salaries.filter((r) => !f.type || r.type === f.type),
  };
  const loaded = income && expenses && salaries;
  const rows: Record<Chip, Operation[] | undefined> = { all: loaded && [...income, ...expenses, ...salaries], income, expenses, salaries };
  const go = (k: Chip) => {
    setF((x) => ({ ...x, ...OWN }));
    setParams(k === "all" ? {} : { tab: k }, { replace: true });
  };
  const reset = () => {
    setQ("");
    setF(NONE);
  };
  return (
    <>
      <PageHead
        title="Финансы"
        bar={
          <>
            <SearchBox
              value={q}
              onChange={setQ}
              placeholder={{ all: "Имя, услуга или наименование", income: "Пациент, услуга или наименование", expenses: "Наименование расхода", salaries: "Сотрудник" }[kind]}
            />
            <Filters
              count={count}
              value={f}
              initial={NONE}
              onApply={setF}
            >
              {(f, set) => (
                <>
                  <Field label="Период">
                    <Select
                      value={f.period}
                      onChange={(e) => {
                        const period = e.target.value as Filter["period"];
                        // Свои даты начинаются с того периода, что был выбран.
                        set({ period, ...(period === "own" ? rangeOf(f, today) : { from: "", to: "" }) });
                      }}
                    >
                      <Options of={PERIODS} />
                    </Select>
                  </Field>
                  {f.period === "own" && (
                    <>
                      <Field label="С даты">
                        <DateInput value={f.from} onChange={(from) => set({ from })} />
                      </Field>
                      <Field label="По дату">
                        <DateInput value={f.to} onChange={(to) => set({ to })} />
                      </Field>
                    </>
                  )}
                  {kind === "income" && (
                    <Field label="Тип">
                      <Select value={f.operation} onChange={(e) => set({ operation: e.target.value })}>
                        <option value="">Все</option>
                        <Options of={{ payment: "Поступления", refund: "Возвраты" }} />
                      </Select>
                    </Field>
                  )}
                  {(kind === "income" || kind === "expenses") && (
                    <Field label="Категория">
                      <Select value={f.category} onChange={(e) => set({ category: e.target.value })}>
                        <option value="">Все</option>
                        {kind === "income" && <option value={SERVICES}>Оплата услуг</option>}
                        {(kind === "income" ? incomeCategories : categories)?.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {kind === "salaries" && (
                    <Field label="Тип выплаты">
                      <Select value={f.type} onChange={(e) => set({ type: e.target.value })}>
                        <option value="">Все</option>
                        <Options of={SALARY} />
                      </Select>
                    </Field>
                  )}
                  <Field label="Способ оплаты">
                    <Select value={f.method} onChange={(e) => set({ method: e.target.value })}>
                      <option value="">Все</option>
                      <Options of={METHOD} />
                    </Select>
                  </Field>
                  <Field label="Архив">
                    <Select value={f.archive} onChange={(e) => set({ archive: e.target.value })}>
                      <option value="">Без архива</option>
                      <Options of={{ yes: "Только архив" }} />
                    </Select>
                  </Field>
                </>
              )}
            </Filters>
            <Sort options={SORT} value={sort} initial={SORT0} onApply={setSort} />
          </>
        }
      >
        <Btn variant="white" icon={FolderOpen} onClick={() => setAction("categories")}>
          Категории
        </Btn>
        <Btn icon={Plus} onClick={() => setAction("add")}>
          Новая транзакция
        </Btn>
      </PageHead>
      <Chips
        options={CHIPS}
        value={kind}
        onChange={go}
        counts={{
          all: loaded && found.all.length,
          income: income && found.income.length,
          expenses: expenses && found.expenses.length,
          salaries: salaries && found.salaries.length,
        }}
      />
      <Register
        key={kind}
        chip={kind}
        rows={rows[kind]}
        found={sortBy(found[kind], SORT[sort])}
        of={[q.trim(), f, sort]}
        archive={!!f.archive}
        clean={!q.trim() && !count}
        onReset={reset}
        onOpen={setRow}
      />
      {row && categories && incomeCategories && (
        <OperationDrawer
          key={row._id}
          // Оплату показываем свежую: после возврата меняется остаток. Правку держим открытой, даже если дата ушла из периода.
          r={income?.find((x) => x._id === row._id) ?? row}
          find={(id) => income?.find((x) => x._id === id)}
          today={today}
          expenseCategories={categories}
          incomeCategories={incomeCategories}
          onClose={() => setRow(null)}
        />
      )}
      {action === "categories" && categories && incomeCategories && (
        <FinanceCategories initial={kind === "all" || kind === "income" ? "income" : "expenses"} income={incomeCategories} expenses={categories} onClose={close} />
      )}
      {action === "add" && categories && incomeCategories && (
        <NewTransaction
          initial={kind === "all" ? "income" : kind}
          period={range}
          today={today}
          expenseCategories={categories}
          incomeCategories={incomeCategories}
          onClose={close}
          onAdded={(k) => kind !== "all" && k !== kind && go(k)}
        />
      )}
    </>
  );
}

/** Справочники доходов и расходов в одном дровере, открывается на том, чей список на экране. */
function FinanceCategories({ initial, income, expenses, onClose }: { initial: "income" | "expenses"; income: IncomeCategory[]; expenses: ExpenseCategory[]; onClose: () => void }) {
  const [of, setOf] = useState(initial);
  const save = useMutation(api.finance.saveCategory);
  const remove = useMutation(api.finance.removeCategory);
  const saveIncome = useMutation(api.finance.saveIncomeCategory);
  const removeIncome = useMutation(api.finance.removeIncomeCategory);
  const tabs = <Segmented label="Категории чего" options={{ income: "Доходы", expenses: "Расходы" }} value={of} onChange={setOf} />;
  return of === "income" ? (
    <CategoriesDrawer
      title="Категории"
      usedBy="доходов"
      example="Например, аренда кабинета"
      items={income}
      onSave={(name, id) => saveIncome({ name, id })}
      onRemove={(id, moveTo) => removeIncome({ id, moveTo })}
      onClose={onClose}
    >
      {tabs}
    </CategoriesDrawer>
  ) : (
    <CategoriesDrawer
      title="Категории"
      usedBy="расходов"
      example="Например, аренда"
      items={expenses}
      onSave={(name, id) => save({ name, id })}
      onRemove={(id, moveTo) => remove({ id, moveTo })}
      onClose={onClose}
    >
      {tabs}
    </CategoriesDrawer>
  );
}

/* ---------- Колонки ---------- */

/** Второстепенные колонки: видны, когда таблице хватает ширины. */
const MID = "hidden @min-[800px]:table-cell";
const LATE = "hidden @min-[1000px]:table-cell";
/** Где тесно, имя и услуга идут в две строки, не больше: высота строк одинаковая. */
const TEXT = "line-clamp-2 @min-[1200px]:w-max @min-[1200px]:max-w-[300px] @min-[1200px]:whitespace-normal";

const isPayment = (r: Operation): r is Exclude<Income, OtherIncome> => "kind" in r && r.kind !== "other";
const isSalary = (r: Operation): r is Salary => "staffId" in r && "periodFrom" in r;
const isExpense = (r: Operation): r is Expense => !("kind" in r) && "title" in r;
const isIncome = (r: Operation): r is Income => "kind" in r;
/** Время оплаты смотрят в дровере: в колонке у всех операций просто дата. */
const dayOf = (r: Operation) => dateShort(r.date);
const typeOf = (r: Operation) => (isSalary(r) ? "Зарплата" : isExpense(r) ? "Расход" : r.kind === "refund" ? "Возврат" : "Доход");
/** За что деньги: услуга, категория или тип выплаты. */
const reasonOf = (r: Operation) => (isSalary(r) ? SALARY[r.type] : isPayment(r) ? r.service : ("patient" in r && (r.service || (r.patient && r.title))) || r.category);

/** В общей ленте у суммы стоит знак. Возврат красный везде. */
function Sum({ r, sign }: { r: Operation; sign?: boolean }) {
  if (isIncome(r)) return <span className={cx(r.kind === "refund" && "text-red-h")}>{sign && r.amount > 0 && "+"}{money(r.amount)}</span>;
  return <>{money(sign ? -r.amount : r.amount)}</>;
}

type Column = { head: string; cell: (r: Operation) => ReactNode; className?: string; /** Длинный текст: переносится на вторую строку. */ text?: boolean };
/** Начало у всех списков одно: дата, способ, сумма. Так же стоит история платежей пациента. */
const lead = (sign?: boolean): Column[] => [
  { head: "Дата", cell: dayOf },
  { head: "Способ", cell: (r) => <Tag tone="ok">{METHOD[r.method]}</Tag>, className: MID },
  { head: "Сумма", cell: (r) => <Sum r={r} sign={sign} /> },
];
const nameColumn = (head: string): Column => ({ head, cell: nameOf, text: true, className: "font-medium" });
const LISTS: Record<Chip, { columns: Column[]; /** «Расходов» — для пустого списка. */ what: string }> = {
  all: {
    what: "Транзакций",
    columns: [
      ...lead(true),
      { head: "Тип", cell: typeOf, className: LATE },
      nameColumn("От кого / кому"),
      { head: "За что", cell: reasonOf, text: true },
    ],
  },
  income: {
    what: "Поступлений",
    columns: [
      ...lead(),
      nameColumn("Источник"),
      { head: "За что", cell: reasonOf, text: true },
      { head: "Врач", cell: (r) => (isPayment(r) && r.doctor) || "—", text: true, className: LATE },
    ],
  },
  expenses: {
    what: "Расходов",
    columns: [...lead(), nameColumn("Наименование"), { head: "Категория", cell: reasonOf, text: true }],
  },
  salaries: {
    what: "Выплат",
    columns: [
      ...lead(),
      nameColumn("Сотрудник"),
      { head: "Тип", cell: reasonOf },
      {
        head: "Период",
        text: true,
        className: "hidden @min-[720px]:table-cell",
        cell: (r) =>
          isSalary(r) && (
            <>
              <span className="whitespace-nowrap">{dateShort(r.periodFrom)} –</span> <span className="whitespace-nowrap">{dateShort(r.periodTo)}</span>
            </>
          ),
      },
      { head: "Должность", cell: (r) => isSalary(r) && r.role, className: LATE },
    ],
  },
};

/**
 * Список операций, один на все чипсы: галочки, действия строки и пачкой, страницы, карточки на телефоне.
 * Изменить можно всё. Повторить оплату визита нельзя: она всегда за конкретный визит.
 */
const manual = (r: Operation) => !isPayment(r);

function Register({
  chip,
  rows,
  found,
  of,
  archive,
  clean,
  onReset,
  onOpen,
}: {
  chip: Chip;
  /** Всё за период; undefined — ещё грузится. */
  rows: Operation[] | undefined;
  /** Что осталось после поиска и фильтров, уже по порядку. */
  found: Operation[];
  /** Поиск, фильтры и порядок: изменились — список с первой страницы. */
  of: unknown[];
  archive: boolean;
  /** Ни поиска, ни фильтров. */
  clean: boolean;
  onReset: () => void;
  onOpen: (r: Operation) => void;
}) {
  const { columns, what } = LISTS[chip];
  const setArchived = useMutation(api.finance.setArchived);
  const repeat = useMutation(api.finance.repeat);
  const undoRepeat = useMutation(api.finance.undoRepeat);
  const { busy, run } = useAction();
  const cards = !useMedia("(min-width: 768px)");
  const [at, setAt] = useState({ of: "", page: 1 });
  const [size, setSize] = usePageSize("finance");
  const key = JSON.stringify([of, size]);
  const page = Math.min(at.of === key ? at.page : 1, Math.max(1, Math.ceil(found.length / size)));
  const here = found.slice((page - 1) * size, page * size);
  const sel = useSelection<string>(
    found.map((r) => r._id),
    here.map((r) => r._id),
  );
  const chosen = found.filter((r) => sel.has(r._id));

  const count = (list: Operation[], n: number) => (n === 1 && list.length === 1 ? nameOf(list[0]) : plural(n, "транзакция", "транзакции", "транзакций"));
  /** Вопросов нет: ошибку отменяют кнопкой в сообщении. */
  const move = async (list: Operation[], archived: boolean) => {
    const done = await run(() => setArchived({ ids: list.map((r) => r._id), archived }));
    if (!done?.length) return;
    sel.drop(done);
    toast(`${archived ? "В архиве" : "Возвращено из архива"}: ${count(list, done.length)}`, "ok", {
      label: "Отменить",
      onClick: () => void run(() => setArchived({ ids: done, archived: !archived })),
    });
  };
  const again = async (list: Operation[]) => {
    const made = await run(() => repeat({ ids: list.map((r) => r._id as OtherIncome["_id"] | Expense["_id"] | Salary["_id"]) }));
    if (!made?.length) return;
    sel.drop(list.map((r) => r._id));
    toast(`Повторено сегодняшним числом: ${count(list, made.length)}`, "ok", { label: "Отменить", onClick: () => void run(() => undoRepeat({ ids: made })) });
  };
  const actions = (r: Operation): RowAction[] => [
    { label: "Изменить", icon: Pencil, onClick: () => onOpen(r) },
    { label: "Повторить", icon: Repeat, disabled: busy || r.archived || !manual(r), onClick: () => again([r]) },
    r.archived
      ? { label: "Вернуть из архива", icon: ArchiveRestore, onClick: () => move([r], false) }
      : { label: "В архив", icon: Archive, onClick: () => move([r], true) },
  ];
  const check = (r: Operation) => <Check44 label={`Выбрать: ${nameOf(r)}`} checked={sel.has(r._id)} onChange={(on, shift) => sel.toggle(r._id, on, shift)} />;

  return (
    <>
      <Card>
        {!rows ? (
          <Loading rows={8} />
        ) : found.length ? (
          <>
            {cards ? (
              <ul className="grid grid-cols-1 gap-2">
                {here.map((r) => {
                  return (
                    // Тот же каркас, что у карточек услуг и пациентов: высота у всех одна.
                    <li key={r._id} onClick={() => onOpen(r)} className={cx("cursor-pointer rounded-in pt-2 pb-3 transition", sel.has(r._id) ? "bg-hov" : "bg-soft")}>
                      <div className="flex items-center pr-1.5">
                        {check(r)}
                        <button type="button" className="min-w-0 flex-1 text-left leading-snug font-medium">
                          <span className="line-clamp-2">{nameOf(r)}</span>
                        </button>
                        <RowActions menu name={nameOf(r)} actions={actions(r)} />
                      </div>
                      <div className="num mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-[13px] text-[13px] whitespace-nowrap text-mut">
                        <span className="truncate">{reasonOf(r)}</span>
                        <span className="text-right"><Sum r={r} sign={chip === "all"} /></span>
                        <span className="truncate">{chip === "all" ? `${dayOf(r)} · ${typeOf(r)}` : dayOf(r)}</span>
                        <span className="text-right">{METHOD[r.method]}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="@container">
                <Table
                  min={0}
                  hug={1200}
                  tail
                  tight
                  lead={<Check44 label="Выбрать все на странице" checked={sel.page.checked} some={sel.page.some} onChange={sel.page.toggle} className="h-7" />}
                  head={columns.map(({ head, className }, i) => [head, "left", cx(i === 0 && "pl-1", className)])}
                >
                  {here.map((r) => (
                    <Row key={r._id} on={sel.has(r._id)} onClick={() => onOpen(r)}>
                      <Cell className="w-px p-0">{check(r)}</Cell>
                      {columns.map(({ head, cell, className, text }, i) => (
                        <Cell key={head} className={cx("h-[60px] py-1", i === 0 && "pl-1", !text && "num whitespace-nowrap", className)}>
                          {i === 0 ? <button type="button">{cell(r)}</button> : text ? <span className={cx(TEXT, cell === nameOf && "min-w-[146px]")}>{cell(r)}</span> : cell(r)}
                        </Cell>
                      ))}
                      <Cell tail className="w-px py-1 pr-2 pl-0">
                        <RowActions name={nameOf(r)} actions={actions(r)} />
                      </Cell>
                    </Row>
                  ))}
                </Table>
              </div>
            )}
            <Pagination page={page} size={size} total={found.length} onPage={(n) => setAt({ of: key, page: n })} onSize={setSize} />
          </>
        ) : clean ? (
          <Empty title={`${what} за последний месяц нет`} />
        ) : (
          <Empty title={archive && !rows.some((r) => r.archived) ? "В архиве ничего нет" : "Ничего не нашли"}>
            <Btn variant="soft" onClick={onReset}>
              Сбросить всё
            </Btn>
          </Empty>
        )}
      </Card>
      <BulkBar count={sel.picked.length} total={found.length} all="Выбрать все" onAll={sel.everything} onClear={sel.clear}>
        {!archive && (
          <Btn sm variant="white" icon={Repeat} disabled={busy || !chosen.every(manual)} onClick={() => again(chosen)}>
            Повторить
          </Btn>
        )}
        <Btn sm variant="white" icon={archive ? ArchiveRestore : Archive} disabled={busy} onClick={() => move(chosen, !archive)}>
          {archive ? "Вернуть" : "В архив"}
        </Btn>
      </BulkBar>
    </>
  );
}

/* ---------- Дровер транзакции ---------- */

function OperationDrawer({ r, ...rest }: Omit<ComponentProps<typeof EditTransaction>, "r" | "kind"> & { r: Operation }) {
  if (isPayment(r) && r.kind === "refund") return <EditRefund r={r} today={rest.today} onClose={rest.onClose} />;
  return <EditTransaction r={r} kind={isSalary(r) ? "salaries" : isExpense(r) ? "expenses" : "income"} {...rest} />;
}
