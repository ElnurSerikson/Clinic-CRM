import { useState, type ReactNode } from "react";
import type { Autosave } from "../lib/autosave";
import { SIDE, useMedia } from "../lib/hooks";
import { SaveError, SaveStatus } from "../ui/save-status";
import { cx } from "../ui/ui";

type Section = {
  /** Для экранного диктора: на экране секции без заголовков, поля говорят сами за себя. */
  label: string;
  fields: ReactNode;
};

/**
 * Карточка пациента и врача. На компьютере и планшете это одна колонка слева высотой с сайд-бар: фото, под ним все поля по одному,
 * секции разделены линией. Лишнюю высоту забирает круг фото, от 80px до ширины полей; дальше пусто под последним полем.
 * Если экран низкий, карточка прокручивается сама. На телефоне карточка такая же, только
 * по высоте содержимого; где хватает ширины, фото стоит слева, а поля идут в два столбца.
 * Режима просмотра нет: поля открыты всегда, правка сохраняется сама.
 */
export function PersonCard({
  name,
  photo,
  auto,
  sections,
}: {
  name: string;
  photo: ReactNode;
  auto: Autosave;
  sections: [Section, Section];
}) {
  // Сохранение на всех одно, а статус и ошибку показываем в той секции, где правят.
  const [at, setAt] = useState(0);
  const wide = useMedia(SIDE);
  return (
    <div className="no-bar @container relative rounded-card bg-white p-5 side:flex side:w-[240px] side:xl:w-[320px] side:flex-none side:flex-col side:gap-4 side:overflow-y-auto" onBlur={auto.flush}>
      {/* ФИО уже стоит в полях, отдельный заголовок нужен только экранному диктору. */}
      <h1 className="sr-only">{name}</h1>
      {wide && <div className="@container-size max-h-[200px] xl:max-h-[280px] flex-[1_0_80px]">{photo}</div>}
      <div className="flex flex-none flex-col gap-4">
        {sections.map(({ label, fields }, i) => (
          <div key={label} role="group" aria-label={label} className={cx("relative grid min-w-0", i > 0 && "border-t border-line pt-4")} onFocus={() => setAt(i)}>
            {/* Статус стоит в свободном месте: рядом с подписью поля. */}
            {at === i && <SaveStatus auto={auto} className={cx("absolute right-0 text-xs", i > 0 ? "top-[17px]" : "top-0")} />}
            <div className="flex flex-col gap-4 @min-[560px]:flex-row @min-[560px]:items-center @min-[560px]:gap-5">
              {i === 0 && !wide && <div className="flex-none self-center">{photo}</div>}
              <div className="grid min-w-0 flex-1 gap-2 @min-[560px]:grid-cols-2">{fields}</div>
            </div>
            {at === i && <SaveError auto={auto} className="mt-4" />}
          </div>
        ))}
      </div>
    </div>
  );
}
