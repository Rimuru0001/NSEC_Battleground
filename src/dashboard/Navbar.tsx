import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { type DashboardState, useClock } from './state';
import { Avatar, Icon, initials } from './ui';

const CommandPalette = lazy(() => import('./CommandPalette'));

const navigation = [
  ['arena', 'Arena', 'grid'],
  ['problems', 'Practice', 'code'],
  ['leaderboard', 'Leaderboard', 'trophy']
];

function SessionBadge() {
  const { remaining: seconds = 0 } = useClock();
  const remaining = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} remaining`;
  return <button id="header-entry" className={`button session-badge${seconds < 300 ? ' overtime' : ''}`}
    type="button" data-action="arena-entry" title="Resume Battle">
    <Icon name="timer" /><span id="session-badge">{remaining}</span><Icon name="arrow-right" />
  </button>;
}

export function Navbar({ state }: { state: DashboardState }) {
  const [isOpen, setOpen] = useState(false);
  const searchKey = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  const name = state.profile?.displayName || state.profile?.name;
  const menuLabel = name ? `Open menu for ${name} · ${initials(name)}` : 'Open menu';
  const current = state.view === 'event-leaderboard' ? 'leaderboard' : state.view;

  useEffect(() => {
    const open = () => { if (!document.querySelector('dialog[open]')) setOpen(true); };
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k') return;
      if (document.querySelector('dialog[open]:not(#command-palette)')) return;
      event.preventDefault();
      const dialog = document.querySelector<HTMLDialogElement>('#command-palette[open]');
      if (dialog) dialog.close();
      else open();
    };
    window.addEventListener('keydown', shortcut);
    window.addEventListener('arena:commands', open);
    return () => {
      window.removeEventListener('keydown', shortcut);
      window.removeEventListener('arena:commands', open);
    };
  }, []);

  return createPortal(<>
    <div className="shell header-inner">
      <a className="brand" href="#arena" aria-label="NSEC Battleground home">
        <img src="/assets/favicon.svg" width="36" height="36" alt="" />
        <span><b>NSEC</b> Battleground</span>
      </a>
      <nav className="header-nav" aria-label="Main navigation">
        {navigation.map(([id, label, icon]) => <a key={id} href={`#${id}`} aria-current={current === id ? 'page' : undefined}>
          <Icon name={icon} />{label}
        </a>)}
        <button type="button" data-action="calendar" aria-haspopup="dialog"><Icon name="calendar" />Calendar</button>
      </nav>
      <button id="header-search" type="button" aria-label={`Search arena… ${searchKey} (open command palette)`} aria-haspopup="dialog"
        aria-expanded={isOpen} aria-keyshortcuts="Control+K Meta+K" onClick={() => setOpen(true)}>
        <Icon name="search" /><span>Search arena…</span><kbd aria-hidden="true">{searchKey}</kbd>
      </button>
      {state.active && <SessionBadge />}
      <button className="theme-toggle theme-shortcut" type="button" aria-label="Switch color theme" title="Switch color theme"
        onClick={() => document.querySelector<HTMLButtonElement>('[data-theme-toggle]')?.click()}>
        <span className="theme-moon"><Icon name="moon" /></span>
        <span className="theme-sun"><Icon name="sun" /></span>
      </button>
      <button className="account-trigger" data-menu-open type="button" aria-label={menuLabel} aria-controls="site-menu"
        aria-haspopup="dialog" aria-expanded="false" hidden>
        {name ? <><Avatar name={name} photo={state.profile?.photo} /><Icon name="chevron-down" /></> : <Icon name="menu" />}
      </button>
    </div>
    {isOpen && <Suspense fallback={null}><CommandPalette problems={state.searchProblems} events={state.active ? [] : state.events} close={() => setOpen(false)} /></Suspense>}
  </>, document.querySelector('#arena-header')!);
}
