import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { ChevronDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { incomeHref } from '../income/income-views';
import { spendingHref } from '../spending/spending-views';

export const HOME_ADD_ITEMS = [
  { label: 'Monthly balance', href: `${PAGE_ROUTES.WEALTH}?add=snapshot` },
  { label: 'Expense', href: spendingHref({ add: 'manual' }) },
  { label: 'Salary', href: incomeHref({ add: true }) },
  { label: 'Trade', href: `${PAGE_ROUTES.WEALTH}?add=trade` },
] as const;

export function HomeAddMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button>
          <Plus className="mr-2 size-4" />
          Add
          <ChevronDown className="ml-2 size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {HOME_ADD_ITEMS.map((item) => (
          <DropdownMenuItem key={item.label} asChild>
            <Link href={item.href}>{item.label}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
