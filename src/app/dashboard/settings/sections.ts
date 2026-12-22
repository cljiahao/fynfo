export const SETTINGS_SECTIONS = [
  { key: 'profile', label: 'Profile' },
  { key: 'data', label: 'Data' },
  { key: 'advanced', label: 'Advanced' },
  { key: 'help', label: 'Help' },
] as const;

export type SettingsSectionKey = (typeof SETTINGS_SECTIONS)[number]['key'];

/** Sections that moved to other pages; old bookmarks resolve through these. */
export const RETIRED_SECTIONS = [
  'spending-rules',
  'planner',
  'tax-reliefs',
  'household',
] as const;

export type RetiredSectionKey = (typeof RETIRED_SECTIONS)[number];

export function resolveSection(
  value: string | string[] | undefined
): SettingsSectionKey {
  const raw = Array.isArray(value) ? value[0] : value;
  const match = SETTINGS_SECTIONS.find((section) => section.key === raw);
  return match ? match.key : 'profile';
}

export function retiredSection(
  value: string | string[] | undefined
): RetiredSectionKey | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return RETIRED_SECTIONS.find((section) => section === raw) ?? null;
}
