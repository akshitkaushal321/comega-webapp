"use client";

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string | number> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
  className = "",
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div className={`app-segmented-track ${className}`} role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={`app-segmented-option app-focusable text-[12px] font-medium ${
              selected
                ? "bg-[#282828] text-[#E5E5E5] border border-white/[0.1] shadow-sm"
                : "border border-transparent text-[#A1A1AA] hover:text-[#E5E5E5] hover:bg-white/[0.04]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
