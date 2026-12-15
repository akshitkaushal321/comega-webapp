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
            className={`app-segmented-option app-focusable rounded-full whitespace-nowrap text-[13px] font-medium ${
              selected
                ? "bg-[#2B2B2F] text-white border border-white/[0.07] shadow-sm"
                : "border border-transparent text-[#9C9CA3] hover:text-white hover:bg-white/[0.05]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
