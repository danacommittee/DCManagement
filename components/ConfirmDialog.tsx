"use client";

import { useState } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: "danger" | "default";
  /** When set, the confirm button stays off until this exact text is typed. */
  requireText?: string;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  variant = "default",
  requireText,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  if (!open) return null;
  const blocked = !!requireText && typed.trim() !== requireText;

  const isDanger = variant === "danger";

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/50"
        onClick={onCancel}
        aria-hidden="true"
      />
      {/* Dialog */}
      <div
        className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-stone-200 bg-white p-6 shadow-lg dark:border-stone-700 dark:bg-stone-800"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
      >
        <h2 id="confirm-title" className="mb-2 text-lg font-semibold text-stone-900 dark:text-white">
          {title}
        </h2>
        <p id="confirm-message" className="mb-6 text-sm text-stone-600 dark:text-stone-400">
          {message}
        </p>
        {requireText && (
          <label className="mb-6 block text-sm text-stone-600 dark:text-stone-400">
            Type <span className="font-semibold text-stone-900 dark:text-white">{requireText}</span> to confirm
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoFocus
              className="mt-2 min-h-[44px] w-full rounded-lg border border-stone-300 bg-white px-3 text-stone-900 dark:border-stone-600 dark:bg-stone-900 dark:text-white"
            />
          </label>
        )}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              setTyped("");
              onCancel();
            }}
            className="min-h-[44px] rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-700"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => {
              setTyped("");
              onConfirm();
            }}
            disabled={blocked}
            className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 ${
              isDanger
                ? "bg-red-600 hover:bg-red-700"
                : "bg-amber-600 hover:bg-amber-700"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </>
  );
}
