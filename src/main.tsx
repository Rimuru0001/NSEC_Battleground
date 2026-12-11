import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Dashboard } from './dashboard/Dashboard';
import { Navbar } from './dashboard/Navbar';
import { useDashboard, type DashboardState } from './dashboard/state';

function Toast({ toast }: Pick<DashboardState, 'toast'>) {
  const [dismissed, dismiss] = useState<number>();
  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => dismiss(toast.id), 5000);
    return () => window.clearTimeout(timeout);
  }, [toast]);
  const message = toast && toast.id !== dismissed ? toast.message : '';
  return createPortal(<div className={message ? 'arena-toast' : 'sr-only'} role="status" aria-atomic="true">{message}</div>, document.body);
}

function Arena() {
  const state = useDashboard();
  return <><Navbar state={state} /><Dashboard state={state} /><Toast toast={state.toast} /></>;
}

const root = createRoot(document.querySelector('#arena-view')!);
flushSync(() => root.render(<Arena />));
void Promise.all([import('../js/menu.js'), import('../js/app.js')]);
