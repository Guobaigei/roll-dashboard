"use client";

import { useEffect, useRef, useState } from "react";

export function useDebouncedValue<T>(value: T, delayMs = 250, onChange?: (next: T) => void): T {
  const [debounced, setDebounced] = useState(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (Object.is(value, debounced)) return;

    const timer = window.setTimeout(() => {
      setDebounced(value);
      onChangeRef.current?.(value);
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [value, debounced, delayMs]);

  return debounced;
}
