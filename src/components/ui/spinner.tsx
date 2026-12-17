import { cn } from '@/lib/utils/index';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';

const spinnerVariants = cva('animate-spin', {
  variants: {
    size: {
      sm: 'size-4',
      md: 'size-6',
      lg: 'size-8',
    },
  },
  defaultVariants: { size: 'md' },
});

interface SpinnerProps
  extends
    Omit<React.ComponentProps<typeof Loader2>, 'size'>,
    VariantProps<typeof spinnerVariants> {
  /** Announced to assistive tech; without it the spinner is decorative. */
  label?: string;
}

function Spinner({ className, size, label, ...props }: SpinnerProps) {
  return (
    <Loader2
      data-slot="spinner"
      className={cn(spinnerVariants({ size }), className)}
      {...props}
      {...(label
        ? { role: 'status', 'aria-label': label }
        : { 'aria-hidden': true })}
    />
  );
}

export { Spinner, spinnerVariants };
