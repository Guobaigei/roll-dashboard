"use client";

import {
  createSelectController,
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Check, ChevronDown } from "lucide-react";

export {
  createSelectController,
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectLabel,
  SelectList,
  SelectTrigger,
  SelectValue,
};

export type ConsoleSelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export function ConsoleSelect({
  value,
  onValueChange,
  options,
  placeholder = "请选择",
  disabled = false,
  ariaLabel,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly ConsoleSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const items = options.map((option) => ({
    value: option.value,
    label: option.label,
    disabled: option.disabled,
  }));

  return (
    <Select
      disabled={disabled}
      items={items}
      onValueChange={(nextValue) => {
        if (typeof nextValue === "string") {
          onValueChange(nextValue);
        }
      }}
      value={value || null}
    >
      <SelectTrigger aria-label={ariaLabel} className="console-select-trigger">
        <SelectValue className="console-select-value" placeholder={placeholder} />
        <ChevronDown size={15} />
      </SelectTrigger>
      <SelectContent className="console-select-content" sideOffset={6}>
        {options.map((option) => (
          <SelectItem
            className="console-select-item"
            disabled={option.disabled}
            key={option.value}
            value={option.value}
          >
            <SelectItemText>{option.label}</SelectItemText>
            <SelectItemIndicator>
              <Check size={14} />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
