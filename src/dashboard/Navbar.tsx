import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DashboardState } from './state';
import { Icon } from './ui';
import { LiveWire } from './Dashboard';

const CommandPalette = lazy(() => import('./CommandPalette'));

const navigation = [
  ['arena', 'grid', 'Overview'],
  ['problems', 'code', 'Practice'],
  ['upcoming-competitions', 'trophy', 'Contests'],
  ['leaderboard', 'rankings', 'Leaderboard'],
  ['club', 'flag', 'Club']
];

export function Navbar({ state }: { state: DashboardState }) {
  const [isOpen, setOpen] = useState(false);
  const searchKey = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
  const seconds = state.remaining;
  const remaining = seconds == null ? '' : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} remaining`;
  const badge = remaining || (state.phase === 'Live' ? 'Live battle' : state.phase === 'Open' ? 'Entries open' : 'Practice open');
  const currentPage = state.view === 'event-leaderboard' ? 'leaderboard' : state.view;
  const pageLabel = navigation.find(([id]) => id === currentPage)?.[2] ?? 'Overview';
  const profileName = state.profile?.displayName || state.profile?.name;
  const initials = profileName?.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();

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
    <LiveWire state={state} />
    <div className="shell header-inner">
      <div className="workspace-rail">
        <a className="brand" href="#arena" aria-label="NSEC Battleground home">
          <span className="brand-icon"><Icon name="terminal" /></span>
          <span className="brand-name">NSEC Battleground<small>Programming arena</small></span>
        </a>
        <p className="workspace-rail-label">Workspace</p>
        <nav className="header-nav" aria-label="Main navigation">
          {navigation.map(([id, icon, label]) => <a key={id} href={`#${id}`} data-nav={id}
            aria-current={currentPage === id ? 'page' : undefined}>
            <Icon name={icon} />{label}
          </a>)}
        </nav>
      </div>
      <div className="workspace-crumb" aria-hidden="true">Workspace <Icon name="chevron-right" /> <strong>{pageLabel}</strong></div>
      <button id="header-search" type="button" aria-haspopup="dialog" aria-expanded={isOpen} aria-keyshortcuts="Control+K Meta+K"
        aria-label="Open command palette" onClick={() => setOpen(true)}>
        <Icon name="search" /><span>Search problems or actions…</span><kbd aria-hidden="true">{searchKey}</kbd>
      </button>
      <div id="session-badge" className={`session-badge${state.active ? ' active' : ''}${seconds != null && seconds < 300 ? ' overtime' : ''}`}>
        <span className="status-dot" /><span>{badge}</span>
      </div>
      <button id="header-entry" className="button primary" type="button" data-action="arena-entry">{state.active ? 'Resume Battle' : 'Featured Battle'}</button>
      <button className="menu-icon-button" data-menu-open type="button" aria-label="Open menu" aria-controls="site-menu" aria-haspopup="dialog" aria-expanded="false" hidden>
        <span className="avatar" aria-hidden="true">{state.profile?.photo
          ? <img src={state.profile.photo} alt="" /> : initials || <Icon name="terminal" />}</span>
      </button>
    </div>
    {isOpen && <Suspense fallback={null}><CommandPalette problems={state.searchProblems} close={() => setOpen(false)} /></Suspense>}
  </>, document.querySelector('#arena-header')!);
}
