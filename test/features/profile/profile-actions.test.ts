import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makeFakeSupabase,
  type FakeSupabaseOptions,
} from '../../helpers/fake-supabase';

const USER_ID = 'user-1';
const DEK = Buffer.alloc(32, 4);

let supabase: ReturnType<typeof makeFakeSupabase>['client'];

vi.mock('@/lib/action-guard', () => ({
  requireActionContext: async () => ({ userId: USER_ID, dek: DEK, supabase }),
  requireDbContext: async () => ({ userId: USER_ID, supabase }),
}));

function setSupabase(opts: FakeSupabaseOptions = {}) {
  const fake = makeFakeSupabase(opts);
  supabase = fake.client;
  return fake;
}

beforeEach(() => {
  setSupabase();
});

describe('profile-actions — getProfile', () => {
  it('maps snake_case columns to the camelCase ProfileData shape', async () => {
    setSupabase({
      selectData: {
        birth_year: 1995,
        is_nsman: true,
        residency_status: 'resident',
      },
    });
    const { getProfile } =
      await import('@/features/profile/actions/profile-actions');
    expect(await getProfile()).toEqual({
      birthYear: 1995,
      isNsman: true,
      residencyStatus: 'resident',
    });
  });

  it('returns null when the row is missing', async () => {
    setSupabase({ selectData: null });
    const { getProfile } =
      await import('@/features/profile/actions/profile-actions');
    expect(await getProfile()).toBeNull();
  });

  it('rejects a failed read opaquely instead of treating it as a missing profile', async () => {
    setSupabase({
      selectError: { message: 'permission denied for table users_profile' },
    });
    const { getProfile } =
      await import('@/features/profile/actions/profile-actions');
    await expect(getProfile()).rejects.toThrow('profile read failed');
  });
});

describe('profile-actions — upsertProfile', () => {
  const valid = {
    birthYear: 1990,
    residencyStatus: 'resident' as const,
  };

  it('writes mapped columns on valid input', async () => {
    const fake = setSupabase();
    const { upsertProfile } =
      await import('@/features/profile/actions/profile-actions');
    await upsertProfile(valid);
    expect(fake.calls.from).toContain('users_profile');
    const payload = fake.calls.update[0] as Record<string, unknown>;
    expect(payload.birth_year).toBe(1990);
    expect(payload.residency_status).toBe('resident');
    expect(typeof payload.updated_at).toBe('string');
  });

  it('rejects invalid input before touching the database', async () => {
    const fake = setSupabase();
    const { upsertProfile } =
      await import('@/features/profile/actions/profile-actions');
    await expect(
      // residencyStatus not in the enum
      upsertProfile({ ...valid, residencyStatus: 'alien' as never })
    ).rejects.toThrow();
    expect(fake.calls.update).toHaveLength(0);
    expect(fake.calls.from).toHaveLength(0);
  });

  it('surfaces an opaque error on a write failure', async () => {
    setSupabase({
      selectError: {
        message: 'duplicate key value violates unique constraint',
      },
    });
    const { upsertProfile } =
      await import('@/features/profile/actions/profile-actions');
    await expect(upsertProfile(valid)).rejects.toThrow('profile write failed');
  });
});

describe('profile-actions — updateNsman', () => {
  const saved = { selectData: [{ id: USER_ID }] };

  it('writes only the NSman column of the signed-in user row', async () => {
    const fake = setSupabase(saved);
    const { updateNsman } =
      await import('@/features/profile/actions/profile-actions');
    await updateNsman(true);
    expect(Object.keys(fake.calls.update[0] as object).sort()).toEqual([
      'is_nsman',
      'updated_at',
    ]);
    expect(fake.calls.update[0]).toMatchObject({ is_nsman: true });
    expect(fake.calls.queries[0]?.eq).toEqual([
      { column: 'id', value: USER_ID },
    ]);
  });

  it('rejects a non-boolean before touching the database', async () => {
    const fake = setSupabase(saved);
    const { updateNsman } =
      await import('@/features/profile/actions/profile-actions');
    await expect(updateNsman('yes' as never)).rejects.toThrow();
    expect(fake.calls.from).toHaveLength(0);
  });

  it('does not report success when no profile row exists', async () => {
    setSupabase({ updateResult: () => ({ data: [], error: null }) });
    const { updateNsman } =
      await import('@/features/profile/actions/profile-actions');
    await expect(updateNsman(true)).rejects.toThrow('profile write failed');
  });

  it('hides database detail on a write failure', async () => {
    setSupabase({
      updateResult: () => ({
        data: null,
        error: { message: 'permission denied for table users_profile' },
      }),
    });
    const { updateNsman } =
      await import('@/features/profile/actions/profile-actions');
    await expect(updateNsman(true)).rejects.toThrow(/^profile write failed$/);
  });
});

describe('profile-actions — the two saves share one row', () => {
  it.each(['profile first', 'NSman first'])(
    'keeps each other’s columns, %s',
    async (order) => {
      const fake = setSupabase({
        updateResult: () => ({ data: [{ id: USER_ID }], error: null }),
      });
      const { updateNsman, upsertProfile } =
        await import('@/features/profile/actions/profile-actions');
      // A stale isNsman riding along must be dropped, not written.
      const profile = () =>
        upsertProfile({
          birthYear: 1985,
          residencyStatus: 'non_resident',
          isNsman: false,
        } as never);
      const nsman = () => updateNsman(true);
      for (const save of order === 'profile first'
        ? [profile, nsman]
        : [nsman, profile]) {
        await save();
      }
      const row = Object.assign(
        { birth_year: 1970, residency_status: 'resident', is_nsman: false },
        ...(fake.calls.update as object[])
      );
      expect(row).toMatchObject({
        birth_year: 1985,
        residency_status: 'non_resident',
        is_nsman: true,
      });
    }
  );
});
