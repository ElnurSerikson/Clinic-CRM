import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useAction } from "../lib/hooks";
import { Drawer } from "../ui/overlay";
import { Select } from "../ui/select";
import { Actions, Btn, IconBtn, Input, Note } from "../ui/ui";

/** Редактируемый справочник категорий: услуги и расходы. */
export function CategoriesDrawer<Id extends string>({
  title,
  items,
  usedBy,
  example,
  onSave,
  onRemove,
  onClose,
}: {
  title: string;
  items: { _id: Id; name: string }[];
  usedBy: string;
  /** Подсказка в поле новой категории. */
  example: string;
  onSave: (name: string, id?: Id) => Promise<unknown>;
  onRemove: (id: Id, moveTo?: Id) => Promise<{ used: number }>;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [edit, setEdit] = useState<{ id: Id; name: string } | null>(null);
  const [move, setMove] = useState<{ id: Id; used: number; to: Id | "" } | null>(null);
  const { busy, run } = useAction();
  const remove = async (id: Id, to?: Id) => {
    const r = await run(() => onRemove(id, to));
    if (!r) return;
    setMove(r.used ? { id, used: r.used, to: "" } : null);
  };
  return (
    <Drawer title={title} onClose={onClose}>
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
          <li key={c._id} className="grid gap-2 rounded-in bg-soft px-4 py-2">
            {edit?.id === c._id ? (
              <Input
                autoFocus
                aria-label="Название категории"
                className="h-10 bg-white"
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={async () => {
                  const name = edit.name.trim();
                  if (name && name !== c.name) await run(() => onSave(name, c._id), "Сохранено");
                  setEdit((x) => (x?.id === c._id ? null : x));
                }}
              />
            ) : (
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1">{c.name}</span>
                <IconBtn icon={Pencil} label={`Переименовать: ${c.name}`} className="" onClick={() => setEdit({ id: c._id, name: c.name })} />
                <IconBtn icon={Trash2} label={`Удалить: ${c.name}`} className="" disabled={busy} onClick={() => remove(c._id)} />
              </div>
            )}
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
