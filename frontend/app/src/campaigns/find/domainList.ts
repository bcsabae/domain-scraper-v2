import { isDomain, normalizeDomain } from '@crm/core';

export interface DomainList {
  readonly domains: readonly string[];
  readonly invalid: readonly string[];
  readonly duplicates: number;
}

export function parseDomainList(text: string): DomainList {
  const domains: string[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  const entries = text
    .split(/\r?\n/)
    .flatMap((line) => line.split(/[,;]/))
    .map((entry) => entry.trim())
    .filter(Boolean);
  for (const entry of entries) {
    const domain = /\s/.test(entry) ? '' : normalizeDomain(entry);
    if (!isDomain(domain)) invalid.push(entry);
    else if (domains.includes(domain)) duplicates += 1;
    else domains.push(domain);
  }
  return { domains, invalid, duplicates };
}
