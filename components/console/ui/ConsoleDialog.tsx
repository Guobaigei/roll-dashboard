"use client";

import {
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  type DialogProps,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { type ReactNode, useRef } from "react";

export {
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  type DialogProps,
  DialogTitle,
  DialogTrigger,
};

export function ConsoleDialog({
  open,
  onOpenChange,
  title,
  description,
  size = "md",
  dismissible = true,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  size?: "md" | "lg";
  dismissible?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  // Keep the last open snapshot rendered during `@ui-sdk` exit animations so
  // callers clearing target state on close do not flash an empty fallback dialog.
  const snapshotRef = useRef({ title, description, size, footer, children });
  if (open) {
    snapshotRef.current = { title, description, size, footer, children };
  }
  const view = open ? { title, description, size, footer, children } : snapshotRef.current;

  return (
    <Dialog
      dismissible={dismissible}
      onOpenChange={(nextOpen) => onOpenChange(nextOpen)}
      open={open}
    >
      <DialogBackdrop className="console-overlay-backdrop" />
      <DialogContent className="console-dialog-content" data-size={view.size}>
        <div className="console-dialog-header">
          <div>
            <DialogTitle className="console-dialog-title">{view.title}</DialogTitle>
            {view.description ? (
              <DialogDescription className="console-dialog-desc">
                {view.description}
              </DialogDescription>
            ) : null}
          </div>
          <DialogClose
            aria-label="关闭弹窗"
            className="console-btn"
            data-size="icon"
            data-variant="ghost"
            disabled={!dismissible}
          >
            <X size={16} />
          </DialogClose>
        </div>
        <div>{view.children}</div>
        {view.footer ? <div className="console-dialog-footer">{view.footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}
