import DashboardLayout from '@/app/dashboard/layout';
import { hasHousehold } from '@/components/layout/has-household';
import { UserMenu } from '@/components/layout/user-menu';
import { isValidElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const supabase = vi.hoisted(() => ({
  getUser: vi.fn(),
  rows: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
}));
const session = vi.hoisted(() => ({
  requireUserId: vi.fn(),
  dek: vi.fn(),
}));
vi.mock('@/lib/auth-guard', () => ({ requireUserId: session.requireUserId }));
vi.mock('@/lib/keystore', () => ({ getVaultDekSession: session.dek }));
vi.mock('@/integrations/services/supabase', () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: { getUser: supabase.getUser },
    from: supabase.from,
  })),
}));
beforeEach(() => {
  supabase.from.mockReturnValue({ select: supabase.select });
  supabase.select.mockReturnValue({ limit: supabase.rows });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
});

describe('admin link decision', () => {
  const props = async () => {
    supabase.getUser.mockResolvedValue({
      data: { user: { email: 'owner@example.test', user_metadata: {} } },
    });
    const menu = await UserMenu();
    if (!isValidElement<Record<string, unknown>>(menu)) throw new Error('none');
    return menu.props;
  };

  it('is off for everyone when the allowlist is unset', async () => {
    vi.stubEnv('ADMIN_EMAILS', '');
    expect((await props()).isAdmin).toBe(false);
  });
  it('sends the client a yes or no, never the list', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'other@example.test, Owner@example.test');
    const sent = await props();
    expect(sent.isAdmin).toBe(true);
    expect(JSON.stringify(sent)).not.toContain('other@example.test');
  });
});

describe('household place in the server render', () => {
  it.each([
    [{ data: [{ household_id: 'h1' }], error: null }, true],
    [{ data: [], error: null }, false],
    [{ data: null, error: { message: 'down' } }, false],
  ])('answers from membership %#', async (result, expected) => {
    supabase.rows.mockResolvedValue(result);
    expect(await hasHousehold()).toBe(expected);
    expect(supabase.from).toHaveBeenCalledWith('household_members');
    expect(supabase.rows).toHaveBeenCalledWith(1);
  });
  it('answers no when the read throws', async () => {
    supabase.rows.mockRejectedValue(new Error('offline'));
    expect(await hasHousehold()).toBe(false);
  });
});

describe('dashboard layout', () => {
  const navbarProps = (node: unknown): Record<string, unknown> | undefined => {
    if (Array.isArray(node)) return node.map(navbarProps).find(Boolean);
    if (!isValidElement<Record<string, unknown>>(node)) return undefined;
    if ('initialHouseholdMember' in node.props) return node.props;
    return navbarProps(node.props.children);
  };
  const render = async () =>
    navbarProps(await DashboardLayout({ children: null }));

  beforeEach(() => {
    supabase.rows.mockResolvedValue({
      data: [{ household_id: 'h1' }],
      error: null,
    });
  });

  it('reads membership without waiting for the auth check', async () => {
    let signedIn: (userId: string) => void = () => undefined;
    session.requireUserId.mockReturnValue(
      new Promise<string>((resolve) => (signedIn = resolve))
    );
    session.dek.mockResolvedValue(Buffer.from('k'));
    const pending = render();
    await vi.waitFor(() => expect(supabase.rows).toHaveBeenCalled());
    signedIn('user-1');
    expect((await pending)?.initialHouseholdMember).toBe(true);
  });
  it('says nothing about a household while locked', async () => {
    session.requireUserId.mockResolvedValue('user-1');
    session.dek.mockResolvedValue(null);
    expect((await render())?.initialHouseholdMember).toBe(false);
  });
});
