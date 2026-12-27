import { DashboardNavbar, SiteFooter, VaultGate } from '@/components/layout';
import { hasHousehold } from '@/components/layout/has-household';
import { UserMenu } from '@/components/layout/user-menu';
import {
  AuthIdentityWatcher,
  IdleLockWatcher,
  VaultLockProvider,
} from '@/features/auth';
import {
  CaptureInboxProvider,
  CaptureResetWarning,
  NotificationBell,
} from '@/features/expenses';
import { TimelineSummaryPublisher } from '@/features/investment-api';
import { AmountVisibilityProvider } from '@/features/privacy';
import { requireUserId } from '@/lib/auth-guard';
import { getVaultDekSession } from '@/lib/keystore';
import { PageHydrationProvider } from '@/lib/page-hydration';
import type { Viewport } from 'next';

// Without this iOS reports no safe area, and the bottom bar cannot pad for it.
export const viewport: Viewport = { viewportFit: 'cover' };

async function getVaultIdentity() {
  const [userId, isMember] = await Promise.all([
    requireUserId(),
    hasHousehold(),
  ]);
  const dek = await getVaultDekSession(userId);
  const isVaultUnlocked = dek !== null;
  // A locked payload must not say whether there is a household.
  const isHouseholdMember = isVaultUnlocked && isMember;
  return { userId, isVaultUnlocked, isHouseholdMember };
}

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { userId, isVaultUnlocked, isHouseholdMember } =
    await getVaultIdentity();

  return (
    <VaultLockProvider
      initiallyUnlocked={isVaultUnlocked}
      payloadId={crypto.randomUUID()}
      userId={userId}
    >
      <AuthIdentityWatcher userId={userId} />
      <IdleLockWatcher />
      <VaultGate>
        <AmountVisibilityProvider>
          <PageHydrationProvider>
            <TimelineSummaryPublisher userId={userId} />
            <CaptureInboxProvider userId={userId}>
              <div className="flex min-h-screen flex-col pb-(--bottom-bar-space,0px)">
                <DashboardNavbar
                  userMenu={<UserMenu />}
                  notifications={<NotificationBell />}
                  initialHouseholdMember={isHouseholdMember}
                />
                <main className="flex flex-1 flex-col">
                  <CaptureResetWarning />
                  {children}
                </main>
                <SiteFooter />
              </div>
            </CaptureInboxProvider>
          </PageHydrationProvider>
        </AmountVisibilityProvider>
      </VaultGate>
    </VaultLockProvider>
  );
}
