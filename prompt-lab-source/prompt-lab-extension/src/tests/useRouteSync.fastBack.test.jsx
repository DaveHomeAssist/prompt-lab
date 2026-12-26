import { useState } from 'react';
import { flushSync } from 'react-dom';
import { act, render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { beforeEach, expect, it } from 'vitest';
import useRouteSync from '../hooks/useRouteSync.js';

let openLibrary;

function Harness() {
  const [primaryView, setPrimaryView] = useState('create');
  const [workspaceView, setWorkspaceView] = useState('editor');
  const [runsView, setRunsView] = useState('history');
  useRouteSync({ primaryView, setPrimaryView, workspaceView, setWorkspaceView, runsView, setRunsView });
  openLibrary = () => setWorkspaceView('library');
  return <p data-testid="view">{workspaceView}</p>;
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });

beforeEach(() => { window.history.replaceState(null, '', '#/'); });

it('shows Write when Back arrives before the Library route has rendered', async () => {
  render(<HashRouter><Harness /></HashRouter>);
  await settle();
  await act(async () => {
    flushSync(() => openLibrary());
    expect(window.location.hash).toBe('#/library');
    // Back, in the same task as the push: the router goes from / to / and
    // never renders /library.
    window.history.replaceState({ idx: 0 }, '', '#/');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { idx: 0 } }));
  });
  await settle();
  expect(window.location.hash).toBe('#/');
  expect(screen.getByTestId('view').textContent).toBe('editor');
});
