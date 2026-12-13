import { Command } from 'cmdk';
import { useLayoutEffect, useRef, useState } from 'react';
import { arenaActions, type Battle, type Problem } from './state';
import { Icon } from './ui';

interface PaletteCommand {
  id: string;
  label: string;
  icon: string;
  words: string;
  run(): void;
}

const destinations = [
  { id: 'arena', label: 'Go to Arena', icon: 'grid' },
  { id: 'problems', label: 'Browse practice problems', icon: 'code' },
  { id: 'upcoming-competitions', label: 'View contest schedule', icon: 'calendar' },
  { id: 'leaderboard', label: 'View Leaderboard', icon: 'trophy' },
  { id: 'event-leaderboard', label: 'View Event Rankings', icon: 'flag' },
  { id: 'club', label: 'About the club', icon: 'users' }
];

export default function CommandPalette({ problems, events, close }: { problems: Problem[]; events: Battle[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');

  useLayoutEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);

  const commands: PaletteCommand[] = [
    ...destinations.map(({ id, label, icon }) => ({ id, label, icon, words: label, run: () => { window.location.hash = id; } })),
    {
      id: 'calendar', label: 'Open contest calendar', icon: 'calendar', words: 'contest calendar schedule upcoming',
      run: () => document.querySelector<HTMLButtonElement>('.header-nav [data-action="calendar"]')?.click()
    },
    {
      id: 'theme', label: 'Switch color theme', icon: 'layers', words: 'theme light dark appearance',
      run: () => document.querySelector<HTMLButtonElement>('[data-theme-toggle]')?.click()
    }
  ];
  const normalized = query.trim().toLowerCase();
  const terms = normalized.split(/\s+/).filter(Boolean);
  const matches = (words: string) => terms.every(term => words.toLowerCase().includes(term));
  const relevant = commands.filter(item => matches(item.words));
  const matchingEvents = normalized ? events.filter(event => matches(event.title + ' contest')).slice(0, 5) : [];
  const matchingProblems = normalized ? problems.filter(problem => matches([problem.title, problem.difficulty, ...problem.tags].join(' '))).slice(0, 8) : [];

  function select(run: () => void) {
    dialog.current?.close();
    close();
    run();
  }

  return <dialog ref={dialog} id="command-palette" aria-labelledby="command-title" aria-modal="true" onClose={close}
    onClick={event => { if (event.target === dialog.current) dialog.current?.close(); }}>
    <Command label="Search and navigate" shouldFilter={false} loop>
      <h2 id="command-title" className="sr-only">Command palette</h2>
      <div className="command-input">
        <Icon name="search" />
        <Command.Input ref={input} value={query} onValueChange={setQuery} placeholder="Search contests, problems, or actions…" />
        <button type="button" className="button subtle" aria-label="Close command palette" onClick={() => dialog.current?.close()}>Esc</button>
      </div>
      <Command.List>
        {relevant.length > 0 && <Command.Group heading="Actions">
          {relevant.map(item => <Command.Item key={item.id} value={item.id} onSelect={() => select(item.run)}>
            <Icon name={item.icon} />{item.label}
          </Command.Item>)}
        </Command.Group>}
        {matchingEvents.length > 0 && <Command.Group heading="Contests">
          {matchingEvents.map(event => <Command.Item key={event.id} value={`contest-${event.id}`}
            onSelect={() => select(() => arenaActions.openEvent(event.id))}>
            <Icon name="flag" /><span>{event.title}</span>
          </Command.Item>)}
        </Command.Group>}
        {matchingProblems.length > 0 && <Command.Group heading="Problems">
          {matchingProblems.map(problem => <Command.Item key={problem.id} value={`problem-${problem.id}`}
            onSelect={() => select(() => { window.location.hash = `solve/${problem.id}`; })}>
            <Icon name="code" /><span>{problem.title}</span><small>{problem.difficulty}</small>
          </Command.Item>)}
        </Command.Group>}
        {normalized && <Command.Item value="search-archive" onSelect={() => select(() => arenaActions.searchArchive(query.trim()))}>
          <Icon name="search" />Search the Problem Archive
        </Command.Item>}
      </Command.List>
    </Command>
  </dialog>;
}
