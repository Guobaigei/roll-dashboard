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
import { type ReactNode, useRef } from "react";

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
  const snapshotRef = useRef({ side, size, title, description, headerExtra, children });
  if (open) {
    snapshotRef.current = { side, size, title, description, headerExtra, children };
  }
  const view = open
    ? { side, size, title, description, headerExtra, children }
    : snapshotRef.current;

  return (
    <Drawer onOpenChange={(nextOpen) => onOpenChange(nextOpen)} open={open} side={view.side}>
      <DrawerBackdrop className="console-overlay-backdrop" />
      <DrawerContent className="console-drawer-content" data-size={view.size}>
        <div className="console-drawer-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            {view.headerExtra}
            <DrawerTitle className="console-dialog-title">{view.title}</DrawerTitle>
            {view.description ? (
              <DrawerDescription className="console-dialog-desc">
                {view.description}
              </DrawerDescription>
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
        <div className="console-drawer-body">{view.children}</div>
      </DrawerContent>
    </Drawer>
  );
}
