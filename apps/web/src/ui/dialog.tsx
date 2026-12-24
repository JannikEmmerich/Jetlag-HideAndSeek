import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import { IconButton } from './controls.tsx';

/**
 * Fenster über der Ansicht. Es ist offen, solange es angezeigt wird. Schließen lässt es
 * sich mit dem Kreuz, mit Esc, mit der Zurück-Geste und mit einem Tipp daneben.
 */
export function Dialog({
  title,
  onClose,
  onBack,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Führt zum vorigen Schritt */
  onBack?: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const closeOutside = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) onClose();
  };

  return (
    <dialog ref={dialog} aria-labelledby={id} onCancel={onClose} onClick={closeOutside}>
      <div className="stack">
        <div className="dialog__head">
          {onBack && <IconButton icon="back" label="Zurück" onClick={onBack} />}
          <h2 id={id}>{title}</h2>
          <IconButton icon="close" label="Schließen" onClick={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  );
}
