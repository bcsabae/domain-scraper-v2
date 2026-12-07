import { fireEvent, render, screen } from '@testing-library/vue';
import { describe, expect, it } from 'vitest';
import { SettingsUnsavedDialog } from '../../src';

describe('SettingsUnsavedDialog', () => {
  it('names the sections with unsaved changes', async () => {
    const { emitted } = render(SettingsUnsavedDialog, { props: { open: true, sections: ['Stages', 'Rules'] } });
    expect(await screen.findByText('Stages')).toBeTruthy();
    expect(screen.getByText('Rules')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(emitted('save')).toHaveLength(1);
  });

  it('does not offer a save that cannot work', async () => {
    render(SettingsUnsavedDialog, { props: { open: true, sections: ['Rules'], blocked: true } });
    expect((await screen.findByRole('alert')).textContent).toContain('Fix them first, or discard them.');
    expect((screen.getByRole('button', { name: 'Save and continue' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
