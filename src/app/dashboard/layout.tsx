import { DashboardNavbar, SiteFooter, VaultGate } from '@/components/layout';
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

async function getVaultIdentity() {
  const userId = await requireUserId();
  const dek = await getVaultDekSession(userId);
  return { userId, isVaultUnlocked: dek !== null };
}

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { userId, isVaultUnlocked } = await getVaultIdentity();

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
              <div className="flex min-h-screen flex-col">
                <DashboardNavbar
                  userMenu={<UserMenu />}
                  notifications={<NotificationBell />}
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
