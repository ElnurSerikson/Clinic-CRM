import type { ReactNode } from "react";

/**
 * Страница пациента и врача. На компьютере и планшете она целиком вписана в экран: слева карточка, справа вкладки,
 * и прокручивается содержимое вкладки, а карточка и сами вкладки остаются на месте.
 * На телефоне всё идёт сверху вниз и прокручивается вместе со страницей.
 */
export function DetailLayout({
  note,
  card,
  tabs,
  tab,
  children,
}: {
  note?: ReactNode;
  card: ReactNode;
  tabs: ReactNode;
  /** Открытая вкладка: при смене содержимое показывается с начала. */
  tab: string;
  children: ReactNode;
}) {
  return (
    // 98px — хедер с отступами сверху и поле страницы снизу.
    <div className="flex flex-col gap-4 side:h-[calc(100dvh-98px)]">
      {note}
      <div className="flex min-h-0 flex-col gap-4 side:flex-1 side:flex-row side:gap-4 xl:gap-5">
        {card}
        <div className="@container flex min-w-0 flex-col gap-4 side:min-h-0 side:flex-1">
          {tabs}
          <div key={tab} data-pane className="no-bar @container relative flex flex-col gap-4 *:flex-none side:min-h-0 side:flex-1 side:overflow-y-auto side:rounded-card">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
