// @vitest-environment jsdom
import { RowActions } from '@/components/widgets';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

describe('RowActions', () => {
  it('shows edit then delete, named and reachable from the keyboard', async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(
      <RowActions
        edit={{ label: 'Edit trade', onClick: onEdit }}
        remove={{ label: 'Delete trade', onClick: onDelete }}
      />
    );
    const [edit, remove] = screen.getAllByRole('button');
    expect(edit).toHaveAccessibleName('Edit trade');
    expect(remove).toHaveAccessibleName('Delete trade');
    expect(edit).toHaveClass('pointer-coarse:size-11');

    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('disables each button on its own', async () => {
    const onDelete = vi.fn();
    render(
      <RowActions
        edit={{ label: 'Edit', onClick: vi.fn() }}
        remove={{ label: 'Delete', onClick: onDelete, disabled: true }}
      />
    );
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
    const remove = screen.getByRole('button', { name: 'Delete' });
    expect(remove).toBeDisabled();
    await userEvent.click(remove);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('renders only the actions a table has', () => {
    render(<RowActions remove={{ label: 'Remove', onClick: vi.fn() }} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
