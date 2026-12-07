import { fireEvent, screen, waitFor } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { SuppressionList } from '../../src';
import { suppressionProblem } from '../../src/settings/pickers/suppressionInput';
import { ids, refuse, renderWith } from './fixtures';

const entries = { suppressions: [{ id: ids.suppression, kind: 'domain', value: 'spam.example', reason: 'asked', created_at: '2026-12-04T10:02:11Z' }] };

describe('suppression input', () => {
  it('checks each kind', () => {
    expect(suppressionProblem('email', 'anna@shop.example')).toBeNull();
    expect(suppressionProblem('email', 'anna')).toBe('Enter an email address such as name@example.com.');
    expect(suppressionProblem('domain', 'https://www.shop.example/x')).toBeNull();
    expect(suppressionProblem('domain', 'shop')).toBe('Enter a domain or website such as example.com.');
    expect(suppressionProblem('phone', '+36301234567')).toBeNull();
    expect(suppressionProblem('phone', '0630 123')).toBe('Enter the number in international form, such as +36301234567.');
    expect(suppressionProblem('email', '  ')).toBe('Enter what to block.');
  });
});

describe('SuppressionList', () => {
  it('adds an entry with its reason and clears the form', async () => {
    const { calls } = await renderWith(SuppressionList, { handler: () => ({ status: 200, body: 'new' }) });
    await fireEvent.update(screen.getByLabelText('Kind'), 'domain');
    await fireEvent.update(screen.getByLabelText('Value'), 'https://www.Spam.example/');
    await fireEvent.update(screen.getByLabelText('Reason (optional)'), 'asked on the phone');
    await fireEvent.click(screen.getByRole('button', { name: 'Add to do-not-contact' }));
    await waitFor(() =>
      expect(calls).toEqual([{ name: 'add_suppression', body: { p_kind: 'domain', p_value: 'https://www.Spam.example/', p_reason: 'asked on the phone' } }]),
    );
    await waitFor(() => expect((screen.getByLabelText('Value') as HTMLInputElement).value).toBe(''));
  });

  it('validates before calling and shows the server refusal', async () => {
    const { calls } = await renderWith(SuppressionList, { handler: refuse('invalid_suppression') });
    await fireEvent.update(screen.getByLabelText('Value'), 'not an address');
    await fireEvent.click(screen.getByRole('button', { name: 'Add to do-not-contact' }));
    expect(screen.getByText('Enter an email address such as name@example.com.')).toBeTruthy();
    expect(calls).toEqual([]);
    await fireEvent.update(screen.getByLabelText('Value'), 'a@b.example');
    await fireEvent.click(screen.getByRole('button', { name: 'Add to do-not-contact' }));
    expect((await screen.findByRole('alert')).textContent).toContain('This is not a valid email, domain or phone number for the chosen kind.');
  });

  it('lets only the owner lift an entry', async () => {
    await renderWith(SuppressionList, { views: entries });
    await screen.findByText('spam.example');
    expect(screen.queryByRole('button', { name: 'Lift block on spam.example' })).toBeNull();
  });

  it('lifts an entry for the owner after confirmation', async () => {
    const { calls } = await renderWith(SuppressionList, { role: 'owner', views: entries });
    await fireEvent.click(await screen.findByRole('button', { name: 'Lift block on spam.example' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Lift' }));
    await waitFor(() => expect(calls).toEqual([{ name: 'remove_suppression', body: { p_id: ids.suppression } }]));
  });
});
