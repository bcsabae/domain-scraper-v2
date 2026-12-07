export type SuppressionKind = 'email' | 'domain' | 'phone';

export const SUPPRESSION_KINDS: readonly { readonly value: SuppressionKind; readonly label: string }[] = [
  { value: 'email', label: 'Email address' },
  { value: 'domain', label: 'Domain or website' },
  { value: 'phone', label: 'Phone number' },
];

const CHECKS: Readonly<Record<SuppressionKind, { readonly pattern: RegExp; readonly problem: string }>> = {
  email: { pattern: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, problem: 'Enter an email address such as name@example.com.' },
  domain: { pattern: /^(https?:\/\/)?[^\s/@]+\.[^\s/@]+(\/\S*)?$/i, problem: 'Enter a domain or website such as example.com.' },
  phone: { pattern: /^\+[1-9]\d{6,14}$/, problem: 'Enter the number in international form, such as +36301234567.' },
};

export function suppressionProblem(kind: SuppressionKind, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Enter what to block.';
  const check = CHECKS[kind];
  return check.pattern.test(trimmed) ? null : check.problem;
}
