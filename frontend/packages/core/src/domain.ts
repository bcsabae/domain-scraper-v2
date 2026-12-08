export function normalizeDomain(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\.|[:/?#].*$/g, '');
}

export function isDomain(value: string): boolean {
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value) && !/^[0-9.]+$/.test(value) && !/(^|\.)(localhost|local|internal|lan|home)$/.test(value);
}
