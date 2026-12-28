"use client";

import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  createAlertDialogController,
} from "@ui-sdk/react/alert-dialog";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

export {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  createAlertDialogController,
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  tone = "danger",
  pending = false,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  pending?: boolean;
  onConfirm: () => void | Promise<void>;
  children?: ReactNode;
}) {
  return (
    <AlertDialog
      dismissible={!pending}
      onOpenChange={(nextOpen) => onOpenChange(nextOpen)}
      open={open}
    >
      <AlertDialogBackdrop className="console-overlay-backdrop" />
      <AlertDialogContent className="console-dialog-content">
        <div>
          <AlertDialogTitle className="console-dialog-title">{title}</AlertDialogTitle>
          {description ? (
            <AlertDialogDescription className="console-dialog-desc">
              {description}
            </AlertDialogDescription>
          ) : null}
        </div>
        {children}
        <div className="console-dialog-footer">
          <AlertDialogClose className="console-btn" data-variant="secondary" disabled={pending}>
            {cancelLabel}
          </AlertDialogClose>
          <button
            className="console-btn"
            data-variant={tone}
            disabled={pending}
            onClick={() => {
              void onConfirm();
            }}
            type="button"
          >
            {pending ? <Loader2 className="spin" size={15} /> : null}
            {confirmLabel}
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
