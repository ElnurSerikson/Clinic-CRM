import { ConvexError } from "convex/values";
import { Camera, Move, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Id } from "../../convex/_generated/dataModel";
import { useAction, useUpload } from "../lib/hooks";
import { cropPhoto, loadPhoto, startCrop, wholePhoto, type LoadedPhoto, type PhotoCrop } from "../lib/photo";
import { PhotoCropDialog } from "../ui/photo-crop";
import { toast } from "../ui/toast";
import { Avatar, cx } from "../ui/ui";

/** На компьютере и планшете круг занимает всё место, которое ему оставила карточка (cqmin), а значки держатся на его краю. */
const SIZE = "side:size-[100cqmin] side:text-[20cqmin] size-[120px] text-[26px] @min-[740px]:size-[156px] @min-[740px]:text-[32px]";
const BADGE =
  "absolute bottom-[calc(14.6%-16px)] grid size-8 cursor-pointer place-items-center rounded-full transition @min-[740px]:size-9 " +
  "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy";

/**
 * Фото в карточке. Новый снимок сначала открывается в окне с рамкой и уходит на сервер только по «Сохранить».
 * Нажатие на само фото снова открывает рамку там, где её оставили.
 */
export function PersonPhoto({
  name,
  src,
  source,
  crop,
  onSave,
  onRemove,
}: {
  name: string;
  src: string | null;
  /** Снимок целиком: скачивается, только когда двигают рамку. */
  source: string | null;
  crop?: PhotoCrop;
  onSave: (x: { photoId: Id<"_storage">; sourceId?: Id<"_storage">; crop: PhotoCrop }) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
}) {
  const upload = useUpload();
  const { busy: removing, run } = useAction();
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ photo: LoadedPhoto; crop: PhotoCrop; isNew: boolean } | null>(null);
  const busy = opening || saving || removing;

  async function open(read: () => Promise<Blob>, isNew: boolean) {
    setOpening(true);
    try {
      const photo = await loadPhoto(await read());
      setError(null);
      setEdit({ photo, crop: (!isNew && crop) || startCrop(photo), isNew });
    } catch {
      toast(isNew ? "Не получилось открыть фото. Выберите JPG, PNG или WebP" : "Не удалось открыть фото. Попробуйте ещё раз", "bad");
    } finally {
      setOpening(false);
    }
  }

  function close() {
    if (!edit) return;
    URL.revokeObjectURL(edit.photo.url);
    setEdit(null);
  }

  async function save(next: PhotoCrop) {
    if (!edit) return;
    setSaving(true);
    setError(null);
    try {
      const [photoId, sourceId] = await Promise.all([
        cropPhoto(edit.photo, next).then(upload),
        edit.isNew ? wholePhoto(edit.photo).then(upload) : undefined,
      ]);
      await onSave({ photoId, sourceId, crop: next });
      close();
    } catch (e) {
      setError(e instanceof ConvexError ? String(e.data) : "Не удалось сохранить фото. Попробуйте ещё раз");
    } finally {
      setSaving(false);
    }
  }

  const face = <Avatar name={name} src={src} size={SIZE} />;
  const label = src ? "Заменить фото" : "Загрузить фото";
  return (
    <div className={cx("relative side:mx-auto side:size-[100cqmin]", busy && "pointer-events-none")} aria-busy={busy}>
      {src && source ? (
        <button
          type="button"
          title="Изменить положение"
          aria-label="Изменить положение фото"
          disabled={busy}
          onClick={() =>
            open(async () => {
              const r = await fetch(source);
              if (!r.ok) throw new Error("download");
              return r.blob();
            }, false)
          }
          className="group relative block rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
        >
          {face}
          <span className="absolute inset-0 grid place-items-center rounded-full bg-navy/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            <Move className="size-[22px]" />
          </span>
        </button>
      ) : (
        face
      )}
      {src && (
        <button
          type="button"
          title="Удалить фото"
          aria-label="Удалить фото"
          disabled={busy}
          onClick={() => run(onRemove)}
          className={cx(BADGE, "left-[calc(14.6%-16px)] bg-white text-navy shadow-[inset_0_0_0_1px_var(--color-line-2)] hover:text-red-h")}
        >
          <Trash2 className="size-[15px]" />
        </button>
      )}
      <label title={label} className={cx(BADGE, "right-[calc(14.6%-16px)] bg-navy text-white hover:bg-navy-h")}>
        <Camera className="size-[15px] @min-[740px]:size-[17px]" />
        <input
          type="file"
          accept="image/*"
          aria-label={label}
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) open(async () => f, true);
          }}
        />
      </label>
      {edit && <PhotoCropDialog photo={edit.photo} initial={edit.crop} error={error} saving={saving} onSave={save} onClose={() => !saving && close()} />}
    </div>
  );
}
