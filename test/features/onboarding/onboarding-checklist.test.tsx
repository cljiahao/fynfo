// @vitest-environment jsdom
import {
  OnboardingChecklist,
  type OnboardingItem,
} from '@/features/onboarding';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';

function items(done: [boolean, boolean, boolean]): OnboardingItem[] {
  return [
    {
      id: 'snapshot',
      label: 'Add your first snapshot',
      href: '/dashboard/wealth?add=snapshot',
      done: done[0],
    },
    {
      id: 'salary',
      label: 'Add your first salary record',
      href: '/dashboard/income?add=record',
      done: done[1],
    },
    {
      id: 'expense',
      label: 'Add your first expense',
      href: '/dashboard/spending?add=manual',
      done: done[2],
    },
  ];
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it('links each open step to its add flow', () => {
  render(<OnboardingChecklist items={items([false, false, false])} />);
  expect(
    screen
      .getByRole('link', { name: 'Add your first snapshot' })
      .getAttribute('href')
  ).toBe('/dashboard/wealth?add=snapshot');
  expect(
    screen
      .getByRole('link', { name: 'Add your first salary record' })
      .getAttribute('href')
  ).toBe('/dashboard/income?add=record');
  expect(
    screen
      .getByRole('link', { name: 'Add your first expense' })
      .getAttribute('href')
  ).toBe('/dashboard/spending?add=manual');
  expect(screen.getByText('0 of 3 done')).toBeTruthy();
});

it('drops the link for completed steps and counts progress', () => {
  render(<OnboardingChecklist items={items([true, false, false])} />);
  expect(
    screen.queryByRole('link', { name: 'Add your first snapshot' })
  ).toBeNull();
  expect(screen.getByText('1 of 3 done')).toBeTruthy();
});

it('hides itself once every step is done', () => {
  const { container } = render(
    <OnboardingChecklist items={items([true, true, true])} />
  );
  expect(container.firstChild).toBeNull();
});

it('remembers dismissal across remounts', () => {
  render(<OnboardingChecklist items={items([false, false, false])} />);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByText('Get started')).toBeNull();
  expect(localStorage.getItem('fynfo-onboarding-dismissed')).toBe('true');
  cleanup();
  render(<OnboardingChecklist items={items([false, false, false])} />);
  expect(screen.queryByText('Get started')).toBeNull();
});
