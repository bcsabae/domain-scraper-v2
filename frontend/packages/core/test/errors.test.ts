import { describe, expect, it } from 'vitest';
import { CrmError, errorReasonOf, toCrmError } from '../src';

describe('toCrmError', () => {
  it('reads a product error', () => {
    const error = toCrmError({ code: '22023', message: 'empty_placeholder', details: 'greeting_name', hint: null });
    expect(error).toMatchObject({ kind: 'invalid', code: '22023', reason: 'empty_placeholder', details: 'greeting_name' });
    expect(error.userMessage).toBe('The template needs values that this lead does not have yet.');
  });

  it.each([
    ['42501', 'not_a_member', 'forbidden'],
    ['P0002', 'company_not_found', 'not_found'],
    ['55000', 'send_in_progress', 'retry_later'],
    ['PGRST301', 'JWT expired', 'auth'],
    ['PGRST116', 'JSON object requested, multiple (or no) rows returned', 'not_found'],
  ])('classifies %s as %s', (code, message, kind) => {
    expect(toCrmError({ code, message }).kind).toBe(kind);
  });

  it('keeps a database message that is not a product code for debugging only, never as details', () => {
    const error = toCrmError({ code: '23514', message: 'new row for relation "segments" violates check constraint' });
    expect(error).toMatchObject({ kind: 'invalid', reason: '23514', details: '' });
    expect(error.debugMessage).toContain('violates check constraint');
    expect(error.userMessage).toBe('This cannot be done with these values.');
  });

  it('keeps server details only for the reasons whose details are documented for the user', () => {
    expect(toCrmError({ code: '22023', message: 'unknown_campaign_stage', details: 'won' }).details).toBe('won');
    const raw = toCrmError({ code: '22023', message: 'invalid_field_value', details: 'revenue expects number' });
    expect(raw.details).toBe('');
    expect(raw.debugMessage).toBe('revenue expects number');
  });

  it('reads the reason at the start of a worker error text', () => {
    expect(errorReasonOf('send_in_progress: try later')).toBe('send_in_progress');
    expect(errorReasonOf('Gmail said: 500 Internal error')).toBeNull();
    expect(errorReasonOf(null)).toBeNull();
  });

  it('falls back to a message per kind for unknown codes', () => {
    expect(toCrmError({ code: 'P0002', message: 'widget_not_found' }).userMessage).toBe('This record no longer exists. Reload the list.');
  });

  it('reads auth errors', () => {
    expect(toCrmError({ name: 'AuthApiError', status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' }))
      .toMatchObject({ kind: 'auth', reason: 'invalid_credentials' });
    expect(toCrmError({ name: 'AuthSessionMissingError', status: 401, message: 'Auth session missing!' }))
      .toMatchObject({ kind: 'auth', reason: 'session_expired' });
  });

  it('reads network failures', () => {
    expect(toCrmError(new TypeError('Failed to fetch')).kind).toBe('network');
    expect(toCrmError({ code: '', message: 'TypeError: Failed to fetch' }).kind).toBe('network');
  });

  it('passes a CrmError through', () => {
    const error = new CrmError('invalid', 'client', 'x');
    expect(toCrmError(error)).toBe(error);
  });
});

describe('auth error details', () => {
  it('only a wrong password reads as wrong credentials', () => {
    expect(toCrmError({ name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }))
      .toMatchObject({ kind: 'auth', reason: 'session_expired' });
  });

  it('an auth network failure reads as a network error', () => {
    expect(toCrmError({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' })).toMatchObject({ kind: 'network' });
  });

  it('has a sentence for the documented campaign and deal codes', () => {
    for (const reason of ['campaign_closed', 'stage_in_use', 'use_close_deal', 'won_required', 'merge_into_self', 'segment_not_static']) {
      expect(toCrmError({ code: '22023', message: reason }).userMessage).not.toBe('This cannot be done with these values.');
    }
  });
});
