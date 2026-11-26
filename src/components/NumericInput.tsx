import React, { useState, useEffect } from 'react';
import { parseNumericInput, sanitizeNumericText } from '../utils/format';

export interface NumericInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max'
  > {
  value: number | string;
  onValueChange?: (val: number) => void;
  onChangeText?: (sanitizedText: string) => void;
  allowDecimal?: boolean;
  min?: number;
  max?: number;
  emptyFallback?: number;
  blankWhenZero?: boolean;
}

/**
 * Keyboard-friendly numeric input supporting:
 * - English digits, Numpad, Arabic-Indic (٠-٩) & Persian (۰-۹) digits
 * - Backspace/clear without snapping back to 0 or 1 mid-typing
 * - Mobile numeric/decimal virtual keypads via inputMode
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onValueChange,
  onChangeText,
  allowDecimal = true,
  min,
  max,
  emptyFallback = 0,
  blankWhenZero = false,
  onFocus,
  onBlur,
  inputMode,
  dir = 'ltr',
  ...rest
}) => {
  const formatDisplay = (v: number | string): string => {
    if (typeof v === 'string') return v;
    if (!Number.isFinite(v)) return '';
    if (blankWhenZero && v === 0) return '';
    return String(v);
  };

  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatDisplay(value));

  useEffect(() => {
    if (!isFocused) {
      setDraft(formatDisplay(value));
    }
  }, [value, isFocused, blankWhenZero]);

  const clampNum = (num: number): number => {
    let next = allowDecimal ? num : Math.round(num);
    if (typeof min === 'number') next = Math.max(min, next);
    if (typeof max === 'number') next = Math.min(max, next);
    return next;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizeNumericText(e.target.value, allowDecimal);
    setDraft(cleaned);

    if (onChangeText) {
      onChangeText(cleaned);
    }

    if (onValueChange) {
      if (cleaned === '' || cleaned === '.') {
        onValueChange(clampNum(emptyFallback));
        return;
      }
      const parsed = parseNumericInput(cleaned, NaN);
      if (Number.isFinite(parsed)) {
        const clamped = typeof max === 'number' && parsed > max ? max : parsed;
        onValueChange(allowDecimal ? clamped : Math.round(clamped));
      }
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    setDraft(formatDisplay(value));
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    if (onValueChange) {
      const trimmed = draft.trim();
      if (trimmed === '' || trimmed === '.') {
        const fallback = clampNum(emptyFallback);
        onValueChange(fallback);
        setDraft(blankWhenZero && fallback === 0 ? '' : String(fallback));
      } else {
        const parsed = parseNumericInput(trimmed, emptyFallback);
        const finalVal = clampNum(parsed);
        onValueChange(finalVal);
        setDraft(blankWhenZero && finalVal === 0 ? '' : String(finalVal));
      }
    } else if (onChangeText && draft.endsWith('.')) {
      const cleaned = draft.slice(0, -1);
      onChangeText(cleaned);
      setDraft(cleaned);
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={inputMode ?? (allowDecimal ? 'decimal' : 'numeric')}
      dir={dir}
      value={isFocused ? draft : formatDisplay(value)}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
    />
  );
};
