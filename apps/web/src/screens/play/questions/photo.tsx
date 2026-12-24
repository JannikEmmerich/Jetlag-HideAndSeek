import { useEffect, useState, type ChangeEvent } from 'react';
import { api, messageOf } from '../../../lib/api.ts';
import { shrinkPhoto } from '../../../lib/photo.ts';
import { useAction } from '../../../lib/use-async.ts';
import { Loading, Notice } from '../../../ui/controls.tsx';
import { usePlay } from '../play.tsx';

/** Foto vom Server. Es gibt es nur mit dem persönlichen Schlüssel, nicht über eine Adresse. */
export function Photo({ id, alt }: { id: string; alt: string }) {
  const { accessKey } = usePlay();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    let created: string | undefined;
    api.photo(id, accessKey).then(
      (photo) => {
        if (current) setUrl((created = URL.createObjectURL(photo)));
      },
      (failure: unknown) => current && setError(messageOf(failure)),
    );
    return () => {
      current = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [id, accessKey]);
  if (error) return <Notice kind="error">{error}</Notice>;
  return url ? <img className="photo" src={url} alt={alt} /> : <Loading label="Foto wird geladen" />;
}

/** Foto aufnehmen oder aussuchen. Verkleinert wird es schon auf dem Handy. */
export function PhotoInput({
  value,
  onChange,
  optional = false,
}: {
  /** Data-URL */
  value: string | null;
  onChange: (photo: string) => void;
  /** Es geht auch ohne. Dann drängt sich der Knopf nicht auf. */
  optional?: boolean;
}) {
  const { busy, error, run, setError } = useAction();
  const take = ({ target }: ChangeEvent<HTMLInputElement>) => {
    const file = target.files?.[0];
    // Dasselbe Foto noch einmal auszusuchen soll wieder etwas auslösen.
    target.value = '';
    if (!file) return;
    void run(async () => {
      const photo = await shrinkPhoto(file).catch(() => null);
      if (photo) onChange(photo);
      else setError('Dieses Foto kann der Browser nicht öffnen. Nimm am besten ein neues auf.');
    });
  };
  return (
    <>
      {value && <img className="photo" src={value} alt="Dein Foto" />}
      {busy && <Loading label="Foto wird verkleinert" />}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions">
        {/* Ohne `capture` bietet Android nur die Galerie an, mit `capture` nur die Kamera. */}
        <label className={value || optional ? 'button' : 'button button--main'}>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="visually-hidden"
            onChange={take}
          />
          {value ? 'Neu aufnehmen' : 'Foto aufnehmen'}
        </label>
        <label className="button">
          <input type="file" accept="image/*" className="visually-hidden" onChange={take} />
          Aus der Galerie
        </label>
      </div>
    </>
  );
}
