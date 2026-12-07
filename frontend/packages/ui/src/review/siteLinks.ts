export const SITE_LINK_LABELS: Readonly<Record<string, string>> = {
  contact: 'Contact',
  imprint: 'Imprint',
  terms: 'Terms',
};

export function siteLinkLabel(type: string): string {
  return SITE_LINK_LABELS[type] ?? type;
}
