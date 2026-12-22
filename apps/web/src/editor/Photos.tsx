import { useState } from "react";
import type { AttachmentView } from "../api.ts";
import { useApp } from "../context.ts";
import { shrinkPicture } from "../images.ts";
import { ErrorNote, Field, Loaded } from "../ui/components.tsx";
import { useAction, useBlobUrl, useResource } from "../ui/hooks.ts";

const MAX_SIDE = 1600;

export function Photos({ quoteId, readOnly }: { quoteId: string; readOnly: boolean }) {
  const { api, t } = useApp();
  const list = useResource(quoteId, () => api.photos(quoteId));
  const { busy, error, run } = useAction();
  const [unreadable, setUnreadable] = useState(false);

  const add = (files: readonly File[]) => {
    run(async () => {
      setUnreadable(false);
      try {
        for (const file of files) {
          let picture: Uint8Array<ArrayBuffer>;
          try {
            picture = await shrinkPicture(file, MAX_SIDE, "image/jpeg");
          } catch {
            setUnreadable(true);
            continue;
          }
          await api.addPhoto(quoteId, crypto.randomUUID(), file.name, picture);
        }
      } finally {
        list.reload();
      }
    });
  };

  return (
    <section className="card">
      <h2>{t.editor.photos}</h2>
      <p className="hint">{t.editor.photosHint}</p>
      <ErrorNote code={error} />
      {unreadable && (
        <p className="notice danger" role="alert">
          {t.editor.photoFailed}
        </p>
      )}
      <Loaded resource={list}>
        {(photos) =>
          photos.length === 0 ? (
            <p className="hint">{t.editor.noPhotos}</p>
          ) : (
            <ul className="photos">
              {photos.map((photo) => (
                <Photo
                  key={photo.id}
                  quoteId={quoteId}
                  photo={photo}
                  onRemove={
                    readOnly
                      ? null
                      : () => {
                          run(async () => {
                            await api.removePhoto(quoteId, photo.id);
                            list.reload();
                          });
                        }
                  }
                />
              ))}
            </ul>
          )
        }
      </Loaded>
      {!readOnly && (
        <Field label={t.editor.addPhotos}>
          {(ids) => (
            <input
              {...ids}
              type="file"
              accept="image/*"
              multiple
              disabled={busy}
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                // Cleared so that choosing the same picture again works.
                event.target.value = "";
                add(files);
              }}
            />
          )}
        </Field>
      )}
    </section>
  );
}

function Photo({ quoteId, photo, onRemove }: { quoteId: string; photo: AttachmentView; onRemove: (() => void) | null }) {
  const { api, t } = useApp();
  const url = useBlobUrl(photo.id, () => api.photo(quoteId, photo.id));
  return (
    <li>
      {url === null ? <span className="placeholder" /> : <img src={url} alt={t.editor.photoAlt(photo.fileName)} />}
      {onRemove !== null && (
        <button type="button" className="quiet" aria-label={t.editor.removePhoto(photo.fileName)} onClick={onRemove}>
          {t.common.remove}
        </button>
      )}
    </li>
  );
}
