import React, { useEffect, useState } from 'react';

interface ScoreCellInputProps {
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  size?: number;
  disabled?: boolean;
}

export const ScoreCellInput: React.FC<ScoreCellInputProps> = ({
  value,
  onChange,
  ariaLabel,
  placeholder = '-',
  className = '',
  size = 5,
  disabled = false,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState(() =>
    value !== null && value !== undefined && Number.isFinite(value)
      ? String(value)
      : ''
  );

  useEffect(() => {
    if (!isFocused) {
      setDraft(
        value !== null && value !== undefined && Number.isFinite(value)
          ? String(value)
          : ''
      );
    }
  }, [value, isFocused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Allow only digits, dot, or comma (normalized to dot)
    let raw = e.target.value.replace(/,/g, '.').replace(/[^0-9.]/g, '');

    // Ensure at most one decimal point
    const firstDot = raw.indexOf('.');
    if (firstDot !== -1) {
      raw =
        raw.slice(0, firstDot + 1) +
        raw.slice(firstDot + 1).replace(/\./g, '');
    }

    setDraft(raw);

    const trimmed = raw.trim();
    if (trimmed === '') {
      onChange(null);
      return;
    }

    // If user is mid-typing a decimal like "85." or ".", wait for digit before clamping
    if (trimmed === '.' || trimmed.endsWith('.')) {
      const partial = Number(trimmed.slice(0, -1));
      if (trimmed !== '.' && Number.isFinite(partial)) {
        const clamped = Math.max(0, Math.min(100, Math.round(partial * 100) / 100));
        onChange(clamped);
      }
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(parsed * 100) / 100));
    onChange(clamped);
  };

  const handleBlur = () => {
    setIsFocused(false);
    const trimmed = draft.trim();
    if (trimmed === '' || trimmed === '.') {
      setDraft('');
      onChange(null);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(
        value !== null && value !== undefined && Number.isFinite(value)
          ? String(value)
          : ''
      );
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(parsed * 100) / 100));
    setDraft(String(clamped));
    onChange(clamped);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Prevent keyboard ArrowUp / ArrowDown from changing score values
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      size={size}
      value={draft}
      onFocus={() => setIsFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      aria-label={ariaLabel}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={disabled}
      className={className}
    />
  );
};
