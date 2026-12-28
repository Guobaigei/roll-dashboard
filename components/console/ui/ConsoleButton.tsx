"use client";

import { Button, type ButtonProps } from "@ui-sdk/react/button";

export type ConsoleButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ConsoleButtonSize = "sm" | "md" | "icon";

export type ConsoleButtonProps = ButtonProps & {
  variant?: ConsoleButtonVariant;
  size?: ConsoleButtonSize;
};

export function ConsoleButton({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ConsoleButtonProps) {
  const composedClass =
    typeof className === "function"
      ? (state: Parameters<typeof className>[0]) =>
          ["console-btn", className(state)].filter(Boolean).join(" ")
      : ["console-btn", className].filter(Boolean).join(" ");

  return <Button className={composedClass} data-size={size} data-variant={variant} {...props} />;
}
