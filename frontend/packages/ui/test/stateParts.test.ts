import { fireEvent, render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { CrmError } from '@crm/core';
import { StateView, StatusChip } from '../src';

describe('StateView', () => {
  it('shows loading first', () => {
    render(StateView, { props: { loading: true, error: new CrmError('unknown', 'x', 'y'), empty: true }, slots: { default: 'content' } });
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect(screen.queryByText('content')).toBeNull();
  });

  it('shows the error with a retry', async () => {
    const { emitted } = render(StateView, { props: { error: new CrmError('not_found', 'P0002', 'company_not_found') }, slots: { default: 'content' } });
    expect(screen.getByRole('alert').textContent).toContain('This company no longer exists');
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(emitted('retry')).toHaveLength(1);
  });

  it('shows the empty text', () => {
    render(StateView, { props: { empty: true, emptyText: 'No leads yet.' }, slots: { default: 'content' } });
    expect(screen.getByText('No leads yet.')).toBeTruthy();
  });

  it('shows the content otherwise', () => {
    render(StateView, { props: { empty: false }, slots: { default: 'content' } });
    expect(screen.getByText('content')).toBeTruthy();
  });
});

describe('StatusChip', () => {
  it.each([
    [null, 'Not run'],
    ['queued', 'Waiting'],
    ['running', 'Running'],
    ['done', 'Done'],
    ['empty', 'Empty'],
    ['failed', 'Failed'],
    ['dead', 'Gave up'],
    ['cancelled', 'Cancelled'],
  ])('%s reads as %s', (status, text) => {
    render(StatusChip, { props: { status } });
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('offers a retry only when failed and retryable', async () => {
    const { emitted, rerender } = render(StatusChip, { props: { status: 'done', label: 'Crawl', retryable: true } });
    expect(screen.queryByRole('button')).toBeNull();
    await rerender({ status: 'failed', error: 'blocked' });
    await fireEvent.click(screen.getByRole('button', { name: 'Retry Crawl' }));
    expect(emitted('retry')).toHaveLength(1);
  });
});
