import { Card, CardContent } from '@/components/ui/card';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';

export function SpendingRulesSection() {
  return (
    <Card>
      <CardContent className="space-y-2 pt-6 text-sm">
        <p className="text-muted-foreground">
          Recurring expenses, card mapping and merchant rules are managed from
          Expenses for now.
        </p>
        <Link
          href={PAGE_ROUTES.EXPENSES}
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          Open Expenses
        </Link>
      </CardContent>
    </Card>
  );
}
