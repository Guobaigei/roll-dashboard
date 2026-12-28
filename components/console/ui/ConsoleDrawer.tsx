"use client";

import {
  createDrawerController,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  type DrawerSide,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { X } from "lucide-react";
import type { ReactNode } from "react";

export {
  createDrawerController,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
};

export function ConsoleDrawer({
  open,
  onOpenChange,
  side = "right",
  size = "md",
  title,
  description,
  headerExtra,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side?: DrawerSide;
  size?: "sm" | "md";
  title: string;
  description?: ReactNode;
  headerExtra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Drawer onOpenChange={(nextOpen) => onOpenChange(nextOpen)} open={open} side={side}>
      <DrawerBackdrop className="console-overlay-backdrop" />
      <DrawerContent className="console-drawer-content" data-size={size}>
        <div className="console-drawer-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            {headerExtra}
            <DrawerTitle className="console-dialog-title">{title}</DrawerTitle>
            {description ? (
              <DrawerDescription className="console-dialog-desc">{description}</DrawerDescription>
            ) : null}
          </div>
          <DrawerClose
            aria-label="关闭抽屉"
            className="console-btn"
            data-size="icon"
            data-variant="ghost"
          >
            <X size={16} />
          </DrawerClose>
        </div>
        <div className="console-drawer-body">{children}</div>
      </DrawerContent>
    </Drawer>
  );
}
