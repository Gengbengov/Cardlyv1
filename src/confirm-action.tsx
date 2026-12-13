import { useId, useRef, useState } from 'react';
import { Icon } from './components';
import { message } from './data';

type Confirmation = {
  label: string;
  title: string;
  detail: string;
  confirm: string;
  pending: string;
  onConfirm: () => Promise<void>;
  showTrash?: boolean;
  disabled?: boolean;
};

export function ConfirmAction({ label, title, detail, confirm, pending, onConfirm, showTrash, disabled }: Confirmation) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const description = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    if (busy || disabled) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      dialog.current?.close();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="button delete-trigger" disabled={disabled} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>
      {showTrash && <Icon name="trash" />} {label}
    </button>
    <dialog className="confirmation" aria-labelledby={heading} aria-describedby={description}
      ref={dialog} onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => setError('')}>
      <h2 id={heading}>{title}</h2>
      <p id={description}>{detail}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => dialog.current?.close()}>Отмена</button>
        <button type="button" className="button danger" disabled={busy || disabled} onClick={run}>{busy ? pending : confirm}</button>
      </div>
    </dialog>
  </>;
}
