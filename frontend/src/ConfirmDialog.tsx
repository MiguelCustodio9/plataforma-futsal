type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  eyebrow?: string;
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({
  open, title, message, confirmLabel = "Confirmar", eyebrow = "CONFIRMAÇÃO DE AÇÃO",
  busy = false, error = "", onCancel, onConfirm,
}: ConfirmDialogProps) {
  if (!open) return null;
  return <div className="modal-backdrop confirm-dialog-backdrop" role="presentation">
    <section className="staff-modal roster-confirm-modal platform-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="platform-confirm-title" aria-describedby="platform-confirm-message">
      <div className="modal-heading">
        <div><span className="eyebrow">{eyebrow}</span><h2 id="platform-confirm-title">{title}</h2></div>
        <button type="button" className="icon-button" onClick={onCancel} disabled={busy} aria-label="Fechar">×</button>
      </div>
      <p id="platform-confirm-message">{message}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Cancelar</button>
        <button type="button" className="danger-button" onClick={onConfirm} disabled={busy}>{busy ? "A processar…" : confirmLabel}</button>
      </div>
    </section>
  </div>;
}
