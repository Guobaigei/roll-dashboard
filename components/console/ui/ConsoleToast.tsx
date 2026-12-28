"use client";

import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  toast,
} from "@ui-sdk/react/toast";
import { AlertTriangle, CheckCircle2, Info, Loader2, OctagonX, X } from "lucide-react";

export { toast as consoleToast };

function ToastTypeIcon({ type }: { type: string }) {
  if (type === "success") return <CheckCircle2 size={16} />;
  if (type === "error") return <OctagonX size={16} />;
  if (type === "warning") return <AlertTriangle size={16} />;
  if (type === "loading") return <Loader2 className="spin" size={16} />;
  return <Info size={16} />;
}

export function ConsoleToaster() {
  return (
    <ToastRegion
      align="end"
      aria-label="系统通知"
      className="console-toast-region"
      maxVisible={4}
      side="bottom"
    >
      {(item) => (
        <Toast className="console-toast">
          <span aria-hidden="true" className="console-toast-icon">
            <ToastTypeIcon type={item.type} />
          </span>
          <div className="console-toast-body">
            <ToastTitle className="console-toast-title" />
            <ToastDescription className="console-toast-desc" />
          </div>
          <ToastClose aria-label="关闭通知" className="console-toast-close">
            <X size={14} />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  );
}
