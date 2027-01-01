import { Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAutosave } from "../lib/autosave";
import { useAction } from "../lib/hooks";
import { Drawer } from "../ui/overlay";
import { SaveError, SaveStatus } from "../ui/save-status";
import { Select } from "../ui/select";
import { toast } from "../ui/toast";
import { Actions, Btn, IconBtn, Input, Note } from "../ui/ui";

/** Редактируемый справочник категорий: услуги, доходы и расходы. */
export function CategoriesDrawer<Id extends string>({
  title,
  items,
  usedBy,
  example,
  onSave,
  onRemove,
  onClose,
  children,
}: {
  title: string;
  items: { _id: Id; name: string }[];
  usedBy: string;
  /** Подсказка в поле новой категории. */
  example: string;
  onSave: (name: string, id?: Id) => Promise<unknown>;
  onRemove: (id: Id, moveTo?: Id) => Promise<{ used: number }>;
  onClose: () => void;
  /** Переключатель справочников над списком. */
  children?: ReactNode;
}) {
  const [name, setName] = useState("");
  const [move, setMove] = useState<{ id: Id; used: number; to: Id | "" } | null>(null);
  const { busy, run } = useAction();
  const remove = async (id: Id, to?: Id) => {
    const r = await run(() => onRemove(id, to));
    if (!r) return;
    setMove(r.used ? { id, used: r.used, to: "" } : null);
    // Пустую категорию возвращает то же название. После переноса возвращать нечего: в ней уже ничего нет.
    const name = items.find((c) => c._id === id)?.name;
    if (!r.used && !to && name) toast(`Категория удалена: ${name}`, "ok", { label: "Отменить", onClick: () => void run(() => onSave(name)) });
  };
  return (
    <Drawer title={title} onClose={onClose}>
      {children}
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if ((await run(() => onSave(name))) !== undefined) setName("");
        }}
      >
        <Input aria-label="Новая категория" placeholder={example} value={name} onChange={(e) => setName(e.target.value)} />
        <Btn type="submit" icon={Plus} className="h-[46px]" disabled={busy || !name.trim()}>
          Создать
        </Btn>
      </form>
      <ul className="grid gap-2">
        {items.map((c) => (
          <li key={c._id} className="grid gap-2 rounded-in bg-soft p-2">
            <CategoryName name={c.name} onSave={(name) => onSave(name, c._id)}>
              <IconBtn icon={Trash2} label={`Удалить: ${c.name}`} className="" disabled={busy} onClick={() => remove(c._id)} />
            </CategoryName>
            {move?.id === c._id && (
              <Note tone="info">
                <p>
                  Категория используется, {usedBy}: {move.used}. Куда их перенести?
                </p>
                <div className="mt-2 grid gap-2">
                  <Select aria-label="Новая категория для переноса" className="bg-white" value={move.to} onChange={(e) => setMove({ ...move, to: e.target.value as Id })}>
                    <option value="" disabled>
                      Куда перенести
                    </option>
                    {items
                      .filter((x) => x._id !== c._id)
                      .map((x) => (
                        <option key={x._id} value={x._id}>
                          {x.name}
                        </option>
                      ))}
                  </Select>
                  <Actions>
                    <Btn sm variant="white" onClick={() => setMove(null)}>
                      Отмена
                    </Btn>
                    <Btn sm disabled={busy || !move.to} onClick={() => remove(c._id, move.to as Id)}>
                      Перенести и удалить
                    </Btn>
                  </Actions>
                </div>
              </Note>
            )}
          </li>
        ))}
      </ul>
    </Drawer>
  );
}

/** Название правится прямо в строке. */
function CategoryName({ name, onSave, children }: { name: string; onSave: (name: string) => Promise<unknown>; children: ReactNode }) {
  const auto = useAutosave({ name }, (f) => onSave(f.name.trim()), (f) => (f.name.trim() ? "" : "Укажите название категории"));
  return (
    <>
      <div className="flex items-center gap-1" onBlur={auto.flush}>
        <span className="relative min-w-0 flex-1">
          <Input
            aria-label="Название категории"
            placeholder="Как её назвать"
            className="h-10 bg-white pr-28"
            value={auto.draft.name}
            onChange={(e) => auto.set({ name: e.target.value }, "pause")}
          />
          <SaveStatus auto={auto} className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2" />
        </span>
        {children}
      </div>
      <SaveError auto={auto} />
    </>
  );
}
