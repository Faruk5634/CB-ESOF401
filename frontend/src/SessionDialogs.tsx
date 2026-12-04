import { useEffect } from 'react'
import './SessionDialogs.css'

export type WorkspaceConfirmDialogProps = {
  titleId: string
  eyebrow: string
  title: string
  description: string
  details?: { label: string; value: string }[]
  confirmLabel: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
  busy?: boolean
  mascot?: 'guide' | 'signout' | 'expired'
  bubble?: string
  onConfirm: () => void
  onCancel?: () => void
}

/** Shared ClassBridge confirmation dialog used across workspaces with consistent mascot card, typography, and classic pressed buttons. */
export function WorkspaceConfirmDialog({
  titleId,
  eyebrow,
  title,
  description,
  details,
  confirmLabel,
  cancelLabel,
  tone = 'primary',
  busy = false,
  mascot = 'guide',
  bubble,
  onConfirm,
  onCancel,
}: WorkspaceConfirmDialogProps) {
  useEffect(() => {
    if (!onCancel) return
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', dismissOnEscape)
    return () => document.removeEventListener('keydown', dismissOnEscape)
  }, [busy, onCancel])

  const rest = mascot === 'signout'
    ? '/images/beaver-signout-cutout.png'
    : mascot === 'expired'
      ? '/images/beaver-session-expired.png'
      : '/images/beaver-guide-cutout.png'
  const hover = mascot === 'guide' ? '/images/beaver-guide-wave.png' : null
  const descriptionId = `${titleId}-description`

  return (
    <div
      className="cb-session-dialog-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (onCancel && event.currentTarget === event.target && !busy) onCancel()
      }}
    >
      <section className="cb-session-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
        <aside className="cb-session-dialog-guide" aria-label="ClassBridge mascot">
          <p className="cb-session-dialog-eyebrow">CLASSBRIDGE GUIDE</p>
          <div className="cb-session-dialog-mascot">
            <img className={hover ? 'cb-pose-rest' : 'cb-pose-static'} src={rest} alt="" />
            {hover && <img className="cb-pose-hover" src={hover} alt="" aria-hidden="true" />}
          </div>
          {bubble && <span className="cb-session-dialog-bubble">{bubble}</span>}
        </aside>
        <div className="cb-session-dialog-copy">
          {onCancel && (
            <button
              className="cb-session-dialog-close"
              type="button"
              onClick={onCancel}
              disabled={busy}
              aria-label="Close confirmation"
            >
              ×
            </button>
          )}
          <p className="cb-session-dialog-eyebrow">{eyebrow}</p>
          <h2 id={titleId}>{title}</h2>
          <p id={descriptionId}>{description}</p>
          {details && details.length > 0 && (
            <dl className="cb-session-dialog-details">
              {details.map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <footer className="cb-session-dialog-actions">
            {onCancel && (
              <button
                className="cb-dialog-button-secondary"
                type="button"
                onClick={onCancel}
                disabled={busy}
                autoFocus
              >
                {cancelLabel ?? 'Cancel'}
              </button>
            )}
            <button
              className={tone === 'danger' ? 'cb-dialog-button-danger' : 'cb-dialog-button-primary'}
              type="button"
              onClick={onConfirm}
              disabled={busy}
              autoFocus={!onCancel}
            >
              {confirmLabel}
            </button>
          </footer>
        </div>
      </section>
    </div>
  )
}

export function SignOutConfirmDialog({
  titleId = 'cb-signout-title',
  name,
  description = 'You can sign back in to your school workspace whenever you’re ready.',
  onCancel,
  onConfirm,
}: {
  titleId?: string
  name?: string
  description?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <WorkspaceConfirmDialog
      titleId={titleId}
      eyebrow="BEFORE YOU HEAD OUT"
      title={name ? `Ready to leave, ${name}?` : 'Ready to leave?'}
      description={description}
      confirmLabel="Sign out"
      cancelLabel="Stay here"
      tone="danger"
      mascot="signout"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

export function SessionExpiredDialog({
  titleId = 'cb-session-expired-title',
  description = 'Your session ended automatically for security. Sign in again to continue to your school workspace.',
  onConfirm,
}: {
  titleId?: string
  description?: string
  onConfirm: () => void
}) {
  return (
    <WorkspaceConfirmDialog
      titleId={titleId}
      eyebrow="A QUICK PAUSE"
      title="Your session has expired"
      description={description}
      confirmLabel="Back to sign in"
      tone="primary"
      mascot="expired"
      onConfirm={onConfirm}
    />
  )
}
