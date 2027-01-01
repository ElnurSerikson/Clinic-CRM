import type { Autosave } from "../lib/autosave";
import { cx } from "./ui";

/** Состояние сохранения в шапке карточки или дровера. В покое ничего не показывает. */
export const SaveStatus = ({ auto, className }: { auto: Autosave; className?: string }) => (
  <span role="status" className={cx("flex-none text-[13px] text-mut", className)}>
    {auto.status === "saving" ? "Сохраняем…" : auto.status === "saved" ? "Сохранено" : ""}
  </span>
);

/** Почему правка не сохранилась. Её можно исправить или вернуть как было. */
export const SaveError = ({ auto, className }: { auto: Autosave; className?: string }) =>
  auto.status === "error" && (
    <div role="alert" className={cx("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-in bg-red-t px-4 py-2.5 text-[13.5px] text-red-h", className)}>
      <span className="min-w-0 flex-[1_1_170px]">Не сохранено. {auto.error}</span>
      <button type="button" onClick={auto.reset} className="flex-none font-medium underline underline-offset-4">
        Вернуть как было
      </button>
    </div>
  );
