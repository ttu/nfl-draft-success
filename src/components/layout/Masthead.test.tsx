import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Masthead, type MastheadTab } from './Masthead';

function renderMasthead(
  active: MastheadTab,
  options: { teamId?: string; initialEntries?: string[] } = {},
) {
  render(
    <MemoryRouter initialEntries={options.initialEntries ?? ['/']}>
      <Masthead
        active={active}
        teamId={options.teamId}
        dataLastUpdatedDate="2026-08-01"
        onShowInfo={vi.fn()}
        dark={false}
        onToggleDark={vi.fn()}
      />
    </MemoryRouter>,
  );
  return screen
    .getByRole('navigation', { name: 'Primary' })
    .querySelectorAll('button');
}

describe('Masthead', () => {
  it('places Highlights between Rankings and Draft Year when no team is open', () => {
    const labels = Array.from(renderMasthead('rankings'), (b) => b.textContent);

    expect(labels).toEqual([
      'Rankings',
      'Highlights',
      'Draft Year',
      'Position',
      'GMs',
      'Rosters',
      'Building',
    ]);
  });

  it('shows no per-team tabs when a team is open: team pages keep their section tab', () => {
    const labels = Array.from(
      renderMasthead('rankings', { teamId: 'BUF', initialEntries: ['/BUF'] }),
      (b) => b.textContent,
    );

    expect(labels).not.toContain('Team');
    expect(labels).not.toContain('Roster');
  });

  it('scrolls the active tab into view, so a nav too wide to fit never shows it half-cut', () => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      renderMasthead('building', { initialEntries: ['/building'] });

      expect(scrollIntoView).toHaveBeenCalled();
      const target = scrollIntoView.mock.instances[0] as HTMLElement;
      expect(target.textContent).toBe('Building');
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  it('tells CSS how many tab columns to wrap into, so no tab is cut off on a phone', () => {
    const nav = () => screen.getByRole('navigation', { name: 'Primary' });

    renderMasthead('rankings');
    // Seven tabs wrap into two rows of four and three.
    expect(nav().style.getPropertyValue('--nav-cols')).toBe('4');
  });
});
