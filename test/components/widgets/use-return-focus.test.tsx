// @vitest-environment jsdom
import { ConfirmDeleteDialog, TableFrame } from '@/components/widgets';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';

afterEach(cleanup);

/** `rowGoes` says when the row leaves: with the dialog still open, or after. */
function Rows({ rowGoes }: { rowGoes?: 'open' | 'later' }) {
  const [present, setPresent] = useState(true);
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="panel">
      <TableFrame title="Rows">
        {present && (
          <>
            <button onClick={() => setOpen(true)}>Delete row</button>
            <ConfirmDeleteDialog
              open={open}
              onOpenChange={setOpen}
              title="Delete"
              description="Sure?"
              isPending={false}
              onConfirm={() => {
                if (rowGoes === 'open') return setPresent(false);
                setOpen(false);
                setTimeout(() => setPresent(false), 20);
              }}
            />
          </>
        )}
      </TableFrame>
    </section>
  );
}

async function openDialog() {
  const user = userEvent.setup();
  const bin = screen.getByRole('button', { name: 'Delete row' });
  bin.focus();
  await user.keyboard('{Enter}');
  return { user, bin };
}

it('returns focus to the bin when the question is cancelled', async () => {
  render(<Rows />);
  const { user, bin } = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(document.activeElement).toBe(bin));
});

it.each(['open', 'later'] as const)(
  'moves focus to the table when the row goes (%s)',
  async (rowGoes) => {
    render(<Rows rowGoes={rowGoes} />);
    const { user } = await openDialog();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const frame = screen
      .getByRole('heading', { name: 'Rows' })
      .closest('[data-slot="table-frame"]');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete row' })).toBeNull()
    );
    await waitFor(() => expect(document.activeElement).toBe(frame));
  }
);

it('moves focus to the panel when the whole table goes with the row', async () => {
  function LastRow() {
    const [rows, setRows] = useState(true);
    const [open, setOpen] = useState(false);
    return (
      <section aria-label="panel">
        {rows ? (
          <TableFrame>
            <button onClick={() => setOpen(true)}>Delete row</button>
            <ConfirmDeleteDialog
              open={open}
              onOpenChange={setOpen}
              title="Delete"
              description="Sure?"
              isPending={false}
              onConfirm={() => setRows(false)}
            />
          </TableFrame>
        ) : (
          <p>No rows</p>
        )}
      </section>
    );
  }
  render(<LastRow />);
  const { user } = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('region', { name: 'panel' })
    )
  );
});
