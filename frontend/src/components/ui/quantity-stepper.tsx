import { Minus, Plus } from 'lucide-react';

import { cn } from '@/lib/utils';

interface QuantityStepperProps {
  value: number;
  onChange: (value: number) => void;
  max: number;
  min?: number;
  /** Used for the accessible names, e.g. "VIP" → "Increase VIP quantity". */
  label: string;
  disabled?: boolean;
  className?: string;
}

export function QuantityStepper({
  value,
  onChange,
  max,
  min = 0,
  label,
  disabled = false,
  className,
}: QuantityStepperProps) {
  const buttonClass =
    'flex size-9 items-center justify-center rounded-md text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';

  return (
    <div
      role="group"
      aria-label={`${label} quantity`}
      className={cn('inline-flex items-center rounded-lg ring-1 ring-slate-300', className)}
    >
      <button
        type="button"
        aria-label={`Decrease ${label} quantity`}
        className={buttonClass}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <output aria-live="polite" className="w-8 text-center font-semibold tabular-nums">
        {value}
      </output>
      <button
        type="button"
        aria-label={`Increase ${label} quantity`}
        className={buttonClass}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}
