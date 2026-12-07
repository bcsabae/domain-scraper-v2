import type { RestHandler } from '../mockCrm';

export interface ViewFailure {
  readonly failure: { readonly status: number; readonly body: unknown };
}

export type ViewAnswer = readonly unknown[] | ViewFailure | ((url: URL) => readonly unknown[]);

export const viewFailure = (code = 'XX000', message = 'boom'): ViewFailure => ({
  failure: { status: 500, body: { code, message, details: '', hint: null } },
});

export function viewRoutes(views: Readonly<Record<string, ViewAnswer>>, storage: Readonly<Record<string, string>> = {}): RestHandler {
  return (url, init) => {
    if (url.pathname.startsWith('/storage/v1/object/sign/')) {
      const { paths } = JSON.parse(String(init?.body ?? '{}')) as { paths: string[] };
      return {
        status: 200,
        body: paths.map((path) => (storage[path] ? { path, signedURL: storage[path], error: null } : { path, signedURL: null, error: 'not found' })),
      };
    }
    const answer = views[url.pathname.replace('/rest/v1/', '')];
    if (answer === undefined) return undefined;
    if (typeof answer === 'function') return { status: 200, body: answer(url) };
    if ('failure' in answer) return answer.failure;
    return { status: 200, body: answer };
  };
}

export const withCrm = (crm: object) => ({ global: { plugins: [crm as never] } });
