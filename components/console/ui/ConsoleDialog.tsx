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
import type { ReactNode } from "react";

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
  return (
    <Dialog
      dismissible={dismissible}
      onOpenChange={(nextOpen) => onOpenChange(nextOpen)}
      open={open}
    >
      <DialogBackdrop className="console-overlay-backdrop" />
      <DialogContent className="console-dialog-content" data-size={size}>
        <div className="console-dialog-header">
          <div>
            <DialogTitle className="console-dialog-title">{title}</DialogTitle>
            {description ? (
              <DialogDescription className="console-dialog-desc">{description}</DialogDescription>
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
        <div>{children}</div>
        {footer ? <div className="console-dialog-footer">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  );
}
