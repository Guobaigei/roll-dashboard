"use client";

import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  PasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@ui-sdk/react/password-input";
import { Separator } from "@ui-sdk/react/separator";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Textarea } from "@ui-sdk/react/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { Check, Eye, EyeOff } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export {
  Checkbox,
  CheckboxIndicator,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  PasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
  Separator,
  Switch,
  SwitchThumb,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
};

export function ConsoleField({
  label,
  description,
  error,
  invalid,
  disabled,
  name,
  children,
}: {
  label: string;
  description?: string;
  error?: string | null;
  invalid?: boolean;
  disabled?: boolean;
  name?: string;
  children: ReactNode;
}) {
  return (
    <Field
      className="console-field"
      disabled={disabled}
      invalid={invalid ?? Boolean(error)}
      name={name}
    >
      <FieldLabel className="console-field-label">{label}</FieldLabel>
      {children}
      {description ? (
        <FieldDescription className="console-field-desc">{description}</FieldDescription>
      ) : null}
      {error ? <FieldError className="console-field-error">{error}</FieldError> : null}
    </Field>
  );
}

export function ConsoleInput({ className, ...props }: ComponentProps<typeof Input>) {
  const composed =
    typeof className === "function"
      ? (state: Parameters<typeof className>[0]) =>
          ["console-input", className(state)].filter(Boolean).join(" ")
      : ["console-input", className].filter(Boolean).join(" ");

  return <Input className={composed} {...props} />;
}

export function ConsoleTextarea({ className, ...props }: ComponentProps<typeof Textarea>) {
  const composed =
    typeof className === "function"
      ? (state: Parameters<typeof className>[0]) =>
          ["console-textarea", className(state)].filter(Boolean).join(" ")
      : ["console-textarea", className].filter(Boolean).join(" ");

  return <Textarea className={composed} {...props} />;
}

export function ConsolePasswordField({
  name,
  autoComplete,
  placeholder,
  required,
  disabled,
  minLength,
  value,
  onValueChange,
}: {
  name?: string;
  autoComplete?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  minLength?: number;
  value?: string;
  onValueChange?: (value: string) => void;
}) {
  return (
    <PasswordInput
      autoComplete={autoComplete}
      className="console-password-shell"
      disabled={disabled}
      name={name}
      onValueChange={onValueChange ? (next) => onValueChange(next) : undefined}
      required={required}
      value={value}
    >
      <PasswordInputControl
        className="console-input"
        minLength={minLength}
        placeholder={placeholder}
      />
      <PasswordInputToggle aria-label="切换密码显示" className="console-password-toggle">
        {(state) => (state.visible ? <EyeOff size={15} /> : <Eye size={15} />)}
      </PasswordInputToggle>
    </PasswordInput>
  );
}

export function ConsoleCheckbox({
  checked,
  onCheckedChange,
  disabled,
  label,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
}) {
  return (
    <Field className="console-checkbox-row" disabled={disabled}>
      <Checkbox
        checked={checked}
        className="console-checkbox"
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next === true)}
      >
        <CheckboxIndicator>
          <Check size={13} strokeWidth={2.75} />
        </CheckboxIndicator>
      </Checkbox>
      <FieldLabel>{label}</FieldLabel>
    </Field>
  );
}

export function ConsoleSwitch({
  checked,
  onCheckedChange,
  disabled,
  label,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
}) {
  return (
    <Field className="console-switch-row" disabled={disabled}>
      <Switch
        checked={checked}
        className="console-switch"
        disabled={disabled}
        onCheckedChange={(next) => onCheckedChange(next)}
      >
        <SwitchThumb className="console-switch-thumb" />
      </Switch>
      <FieldLabel>{label}</FieldLabel>
    </Field>
  );
}

export function ConsoleSeparator() {
  return <Separator className="console-separator" decorative />;
}
