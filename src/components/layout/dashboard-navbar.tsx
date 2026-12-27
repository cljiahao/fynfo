'use client';

import { BrandText } from '@/components/widgets';
import { useHousehold } from '@/features/household';
import {
  AmountVisibilityToggle,
  AmountsHiddenNotice,
} from '@/features/privacy';
import { RecordSearch } from '@/features/search';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { usePageHydrated } from '@/lib/page-hydration';
import { cn } from '@/lib/utils';
import {
  Banknote,
  House,
  Landmark,
  Receipt,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Other path prefixes that belong to this page. */
  also?: readonly string[];
};

const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Home', href: PAGE_ROUTES.DASHBOARD, icon: House },
  {
    label: 'Spending',
    href: PAGE_ROUTES.SPENDING,
    icon: Receipt,
    also: [PAGE_ROUTES.EXPENSES],
  },
  { label: 'Wealth', href: PAGE_ROUTES.WEALTH, icon: Landmark },
  { label: 'Income', href: PAGE_ROUTES.INCOME, icon: Banknote },
];

const HOUSEHOLD_ITEM: NavItem = {
  label: 'Household',
  href: PAGE_ROUTES.HOUSEHOLD,
  icon: Users,
};

function isActive({ href, also = [] }: NavItem, pathname: string) {
  // Every page sits under Home's path, so Home matches only itself.
  if (href === PAGE_ROUTES.DASHBOARD) return pathname === href;
  return [href, ...also].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function DashboardNavbar({
  userMenu,
  notifications,
  initialHouseholdMember = false,
}: {
  userMenu?: React.ReactNode;
  notifications?: React.ReactNode;
  /** The server's membership answer, used until the browser has its own. */
  initialHouseholdMember?: boolean;
}) {
  const pathname = usePathname();
  // A read that lands before the page hydrates would change what its first render
  // shows, away from the server's markup.
  const { data: household } = useHousehold(usePageHydrated());
  const isMember =
    household === undefined ? initialHouseholdMember : household !== null;
  const navItems = isMember ? [...NAV_ITEMS, HOUSEHOLD_ITEM] : NAV_ITEMS;

  return (
    <>
      <header className="sticky top-0 z-50 w-full">
        <div className="bg-background flex min-h-16 items-center gap-2 border-b px-4 py-2 sm:px-6 lg:px-8">
          <Link
            href={PAGE_ROUTES.HOME}
            onClick={() => window.scrollTo({ top: 0 })}
            className="mr-auto text-xl font-bold tracking-tight md:text-2xl"
          >
            <BrandText />
          </Link>

          <nav aria-label="Main" className="hidden items-center md:flex">
            {navItems.map((item) => {
              const active = isActive(item, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative px-2 py-3 text-sm font-medium transition-colors lg:px-3',
                    active
                      ? 'text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {item.label}
                  {active && (
                    <span className="bg-foreground absolute inset-x-1 -bottom-2 h-0.5 rounded-full" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1 lg:gap-2">
            <RecordSearch key={pathname} />
            <AmountVisibilityToggle />
            {notifications}
            {userMenu}
          </div>
        </div>
      </header>

      <AmountsHiddenNotice />

      <nav
        aria-label="Main"
        data-bottom-bar
        className="bg-background fixed inset-x-0 bottom-0 z-40 border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] md:hidden"
      >
        <ul className="flex h-14">
          {navItems.map((item) => {
            const active = isActive(item, pathname);
            const Icon = item.icon;
            return (
              <li key={item.href} className="min-w-0 flex-1">
                <Link
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex h-full flex-col items-center justify-center gap-1 text-[0.6875rem] leading-none font-medium transition-colors',
                    active ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {active && (
                    <span className="bg-foreground absolute inset-x-4 top-0 h-0.5 rounded-full" />
                  )}
                  <Icon className="size-5" aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
