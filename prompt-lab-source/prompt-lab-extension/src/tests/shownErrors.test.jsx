import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { clearShownErrors, latestShownError, useShownError } from '../lib/shownErrors.js';

function Panel({ message, source }) { useShownError(message, source); return null; }
afterEach(() => { cleanup(); clearShownErrors(); });

it('returns the newest error that is still on screen', () => {
  const view = render(<><Panel message="" /><Panel message="Second" /></>);
  expect(latestShownError().message).toBe('Second');
  view.rerender(<><Panel message="First, but newer" source="text" /><Panel message="Second" /></>);
  expect(latestShownError()).toMatchObject({ message: 'First, but newer', privateTexts: ['text'] });
  view.rerender(<><Panel message="" /><Panel message="Second" /></>);
  expect(latestShownError().message).toBe('Second');
  view.unmount();
  expect(latestShownError()).toBeNull();
});
