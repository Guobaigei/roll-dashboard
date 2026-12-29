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
import { type ReactNode, useRef } from "react";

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
  const snapshotRef = useRef({
    title,
    description,
    confirmLabel,
    cancelLabel,
    tone,
    children,
  });
  if (open) {
    snapshotRef.current = { title, description, confirmLabel, cancelLabel, tone, children };
  }
  const view = open
    ? { title, description, confirmLabel, cancelLabel, tone, children }
    : snapshotRef.current;

  return (
    <AlertDialog
      dismissible={!pending}
      onOpenChange={(nextOpen) => onOpenChange(nextOpen)}
      open={open}
    >
      <AlertDialogBackdrop className="console-overlay-backdrop" />
      <AlertDialogContent className="console-dialog-content">
        <div>
          <AlertDialogTitle className="console-dialog-title">{view.title}</AlertDialogTitle>
          {view.description ? (
            <AlertDialogDescription className="console-dialog-desc">
              {view.description}
            </AlertDialogDescription>
          ) : null}
        </div>
        {view.children}
        <div className="console-dialog-footer">
          <AlertDialogClose className="console-btn" data-variant="secondary" disabled={pending}>
            {view.cancelLabel}
          </AlertDialogClose>
          <button
            className="console-btn"
            data-variant={view.tone}
            disabled={pending}
            onClick={() => {
              void onConfirm();
            }}
            type="button"
          >
            {pending ? <Loader2 className="spin" size={15} /> : null}
            {view.confirmLabel}
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
