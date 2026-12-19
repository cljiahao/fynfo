export const SETTINGS_SECTIONS = [
  { key: 'profile', label: 'Profile' },
  { key: 'spending-rules', label: 'Spending rules' },
  { key: 'planner', label: 'Planner assumptions' },
  { key: 'tax-reliefs', label: 'Tax reliefs' },
  { key: 'household', label: 'Household' },
  { key: 'data', label: 'Data' },
  { key: 'advanced', label: 'Advanced' },
  { key: 'help', label: 'Help' },
] as const;

export type SettingsSectionKey = (typeof SETTINGS_SECTIONS)[number]['key'];

export function resolveSection(
  value: string | string[] | undefined
): SettingsSectionKey {
  const raw = Array.isArray(value) ? value[0] : value;
  const match = SETTINGS_SECTIONS.find((section) => section.key === raw);
  return match ? match.key : 'profile';
}
