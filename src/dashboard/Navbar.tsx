import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DashboardState } from './state';
import { Icon } from './ui';

const CommandPalette = lazy(() => import('./CommandPalette'));

const navigation = [
  ['arena', 'Arenas'],
  ['problems', 'Practice'],
  ['leaderboard', 'Leaderboard'],
  ['event-leaderboard', 'Event Rankings'],
  ['club', 'Club']
];

export function Navbar({ state }: { state: DashboardState }) {
  const [isOpen, setOpen] = useState(false);
  const searchKey = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  const seconds = state.remaining;
  const remaining = seconds == null ? '' : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} remaining`;
  const badge = remaining || (state.phase === 'Live' ? 'Live battle' : state.phase === 'Open' ? 'Entries open' : 'Practice open');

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
        <span className="brand-icon" aria-hidden="true">N</span>
        <span className="brand-wordmark"><span className="brand-name">NSEC Battleground</span><small>CSE • Season 04</small></span>
      </a>
      <nav className="header-nav" aria-label="Main navigation">
        {navigation.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={state.view === id ? 'page' : undefined}>{label}</a>)}
      </nav>
      <button id="header-search" type="button" aria-haspopup="dialog" aria-expanded={isOpen} aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}>
        <Icon name="search" /><span>Search problems or actions…</span><kbd aria-hidden="true">{searchKey}</kbd>
      </button>
      <div id="session-badge" className={`session-badge${state.active ? ' active' : ''}${seconds != null && seconds < 300 ? ' overtime' : ''}`}>
        <span className="status-dot" /><span>{badge}</span>
      </div>
      <button id="header-entry" className="button secondary" type="button" data-action="arena-entry">{state.active ? 'Resume Battle' : 'Featured Battle'}</button>
      <button className="menu-icon-button" data-menu-open type="button" aria-label="Open menu" aria-controls="site-menu" aria-haspopup="dialog" aria-expanded="false" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
      </button>
    </div>
    {isOpen && <Suspense fallback={null}><CommandPalette problems={state.searchProblems} close={() => setOpen(false)} /></Suspense>}
  </>, document.querySelector('#arena-header')!);
}
