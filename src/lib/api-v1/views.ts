/**
 * Sealed views. Each name here has a scope `view:<name>:read`, a plaintext schema
 * and a row in the invest_views CHECK; later views are added by their own specs.
 */
export const VIEW_NAMES = ['planning', 'cashflow', 'portfolio', 'tax'] as const;

export type ViewName = (typeof VIEW_NAMES)[number];

export type ViewScope = `view:${ViewName}:read`;

export function isViewName(value: string): value is ViewName {
  return (VIEW_NAMES as readonly string[]).includes(value);
}

export function viewScope(view: ViewName): ViewScope {
  return `view:${view}:read`;
}
