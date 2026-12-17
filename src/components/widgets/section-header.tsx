import { cn } from '@/lib/utils/index';
import type { ReactNode } from 'react';

interface SectionHeaderProps {
  title: string;
  id?: string;
  description?: string;
  action?: ReactNode;
  level?: 'section' | 'subsection';
}

export function SectionHeader({
  title,
  id,
  description,
  action,
  level = 'section',
}: SectionHeaderProps) {
  const Heading = level === 'subsection' ? 'h3' : 'h2';

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <Heading
          id={id}
          className={cn(
            'font-semibold break-words',
            level === 'subsection' ? 'text-sm' : 'text-base'
          )}
        >
          {title}
        </Heading>
        {description && (
          <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}
