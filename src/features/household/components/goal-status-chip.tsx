import { Badge } from '@/components/ui/badge';
import { Check } from 'lucide-react';
import { GOAL_STATUS_LABEL, PAID_IN_FULL_LABEL } from '../constants';
import type { GoalBasis, GoalStatus } from '../lib/goal-stats';

const STATUS_VARIANT = {
  funded: 'gain',
  'on-track': 'gain',
  behind: 'loss',
  'no-date': 'secondary',
} as const;

export function GoalStatusChip({
  status,
  basis = 'saved',
}: {
  status: GoalStatus;
  basis?: GoalBasis;
}) {
  return (
    <Badge variant={STATUS_VARIANT[status]}>
      {status === 'funded' && <Check />}
      {status === 'funded' && basis === 'paid'
        ? PAID_IN_FULL_LABEL
        : GOAL_STATUS_LABEL[status]}
    </Badge>
  );
}
