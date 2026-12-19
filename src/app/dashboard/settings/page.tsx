import { PageHeader, SectionHeader } from '@/components/widgets';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { cn } from '@/lib/utils';
import Link from 'next/link';
import { AdvancedSection } from './_sections/advanced-section';
import { HelpSection } from './_sections/help-section';
import { HouseholdSection } from './_sections/household-section';
import { PlannerSection } from './_sections/planner-section';
import { DataSection, ProfileSection } from './_sections/profile-section';
import { SpendingRulesSection } from './_sections/spending-rules-section';
import { TaxReliefsSection } from './_sections/tax-reliefs-section';
import {
  resolveSection,
  SETTINGS_SECTIONS,
  type SettingsSectionKey,
} from './sections';

export const dynamic = 'force-dynamic';

const SECTION_DESCRIPTIONS: Record<SettingsSectionKey, string> = {
  profile: 'Your personal details for accurate tax and CPF calculations.',
  'spending-rules': 'Recurring expenses, card mapping and merchant rules.',
  planner: 'Savings targets, giving and the freedom projection.',
  'tax-reliefs': 'Deductions that feed your tax estimate.',
  household: 'Create or join a household and set your display name.',
  data: 'Export your data or back it up with a passphrase.',
  advanced: 'API callers and the investment journal.',
  help: 'Questions and answers.',
};

function renderSection(key: SettingsSectionKey) {
  switch (key) {
    case 'profile':
      return <ProfileSection />;
    case 'spending-rules':
      return <SpendingRulesSection />;
    case 'planner':
      return <PlannerSection />;
    case 'tax-reliefs':
      return <TaxReliefsSection />;
    case 'household':
      return <HouseholdSection />;
    case 'data':
      return <DataSection />;
    case 'advanced':
      return <AdvancedSection />;
    case 'help':
      return <HelpSection />;
  }
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  const active = resolveSection((await searchParams).section);
  const current = SETTINGS_SECTIONS.find((section) => section.key === active);

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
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
          {renderSection(active)}
        </section>
      </div>
    </div>
  );
}
