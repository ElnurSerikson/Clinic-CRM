import { ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { clampCrop, MAX_ZOOM, type LoadedPhoto, type PhotoCrop } from "../lib/photo";
import { Dialog } from "./overlay";
import { Btn } from "./ui";

/** Отступ круга от краёв окна с фото. */
const GAP = 16;
const STEP = 10;
const MOVES: Record<string, Point> = {
  ArrowLeft: { x: -STEP, y: 0 },
  ArrowRight: { x: STEP, y: 0 },
  ArrowUp: { x: 0, y: -STEP },
  ArrowDown: { x: 0, y: STEP },
};

type Point = { x: number; y: number };

/**
 * Окно с фото под круглой рамкой: двигается мышкой, пальцем или стрелками,
 * масштаб меняется ползунком, колёсиком или двумя пальцами.
 */
export function PhotoCropDialog({
  photo,
  initial,
  error,
  saving,
  onSave,
  onClose,
}: {
  photo: LoadedPhoto;
  initial: PhotoCrop;
  error: string | null;
  saving: boolean;
  onSave: (crop: PhotoCrop) => void;
  onClose: () => void;
}) {
  const [crop, setCrop] = useState(() => clampCrop(photo, initial));
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());

  const frame = Math.max(0, Math.min(stage.width, stage.height) - GAP * 2);
  // Экранных пикселей в одном пикселе фото при масштабе 1.
  const base = frame / Math.min(photo.width, photo.height);

  useEffect(() => {
    const el = ref.current!;
    const measure = () => setStage({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  /** Сдвигает фото на (dx, dy) и меняет масштаб так, чтобы точка at (от центра рамки) осталась на месте. */
  const transform = useCallback(
    (dx: number, dy: number, factor = 1, at: Point = { x: 0, y: 0 }) => {
      if (!base || saving) return;
      setCrop((c) => {
        const zoom = Math.min(MAX_ZOOM, Math.max(1, c.zoom * factor));
        const before = base * c.zoom;
        const after = base * zoom;
        return clampCrop(photo, {
          x: c.x + ((at.x - dx) / before - at.x / after) / photo.width,
          y: c.y + ((at.y - dy) / before - at.y / after) / photo.height,
          zoom,
        });
      });
    },
    [base, saving, photo],
  );

  const fromCenter = (p: Point): Point => {
    const box = ref.current!.getBoundingClientRect();
    return { x: p.x - box.left - box.width / 2, y: p.y - box.top - box.height / 2 };
  };

  // Свой слушатель: колёсико в React пассивное, и страница прокручивалась бы.
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      // Щипок на тачпаде приходит колёсиком с ctrl и мелким шагом.
      transform(0, 0, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.002)), fromCenter({ x: e.clientX, y: e.clientY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [transform]);

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, next);
    if (!other) return transform(next.x - prev.x, next.y - prev.y);
    // Два пальца: середина двигает фото, расстояние между ними — масштаб.
    const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
    transform(
      (next.x - prev.x) / 2,
      (next.y - prev.y) / 2,
      distance(next) / distance(prev),
      fromCenter({ x: (next.x + other.x) / 2, y: (next.y + other.y) / 2 }),
    );
  };
  const onEnd = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = MOVES[e.key];
    if (move) transform(move.x, move.y);
    else if (e.key === "+" || e.key === "=") transform(0, 0, 1.1);
    else if (e.key === "-") transform(0, 0, 1 / 1.1);
    else return;
    e.preventDefault();
  };

  const scale = base * crop.zoom;
  return (
    <Dialog
      title="Фото"
      onClose={onClose}
      footer={
        <>
          <Btn variant="soft" disabled={saving} onClick={onClose}>
            Отмена
          </Btn>
          <Btn disabled={saving} onClick={() => onSave(crop)}>
            {saving ? "Сохраняем…" : "Сохранить"}
          </Btn>
        </>
      }
    >
      <div
        ref={ref}
        tabIndex={0}
        role="group"
        aria-label="Фото: двигайте стрелками, масштаб — плюс и минус"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onLostPointerCapture={onEnd}
        onKeyDown={onKey}
        className="relative h-[min(320px,45dvh)] w-full cursor-grab touch-none overflow-hidden rounded-in bg-soft select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy active:cursor-grabbing"
      >
        {frame > 0 && (
          <>
            <img
              src={photo.url}
              alt=""
              draggable={false}
              className="pointer-events-none absolute top-0 left-0 max-w-none origin-top-left"
              style={{
                width: photo.width * scale,
                height: photo.height * scale,
                transform: `translate(${stage.width / 2 - crop.x * photo.width * scale}px, ${stage.height / 2 - crop.y * photo.height * scale}px)`,
              }}
            />
            <div
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_9999px_rgb(26_42_66/.6)]"
              style={{ width: frame, height: frame }}
            />
          </>
        )}
      </div>
      <div className="flex items-center gap-3 text-sec">
        <ZoomOut aria-hidden className="size-[18px] flex-none" />
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={crop.zoom}
          disabled={saving}
          aria-label="Масштаб"
          onChange={(e) => {
            const zoom = Number(e.target.value);
            setCrop((c) => clampCrop(photo, { ...c, zoom }));
          }}
          className="h-6 w-full cursor-pointer accent-navy"
        />
        <ZoomIn aria-hidden className="size-[18px] flex-none" />
      </div>
      {error && (
        <p role="alert" className="rounded-in bg-red-t px-4 py-2.5 text-[13.5px] text-red-h">
          {error}
        </p>
      )}
    </Dialog>
  );
}
