import { PageHeader, SectionHeader } from '@/components/widgets';
import { createSupabaseServerClient } from '@/integrations/services/supabase';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { HydrationReady } from '@/lib/page-hydration';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AdvancedSection } from './_sections/advanced-section';
import { HelpSection } from './_sections/help-section';
import { DataSection, ProfileSection } from './_sections/profile-section';
import { retiredSectionHref } from './redirects';
import {
  resolveSection,
  retiredSection,
  SETTINGS_SECTIONS,
  type SettingsSectionKey,
} from './sections';

export const dynamic = 'force-dynamic';

const SECTION_DESCRIPTIONS: Record<SettingsSectionKey, string> = {
  profile:
    'Your name and personal details for accurate tax and CPF calculations.',
  data: 'Export your data or back it up with a passphrase.',
  advanced: 'API callers for the investment API.',
  help: 'Questions and answers.',
};

function renderSection(key: SettingsSectionKey, accountName: string | null) {
  switch (key) {
    case 'profile':
      return <ProfileSection accountName={accountName} />;
    case 'data':
      return <DataSection />;
    case 'advanced':
      return <AdvancedSection />;
    case 'help':
      return <HelpSection />;
  }
}

async function loadAccountName(): Promise<string | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) return null;
    const full = user.user_metadata?.full_name;
    const name =
      typeof full === 'string' && full.trim()
        ? full
        : (user.email?.split('@')[0] ?? '');
    return name.trim() || null;
  } catch {
    return null;
  }
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const retired = retiredSection(params.section);
  if (retired) redirect(retiredSectionHref(retired, params));

  const active = resolveSection(params.section);
  const accountName = active === 'profile' ? await loadAccountName() : null;
  const current = SETTINGS_SECTIONS.find((section) => section.key === active);

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <HydrationReady />
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <nav aria-label="Settings sections" className="md:w-52 md:shrink-0">
          <ul className="flex flex-wrap gap-2 md:flex-col md:gap-1">
            {SETTINGS_SECTIONS.map((section) => (
              <li key={section.key}>
                <Link
                  href={`${PAGE_ROUTES.SETTINGS}?section=${section.key}`}
                  aria-current={section.key === active ? 'page' : undefined}
                  className={cn(
                    'block rounded-md px-3 py-1.5 text-sm transition-colors',
                    section.key === active
                      ? 'bg-muted font-medium'
                      : 'text-muted-foreground hover:bg-muted/60'
                  )}
                >
                  {section.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <section
          id={`section-${active}`}
          aria-labelledby="settings-section-title"
          className="min-w-0 flex-1 space-y-4"
        >
          <SectionHeader
            id="settings-section-title"
            title={current?.label ?? ''}
            description={SECTION_DESCRIPTIONS[active]}
          />
          {renderSection(active, accountName)}
        </section>
      </div>
    </div>
  );
}
