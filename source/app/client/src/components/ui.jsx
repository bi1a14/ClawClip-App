import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

export function Logo({ size = 34, className = '' }) {
  return (
    <span className={`logo-mark ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <rect width="64" height="64" rx="16" fill="currentColor" />
        <path d="M21 22l22 20M43 22L21 42" stroke="#0A0A0D" strokeWidth="6" strokeLinecap="round" />
        <circle cx="17" cy="19" r="5.5" fill="none" stroke="#0A0A0D" strokeWidth="4.5" />
        <circle cx="17" cy="45" r="5.5" fill="none" stroke="#0A0A0D" strokeWidth="4.5" />
      </svg>
    </span>
  );
}

export function Brand({ compact = false, size = 34, onClick }) {
  const inner = (
    <>
      <Logo size={size} />
      {!compact && (
        <span className="brand-text">
          <span className="brand-name">ClawClip</span>
          <span className="brand-tag">Local clipping studio</span>
        </span>
      )}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="brand brand-btn" onClick={onClick} aria-label="ClawClip home">
        {inner}
      </button>
    );
  }
  return <div className="brand">{inner}</div>;
}

export function Spinner({ size = 16, className = '' }) {
  return <Loader2 size={size} className={`spin ${className}`} aria-hidden="true" />;
}

export function Toggle({ checked, onChange, label, disabled = false, title }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      title={title || label}
      disabled={disabled}
      className={`toggle ${checked ? 'is-on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange?.(!checked);
      }}
    >
      <span className="toggle-knob" />
    </button>
  );
}

export function Modal({ children, onClose, size = 'md', className = '', labelledBy, closeOnBackdrop = true }) {
  const panelRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  // Keep focus inside the dialog initially.
  useEffect(() => {
    const t = setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(document.activeElement)) return;
      const first = panel.querySelector('[data-autofocus], input:not([type="hidden"]), textarea, select, button');
      try {
        first?.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }, 40);
    return () => clearTimeout(t);
  }, []);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panelRef}
        className={`modal modal-${size} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

export function ModalClose({ onClick }) {
  return (
    <button type="button" className="icon-btn modal-close" onClick={onClick} aria-label="Close">
      <X size={19} />
    </button>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}) {
  if (!open) return null;
  return (
    <Modal open={open} onClose={busy ? () => {} : onCancel} size="sm" labelledBy="confirm-title">
      <div className="confirm-body">
        <div className={`confirm-icon ${danger ? 'is-danger' : ''}`}>
          <AlertTriangle size={22} />
        </div>
        <h2 id="confirm-title" className="confirm-title">
          {title}
        </h2>
        <p className="confirm-message">{message}</p>
      </div>
      <div className="modal-foot">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
          disabled={busy}
          data-autofocus
        >
          {busy ? <Spinner size={15} /> : null}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

const TOAST_ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
};

export function Toasts({ toasts, onDismiss }) {
  if (!toasts.length) return null;
  return createPortal(
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => {
        const Icon = TOAST_ICONS[t.tone] || Info;
        return (
          <div key={t.id} className={`toast toast-${t.tone || 'info'}`} role="status">
            <Icon size={17} className="toast-icon" />
            <span className="toast-msg">{t.message}</span>
            <button type="button" className="toast-x" onClick={() => onDismiss(t.id)} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
}

export function Field({ label, hint, children, htmlFor, className = '' }) {
  return (
    <label className={`field ${className}`} htmlFor={htmlFor}>
      {label ? (
        <span className="field-label-row">
          <span className="field-label">{label}</span>
          {hint ? <span className="field-hint">{hint}</span> : null}
        </span>
      ) : null}
      {children}
    </label>
  );
}

export function Segmented({ options, value, onChange, ariaLabel, className = '' }) {
  return (
    <div className={`segmented ${className}`} role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="tab"
          aria-selected={value === opt.value}
          className={`segmented-btn ${value === opt.value ? 'is-active' : ''}`}
          onClick={() => onChange?.(opt.value)}
        >
          {opt.icon ? <opt.icon size={15} /> : null}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}
