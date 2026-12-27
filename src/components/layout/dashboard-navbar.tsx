'use client';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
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
import { Menu } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

const NAV_ITEMS = [
  { label: 'Home', href: PAGE_ROUTES.DASHBOARD, exact: true },
  { label: 'Spending', href: PAGE_ROUTES.SPENDING, exact: false },
  { label: 'Wealth', href: PAGE_ROUTES.WEALTH, exact: false },
  { label: 'Income', href: PAGE_ROUTES.INCOME, exact: false },
] as const;

type NavItem = { label: string; href: string; exact: boolean };

const HOUSEHOLD_ITEM: NavItem = {
  label: 'Household',
  href: PAGE_ROUTES.HOUSEHOLD,
  exact: false,
};

export function DashboardNavbar({
  userMenu,
  notifications,
}: {
  userMenu?: React.ReactNode;
  notifications?: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Household appears only once membership is confirmed, so a user outside a
  // household never sees the link flash in and out.
  // A read that lands before the page hydrates would change what its first render
  // shows, away from the server's markup.
  const { data: household } = useHousehold(usePageHydrated());
  const navItems: readonly NavItem[] = household
    ? [...NAV_ITEMS, HOUSEHOLD_ITEM]
    : NAV_ITEMS;

  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname.startsWith(item.href);
  };

  return (
    <nav className="sticky top-0 z-50 w-full">
      <div className="flex-between bg-background min-h-16 gap-3 border-b px-4 py-3 sm:px-6 lg:px-8">
        <Link
          href={PAGE_ROUTES.HOME}
          onClick={() => window.scrollTo({ top: 0 })}
          className="text-xl font-bold tracking-tight md:text-2xl"
        >
          <BrandText />
        </Link>

        <div className="hidden items-center gap-1 lg:flex">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item) ? 'page' : undefined}
              className={cn(
                'relative px-3 py-2 text-sm font-medium transition-colors',
                isActive(item)
                  ? 'text-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {item.label}
              {isActive(item) && (
                <span className="bg-foreground absolute inset-x-1 -bottom-3 h-0.5 rounded-full" />
              )}
            </Link>
          ))}

          {userMenu && (
            <>
              <div className="bg-border mx-2 h-6 w-px" />
              {userMenu}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <AmountVisibilityToggle />
          <RecordSearch key={pathname} />
          {notifications}
          <div className="flex items-center gap-2 lg:hidden">
            {userMenu}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-9 border-0 shadow-none"
                  aria-label="Open navigation menu"
                >
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-64">
                <SheetHeader>
                  <SheetTitle>
                    <span className="text-brand-gradient">Fyn</span>
                    <span>fo</span>
                  </SheetTitle>
                </SheetHeader>
                <nav
                  aria-label="Mobile navigation"
                  className="flex flex-col gap-1 px-3 pt-4"
                >
                  {navItems.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={isActive(item) ? 'page' : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        'rounded-md px-3 py-2.5 text-sm font-medium transition-colors',
                        isActive(item)
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                      )}
                    >
                      {item.label}
                    </Link>
                  ))}
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>
      <AmountsHiddenNotice />
    </nav>
  );
}
