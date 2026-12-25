'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAmountVisibility } from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';
import { cn } from '@/lib/utils/index';
import { useId, useState } from 'react';
import type { DecisionView, SourceView } from '../lib/decision-view';

function Heading({ decision }: { decision: DecisionView }) {
  const { mask } = useAmountVisibility();
  const figures = [
    decision.market,
    decision.amount === null ? null : formatSGD(decision.amount),
  ].filter((v) => v !== null);
  return (
    <div className="min-w-0">
      <p className="font-semibold break-words">
        {decision.verb
          ? `${decision.verb} ${mask(decision.ticker)}`
          : `${mask(decision.ticker)}: No action (${mask(decision.action)})`}
      </p>
      {figures.length > 0 && (
        <p className="text-muted-foreground break-words tabular-nums">
          {figures.map((v) => mask(v)).join(' · ')}
        </p>
      )}
    </div>
  );
}

function Sources({ sources }: { sources: readonly SourceView[] }) {
  const { hidden, mask } = useAmountVisibility();
  if (sources.length === 0) return null;
  return (
    <div>
      <p className="text-muted-foreground">Sources</p>
      <ul className="list-disc space-y-1 pl-4">
        {sources.map((source, i) => (
          <li key={i} className="break-all">
            {/* An address can carry the ticker, so nothing is linked while hidden. */}
            {source.href && !hidden ? (
              <a
                href={source.href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                {source.label}
              </a>
            ) : (
              mask(source.label)
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Reasons({ reasons }: { reasons: readonly string[] }) {
  const { mask } = useAmountVisibility();
  if (reasons.length === 0) return null;
  return (
    <ul className="list-disc space-y-1 pl-4">
      {reasons.map((reason, i) => (
        <li key={i} className="break-words">
          {mask(reason)}
        </li>
      ))}
    </ul>
  );
}

/** One decision with everything it says, for a past entry. */
export function DecisionDetail({ decision }: { decision: DecisionView }) {
  const { mask } = useAmountVisibility();
  return (
    <div className="space-y-2">
      <Heading decision={decision} />
      {decision.summary && (
        <p className="break-words">{mask(decision.summary)}</p>
      )}
      <Reasons reasons={decision.reasons} />
      <Sources sources={decision.sources} />
    </div>
  );
}

export function DecisionCard({ decision }: { decision: DecisionView }) {
  const { mask } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const headline = decision.summary ?? decision.reasons[0];
  const others = decision.summary
    ? decision.reasons
    : decision.reasons.slice(1);
  const expandable = headline !== undefined || decision.sources.length > 0;

  return (
    <Card>
      <CardContent className="space-y-2 text-sm">
        <Heading decision={decision} />
        {headline !== undefined && (
          <p className={cn('break-words', !open && 'line-clamp-2')}>
            {mask(headline)}
          </p>
        )}
        {open && (
          <div id={moreId} className="space-y-2">
            <Reasons reasons={others} />
            <Sources sources={decision.sources} />
          </div>
        )}
        {expandable && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={open}
            aria-controls={open ? moreId : undefined}
            aria-label={`Why ${decision.verb} ${mask(decision.ticker)}`}
            onClick={() => setOpen((v) => !v)}
          >
            Why
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
