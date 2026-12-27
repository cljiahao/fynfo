import { hasHousehold } from '@/components/layout/has-household';
import { UserMenu } from '@/components/layout/user-menu';
import { isValidElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const supabase = vi.hoisted(() => ({
  getUser: vi.fn(),
  rows: vi.fn(),
}));
vi.mock('@/integrations/services/supabase', () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    auth: { getUser: supabase.getUser },
    from: () => ({
      select: () => ({ eq: () => ({ limit: supabase.rows }) }),
    }),
  })),
}));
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
    expect(await hasHousehold('user-1')).toBe(expected);
  });
  it('answers no when the read throws', async () => {
    supabase.rows.mockRejectedValue(new Error('offline'));
    expect(await hasHousehold('user-1')).toBe(false);
  });
});
