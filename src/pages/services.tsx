import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Archive, ArchiveRestore, Ban, CircleCheck, FolderOpen, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { plain } from "../../convex/lib/text";
import { duration, money, plural } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction, useMedia, useQuery } from "../lib/hooks";
import { BulkBar, Check44, Pagination, RowActions, usePageSize, useSelection, type RowAction } from "../ui/list-tools";
import { Drawer } from "../ui/overlay";
import { Picker } from "../ui/picker";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortOption } from "../ui/toolbar";
import { DurationSelect } from "../ui/duration-select";
import { Options, Select } from "../ui/select";
import { toast } from "../ui/toast";
import { Area, Btn, Card, Cell, Empty, Field, Input, Loading, MoneyInput, Row, Table, Tag, Toggle, cx, HUG_TEXT } from "../ui/ui";
import { CategoriesDrawer } from "./categories";

type S = FunctionReturnType<typeof api.services.list>[number];
const CHIPS = { all: "Все услуги", active: "Активные", orphan: "Без специалистов", inactive: "Неактивные" };
const inChip: Record<keyof typeof CHIPS, (s: S) => boolean> = {
  all: () => true,
  active: (s) => s.active,
  orphan: (s) => !s.doctorIds.length,
  inactive: (s) => !s.active,
};
const SORT = {
  name: { label: "По названию, от А до Я", by: (s) => s.name },
  cheap: { label: "Сначала дешевле", by: (s) => s.price },
  costly: { label: "Сначала дороже", by: (s) => s.price, desc: true },
  quick: { label: "Короче по времени", by: (s) => s.duration },
  doctors: { label: "Больше врачей", by: (s) => s.doctorIds.length, desc: true },
} satisfies Record<string, SortOption<S>>;
const SORT0: keyof typeof SORT = "name";
const NONE = { category: "", doctor: "", status: "", online: "", archive: "" };
/** Колонка видна, когда таблице хватает ширины. */
const MID = "hidden @min-[720px]:table-cell";

export function ServicesPage() {
  const rows = useQuery(api.services.list);
  const categories = useQuery(api.services.categories);
  const doctors = useQuery(api.services.doctorOptions);
  const saveCategory = useMutation(api.services.saveCategory);
  const removeCategory = useMutation(api.services.removeCategory);
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<keyof typeof CHIPS>("all");
  const [f, setF] = useState(NONE);
  const [sort, setSort] = useState<keyof typeof SORT>(SORT0);
  const [open, setOpen] = useState<S | "new" | "categories" | null>(null);
  const [at, setAt] = useState({ of: "", page: 1 });
  const [size, setSize] = usePageSize("services");
  const setActive = useMutation(api.services.setActive);
  const setArchived = useMutation(api.services.setArchived);
  const { busy, run } = useAction();
  const cards = !useMedia("(min-width: 768px)");

  const words = plain(q).split(/\s+/);
  const filtered = (rows ?? []).filter(
    (s) =>
      s.archived === !!f.archive &&
      words.every((w) => plain(s.name).includes(w)) &&
      (!f.category || s.categoryId === f.category) &&
      (!f.doctor || s.doctorIds.some((d) => d === f.doctor)) &&
      (!f.status || (f.status === "on") === s.active) &&
      (!f.online || (f.online === "on") === s.online),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), SORT[sort]);
  // Другой поиск, фильтр или порядок — список с первой страницы.
  const of = JSON.stringify([q.trim(), chip, f, sort, size]);
  const page = Math.min(at.of === of ? at.page : 1, Math.max(1, Math.ceil(shown.length / size)));
  const rowsHere = shown.slice((page - 1) * size, page * size);
  const sel = useSelection(
    shown.map((s) => s._id),
    rowsHere.map((s) => s._id),
  );
  const chosen = shown.filter((s) => sel.has(s._id));

  /** Вопроса нет: ошибку отменяют кнопкой в сообщении. */
  const turn = async (list: S[], active: boolean) => {
    const done = await run(() => setActive({ ids: list.map((s) => s._id), active }));
    if (!done?.length) return;
    const word = active ? "Включен" : "Выключен";
    const what =
      done.length === 1
        ? `${word}а услуга: ${list.find((s) => s._id === done[0])!.name}`
        : `${word}о: ${plural(done.length, "услуга", "услуги", "услуг")}`;
    toast(what, "ok", { label: "Отменить", onClick: () => void run(() => setActive({ ids: done, active: !active })) });
  };
  const move = async (list: S[], archived: boolean) => {
    const done = await run(() => setArchived({ ids: list.map((s) => s._id), archived }));
    if (!done?.length) return;
    // Иначе в архиве эти услуги откроются уже выбранными.
    sel.drop(done);
    const what = done.length === 1 ? list.find((s) => s._id === done[0])!.name : plural(done.length, "услуга", "услуги", "услуг");
    toast(`${archived ? "В архиве" : "Возвращено из архива"}: ${what}`, "ok", {
      label: "Отменить",
      onClick: () => void run(() => setArchived({ ids: done, archived: !archived })),
    });
  };
  const actions = (s: S): RowAction[] => [
    { label: "Изменить", icon: Pencil, onClick: () => setOpen(s) },
    s.active
      ? { label: "Выключить", icon: Ban, disabled: s.archived, onClick: () => turn([s], false) }
      : { label: "Включить", icon: CircleCheck, disabled: s.archived, onClick: () => turn([s], true) },
    s.archived
      ? { label: "Вернуть из архива", icon: ArchiveRestore, onClick: () => move([s], false) }
      : { label: "В архив", icon: Archive, onClick: () => move([s], true) },
  ];
  const check = (s: S) => <Check44 label={`Выбрать: ${s.name}`} checked={sel.has(s._id)} onChange={(on, shift) => sel.toggle(s._id, on, shift)} />;

  return (
    <>
      <PageHead
        title="Услуги"
        bar={
          <>
            <SearchBox value={q} onChange={setQ} placeholder="Название услуги" />
            <Filters count={Object.values(f).filter(Boolean).length} value={f} initial={NONE} onApply={setF}>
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
                  <Field label="Врач">
                    <Select value={f.doctor} onChange={(e) => set({ doctor: e.target.value })}>
                      <option value="">Все</option>
                      {doctors?.map((d) => (
                        <option key={d._id} value={d._id}>
                          {d.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Статус">
                    <Select value={f.status} onChange={(e) => set({ status: e.target.value })}>
                      <option value="">Все</option>
                      <Options of={{ on: "Активные", off: "Неактивные" }} />
                    </Select>
                  </Field>
                  <Field label="Онлайн-бронирование">
                    <Select value={f.online} onChange={(e) => set({ online: e.target.value })}>
                      <option value="">Все</option>
                      <Options of={{ on: "Доступно", off: "Недоступно" }} />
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
        <Btn variant="white" icon={FolderOpen} onClick={() => setOpen("categories")}>
          Категории
        </Btn>
        <Btn icon={Plus} onClick={() => setOpen("new")}>
          Добавить услугу
        </Btn>
      </PageHead>
      <Chips
        options={CHIPS}
        value={chip}
        onChange={setChip}
        counts={
          rows && {
            all: filtered.length,
            active: filtered.filter(inChip.active).length,
            orphan: filtered.filter(inChip.orphan).length,
            inactive: filtered.filter(inChip.inactive).length,
          }
        }
      />
      <Card>
        {!rows ? (
          <Loading rows={8} />
        ) : shown.length ? (
          <>
            {cards ? (
              <ul className="grid grid-cols-1 gap-2">
                {rowsHere.map((s) => (
                  // Тот же каркас, что у карточки пациента: сверху место под две строки названия, снизу две строки данных, высота у всех одна.
                  <li
                    key={s._id}
                    onClick={() => setOpen(s)}
                    className={cx("cursor-pointer rounded-in pt-2 pb-3 transition", sel.has(s._id) ? "bg-hov" : "bg-soft")}
                  >
                    <div className="flex items-center pr-1.5">
                      {check(s)}
                      <button type="button" className="min-w-0 flex-1 text-left leading-snug font-medium">
                        <span className="line-clamp-2">{s.name}</span>
                      </button>
                      <RowActions menu name={s.name} actions={actions(s)} />
                    </div>
                    <dl className="num mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 px-[13px] text-[13px] whitespace-nowrap text-mut">
                      <dt className="sr-only">Категория</dt>
                      <dd className="truncate">{s.category}</dd>
                      <dt className="sr-only">Стоимость</dt>
                      <dd className="text-right">{money(s.price)}</dd>
                      <dt className="sr-only">Время и врачи</dt>
                      <dd>{duration(s.duration)} · {s.doctorIds.length ? plural(s.doctorIds.length, "врач", "врача", "врачей") : "врачей нет"}</dd>
                      <dt className="sr-only">Статус</dt>
                      <dd className="text-right">{s.active ? "Активна" : "Неактивна"}</dd>
                    </dl>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="@container">
                <Table
                  min={0}
                  hug={880}
                  tail
                  lead={<Check44 label="Выбрать все на странице" checked={sel.page.checked} some={sel.page.some} onChange={sel.page.toggle} className="h-7" />}
                  head={[["Услуга", "left", "pl-1"], "Категория", "Стоимость", "Время", ["Врачей", "left", MID]]}
                >
                  {rowsHere.map((s) => (
                    <Row key={s._id} on={sel.has(s._id)} onClick={() => setOpen(s)}>
                      <Cell className="w-px p-0">{check(s)}</Cell>
                      <Cell className="h-[60px] py-1 pl-1">
                        <span className="flex flex-wrap items-center gap-x-2 leading-snug @min-[880px]:flex-nowrap">
                          <button type="button" className={cx("text-left font-medium @min-[880px]:flex-none", HUG_TEXT)}>
                            {s.name}
                          </button>
                          {!s.active && <Tag tone="ok">Неактивна</Tag>}
                        </span>
                      </Cell>
                      <Cell>{s.category}</Cell>
                      <Cell className="num whitespace-nowrap">{money(s.price)}</Cell>
                      <Cell className="whitespace-nowrap">{duration(s.duration)}</Cell>
                      <Cell className={cx("num", MID)}>{s.doctorIds.length}</Cell>
                      <Cell tail className="w-px py-1 pr-2 pl-0">
                        <RowActions name={s.name} actions={actions(s)} />
                      </Cell>
                    </Row>
                  ))}
                </Table>
              </div>
            )}
            <Pagination page={page} size={size} total={shown.length} onPage={(n) => setAt({ of, page: n })} onSize={setSize} />
          </>
        ) : rows.length ? (
          <Empty title={f.archive && !rows.some((s) => s.archived) ? "В архиве ничего нет" : "Ничего не нашли"}>
            <Btn
              variant="soft"
              onClick={() => {
                setQ("");
                setChip("all");
                setF(NONE);
              }}
            >
              Сбросить всё
            </Btn>
          </Empty>
        ) : (
          <Empty title="Услуг нет" />
        )}
      </Card>
      <BulkBar count={sel.picked.length} total={shown.length} all="Выбрать все" onAll={sel.everything} onClear={sel.clear}>
        {!f.archive && chosen.some((s) => !s.active) && (
          <Btn sm variant="white" icon={CircleCheck} disabled={busy} onClick={() => turn(chosen, true)}>
            Включить
          </Btn>
        )}
        {!f.archive && chosen.some((s) => s.active) && (
          <Btn sm variant="white" icon={Ban} disabled={busy} onClick={() => turn(chosen, false)}>
            Выключить
          </Btn>
        )}
        <Btn sm variant="white" icon={f.archive ? ArchiveRestore : Archive} disabled={busy} onClick={() => move(chosen, !f.archive)}>
          {f.archive ? "Вернуть" : "В архив"}
        </Btn>
      </BulkBar>
      {open === "categories" && categories && (
        <CategoriesDrawer
          title="Категории услуг"
          usedBy="услуг"
          example="Например, УЗИ"
          items={categories}
          onSave={(name, id) => saveCategory({ name, id })}
          onRemove={(id, moveTo) => removeCategory({ id, moveTo })}
          onClose={() => setOpen(null)}
        />
      )}
      {open && open !== "categories" && categories && doctors && (
        <ServiceDrawer s={open === "new" ? null : open} categories={categories} doctors={doctors} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

function ServiceDrawer({
  s,
  categories,
  doctors,
  onClose,
}: {
  s: S | null;
  categories: { _id: Id<"serviceCategories">; name: string }[];
  doctors: FunctionReturnType<typeof api.services.doctorOptions>;
  onClose: () => void;
}) {
  const [initial] = useState(() => ({
    name: s?.name ?? "",
    categoryId: (s?.categoryId ?? "") as Id<"serviceCategories"> | "",
    price: s?.price ?? (null as number | null),
    duration: s?.duration ?? 30,
    doctorIds: s?.doctorIds ?? [],
    description: s?.description ?? "",
    active: s?.active ?? true,
    online: s?.online ?? false,
  }));
  const save = useMutation(api.services.save);
  const { busy, run } = useAction();
  const send = (f: typeof initial) => save({ ...f, id: s?._id, categoryId: f.categoryId as Id<"serviceCategories">, price: f.price! });
  const auto = useAutosave(initial, s ? send : null, (f) =>
    !f.name.trim() ? "Укажите название услуги" : !f.categoryId ? "Выберите категорию" : f.price === null ? "Укажите стоимость" : "",
  );
  const { draft: f, set } = auto;
  return (
    <Drawer
      title={s ? "Услуга" : "Новая услуга"}
      onClose={onClose}
      auto={auto}
      footer={
        s ? undefined : (
          <>
            <Btn variant="soft" onClick={onClose}>
              Отмена
            </Btn>
            <Btn type="submit" form="service" disabled={busy}>
              Добавить услугу
            </Btn>
          </>
        )
      }
    >
      <form
        id="service"
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (s) return void auto.flush();
          if (await run(() => send(f), "Услуга добавлена")) onClose();
        }}
      >
        <Field label="Название услуги">
          <Input required placeholder="Например, приём терапевта" value={f.name} onChange={(e) => set({ name: e.target.value }, "pause")} />
        </Field>
        <Field label="Описание">
          <Area placeholder="Что входит в услугу и как к ней подготовиться" value={f.description} onChange={(e) => set({ description: e.target.value }, "pause")} />
        </Field>
        <Field label="Категория" hint={categories.length ? undefined : "Сначала создайте категорию кнопкой «Категории»"}>
          <Select required value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value as Id<"serviceCategories"> })}>
            <option value="" disabled>
              К какому направлению относится
            </option>
            {categories.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Стоимость">
            <MoneyInput required placeholder="Например, 15 000" value={f.price} onChange={(price) => set({ price }, "blur")} />
          </Field>
          <Field label="Продолжительность, мин">
            <DurationSelect value={f.duration} onChange={(duration) => set({ duration })} />
          </Field>
        </div>
        <div className="grid gap-1.5">
          <span className="text-[13px] text-tx2">Врачи, оказывающие услугу · {f.doctorIds.length}</span>
          <Picker
            placeholder="Имя или специализация"
            items={doctors.map((d) => ({ id: d._id, label: d.name, note: d.active ? d.specialization : "Неактивен" }))}
            selected={f.doctorIds}
            onToggle={(id, on) => set({ doctorIds: on ? [...f.doctorIds, id] : f.doctorIds.filter((x) => x !== id) })}
          />
        </div>
        <Toggle label="Услуга активна" hint="Доступна для новых записей" checked={f.active} onChange={(active) => set({ active })} />
        <Toggle label="Онлайн-бронирование" hint="Пациент может записаться сам через сайт" checked={f.online} onChange={(online) => set({ online })} />
      </form>
    </Drawer>
  );
}
