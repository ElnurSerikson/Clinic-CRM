import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Всплывающее окно у поля: календарь, список, часы. Лежит в верхнем слое браузера (popover),
 * поэтому его не обрезают дроверы и панели с прокруткой. Закрывается по Esc и нажатию мимо.
 */
export function useFloating({
  pop,
  anchor,
  box = anchor,
  back,
  onClose,
  fit,
}: {
  pop: RefObject<HTMLElement | null>;
  anchor: RefObject<HTMLElement | null>;
  /** Нажатия внутри этого блока окно не закрывают. По умолчанию — сам якорь. */
  box?: RefObject<HTMLElement | null>;
  /** Куда вернуть фокус после Esc. */
  back: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** Ширина как у поля (но не уже 120 px), а высота не больше этой и не больше свободного места. */
  fit?: number;
}) {
  useLayoutEffect(() => {
    const el = pop.current!;
    el.showPopover();
    const place = (e?: Event) => {
      if (e?.target === el) return; // прокрутка внутри самого окна
      const a = anchor.current!.getBoundingClientRect();
      if (fit) {
        // Не уже 120 px: время с галочкой стоит в одну строку, даже когда система всегда показывает полосу прокрутки.
        el.style.width = `${Math.max(a.width, 120)}px`;
        el.style.maxHeight = `${Math.min(fit, Math.max(innerHeight - a.bottom, a.top) - 16)}px`;
      }
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const below = a.bottom + 8;
      const top = below + h <= innerHeight - 8 ? below : a.top - 8 - h >= 8 ? a.top - 8 - h : Math.max(8, innerHeight - 8 - h);
      el.style.top = `${top}px`;
      el.style.left = `${Math.max(8, Math.min(a.left, innerWidth - 8 - w))}px`;
    };
    place();
    // Список при вводе становится короче или длиннее: держим его у поля.
    const size = new ResizeObserver(() => place());
    size.observe(el);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      size.disconnect();
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [pop, anchor, fit]);

  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    // Подпись поля тоже своя: иначе нажатие на неё закроет окно и тут же откроет снова.
    const own = box.current!.closest("label") ?? box.current!;
    const outside = (e: Event) => !own.contains(e.target as Node) && close.current();
    // Перехватываем Esc раньше дровера: первое нажатие закрывает только это окно.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
      back.current?.focus({ preventScroll: true });
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", key, true);
    };
  }, [box, back]);
}
