export interface NamedRecord {
  readonly id: string;
  readonly name: string;
}

export function nameClash(records: readonly NamedRecord[], name: string, selfId: string | null, noun: string): string | null {
  const wanted = name.trim();
  if (!wanted || !records.some((record) => record.id !== selfId && record.name.trim() === wanted)) return null;
  const article = /^[aeiou]/i.test(noun) ? 'An' : 'A';
  return selfId ? `Another ${noun} is already called "${wanted}".` : `${article} ${noun} called "${wanted}" already exists. Pick it above to edit it.`;
}
