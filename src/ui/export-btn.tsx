import { Download } from "lucide-react";
import { useAction } from "../lib/hooks";
import { Btn } from "./ui";

/** Дата визита или платежа для файла. Время клиники пишем как UTC: в Excel попадает ровно то, что на экране. */
export const stamp = (date: string, minute = 0) => new Date(Date.parse(`${date}T00:00:00Z`) + minute * 60_000);

type Value = string | number | Date | undefined;

/** «Экспорт» в шапке секции: сохраняет её таблицу файлом Excel. Библиотека грузится только по нажатию. */
export function ExportBtn({ name, head, rows }: { name: string; head: string[]; rows: Value[][] }) {
  const { busy, run } = useAction();
  const save = async () => {
    const { default: write } = await import("write-excel-file/browser");
    const width = (i: number) => Math.min(60, Math.max(head[i].length, ...rows.map((r) => (r[i] instanceof Date ? 16 : String(r[i] ?? "").length))) + 2);
    await write(
      [
        head.map((value) => ({ value, fontWeight: "bold" as const })),
        ...rows.map((r) => r.map((v) => (v === undefined || v === "" ? null : v instanceof Date ? { value: v, format: "dd.mm.yyyy hh:mm" } : { value: v }))),
      ],
      { columns: head.map((_, i) => ({ width: width(i) })), stickyRowsCount: 1 },
    ).toFile(`${name.replace(/[\\/:*?"<>|]/g, " ")}.xlsx`);
  };
  return (
    <Btn sm icon={Download} className="max-sm:px-3" disabled={busy || !rows.length} onClick={() => run(save)}>
      Экспорт
    </Btn>
  );
}
