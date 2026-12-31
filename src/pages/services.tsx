import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { FolderOpen, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { duration, money } from "../lib/format";
import { useAutosave } from "../lib/autosave";
import { useAction } from "../lib/hooks";
import { Drawer } from "../ui/overlay";
import { Picker } from "../ui/picker";
import { Chips, Filters, PageHead, SearchBox, Sort, sortBy, type SortOption } from "../ui/toolbar";
import { DurationSelect } from "../ui/duration-select";
import { Options, Select } from "../ui/select";
import { Area, Btn, Card, Cell, Empty, Field, Input, Loading, MoneyInput, Row, Table, Tag, Toggle } from "../ui/ui";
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
const NONE = { category: "", doctor: "", status: "", online: "" };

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

  const filtered = (rows ?? []).filter(
    (s) =>
      s.name.toLowerCase().includes(q.trim().toLowerCase()) &&
      (!f.category || s.categoryId === f.category) &&
      (!f.doctor || s.doctorIds.some((d) => d === f.doctor)) &&
      (!f.status || (f.status === "on") === s.active) &&
      (!f.online || (f.online === "on") === s.online),
  );
  const shown = sortBy(filtered.filter(inChip[chip]), SORT[sort]);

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
          <Table head={["Услуга", "Категория", ["Стоимость", "right"], "Время", ["Врачей", "right"]]}>
            {shown.map((s) => (
              <Row key={s._id} onClick={() => setOpen(s)}>
                <Cell>
                  <button type="button" className="mr-2 min-h-8 text-left font-medium">
                    {s.name}
                  </button>
                  {!s.active && <Tag>Неактивна</Tag>}
                </Cell>
                <Cell>{s.category}</Cell>
                <Cell right>{money(s.price)}</Cell>
                <Cell className="whitespace-nowrap">{duration(s.duration)}</Cell>
                <Cell right>{s.doctorIds.length}</Cell>
              </Row>
            ))}
          </Table>
        ) : rows.length ? (
          <Empty title="Услуг не нашли" text="Измените запрос или сбросьте фильтры.">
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
          <Empty title="Каталог пуст" text="Создайте категорию и добавьте первую услугу." />
        )}
      </Card>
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
          <Btn type="submit" form="service" disabled={busy}>
            Создать услугу
          </Btn>
        )
      }
    >
      <form
        id="service"
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (s) return void auto.flush();
          if (await run(() => send(f), "Услуга создана")) onClose();
        }}
      >
        <Field label="Название услуги">
          <Input required placeholder="Например, приём терапевта" value={f.name} onChange={(e) => set({ name: e.target.value }, "pause")} />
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
        <Field label="Описание">
          <Area placeholder="Что входит в услугу и как к ней подготовиться" value={f.description} onChange={(e) => set({ description: e.target.value }, "pause")} />
        </Field>
        <Toggle label="Услуга активна" hint="Доступна для новых записей" checked={f.active} onChange={(active) => set({ active })} />
        <Toggle label="Онлайн-бронирование" hint="Пациент может записаться сам через сайт" checked={f.online} onChange={(online) => set({ online })} />
      </form>
    </Drawer>
  );
}
