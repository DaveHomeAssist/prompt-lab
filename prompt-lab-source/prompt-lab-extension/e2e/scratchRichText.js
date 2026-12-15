// One pass over the Scratch markdown toolbar. Callers open Scratch in the
// hosted app or the extension panel, then this proves every formatting
// control, the editor shortcuts, rename, live preview, and reload.

const LINES = 'keep\ntarget\ntail';
const WORD_LINE = 'alpha beta gamma';
const CARET_LINE = 'alpha ';

function rangeOf(value, needle) {
  const start = value.indexOf(needle);
  if (start < 0) throw new Error(`missing ${JSON.stringify(needle)} in ${JSON.stringify(value)}`);
  return { start, end: start + needle.length };
}

function collapsed(value, needle) {
  const start = value.indexOf(needle);
  if (start < 0) throw new Error(`missing caret target ${JSON.stringify(needle)}`);
  return { start, end: start };
}

export async function proveScratchRichText(page, expect, { shot, reopen }) {
  const editor = page.getByRole('textbox', { name: 'Scratchpad', exact: true });
  const toolbar = page.getByRole('toolbar', { name: 'Markdown formatting toolbar' });
  const preview = page.getByLabel('Live Markdown preview');
  const views = page.getByRole('tablist', { name: 'Scratch editor view' });

  await views.getByRole('tab', { name: 'Split', exact: true }).click();
  await expect(preview).toBeVisible();

  async function write(value) {
    await editor.fill(value);
    await expect(editor).toHaveValue(value);
  }

  // Formatting restores the caret on a timer. Wait for that timer before
  // choosing the next selection, or a later control reformats the previous one.
  async function settleEditor() {
    await editor.evaluate(() => new Promise((resolve) => {
      setTimeout(resolve, 0);
    }));
  }

  async function apply(label, span) {
    await editor.evaluate((el, next) => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
      el.dispatchEvent(new Event('select', { bubbles: true }));
    }, span);
    await toolbar.getByRole('button', { name: label, exact: true }).click();
    await settleEditor();
  }

  async function expectFormatted(label, value) {
    await expect(editor, label).toHaveValue(value);
  }

  const wrap = [
    {
      name: 'Bold',
      selected: 'alpha **beta** gamma',
      plain: 'alpha **bold text**',
      preview: (root, selected) => expect(root.locator('strong')).toHaveText(selected ? 'beta' : 'bold text'),
    },
    {
      name: 'Italic',
      selected: 'alpha _beta_ gamma',
      plain: 'alpha _italic text_',
      preview: (root, selected) => expect(root.locator('em')).toHaveText(selected ? 'beta' : 'italic text'),
    },
    {
      name: 'Strikethrough',
      selected: 'alpha ~~beta~~ gamma',
      plain: 'alpha ~~struck text~~',
      preview: (root, selected) => expect(root.locator('del')).toHaveText(selected ? 'beta' : 'struck text'),
    },
    {
      name: 'Underline',
      selected: 'alpha ++beta++ gamma',
      plain: 'alpha ++underlined text++',
      preview: (root, selected) => expect(root.locator('u')).toHaveText(selected ? 'beta' : 'underlined text'),
    },
    {
      name: 'Toggle list',
      selected: 'alpha \n:::toggle Toggle title\nbeta\n:::\n gamma',
      plain: 'alpha \n:::toggle Toggle title\nDetails\n:::\n',
      preview: async (root, selected) => {
        await expect(root.locator('summary')).toHaveText('Toggle title');
        await expect(root.locator('details')).toContainText(selected ? 'beta' : 'Details');
      },
    },
    {
      name: 'Text color Orange',
      selected: 'alpha {orange}beta{/orange} gamma',
      plain: 'alpha {orange}colored text{/orange}',
      preview: (root, selected) => expect(root.locator('.md-color-orange')).toHaveText(selected ? 'beta' : 'colored text'),
    },
    {
      name: 'Inline code',
      selected: 'alpha `beta` gamma',
      plain: 'alpha `code`',
      preview: (root, selected) => expect(root.locator('p code')).toHaveText(selected ? 'beta' : 'code'),
    },
    {
      name: 'Link',
      selected: 'alpha [beta](https://) gamma',
      plain: 'alpha [link text](https://)',
      preview: async (root, selected) => {
        const link = root.locator('a');
        await expect(link).toHaveText(selected ? 'beta' : 'link text');
        await expect(link).toHaveAttribute('href', 'https://');
      },
    },
    {
      name: 'Code block',
      selected: 'alpha \n```\nbeta\n```\n gamma',
      plain: 'alpha \n```\ncode block\n```\n',
      preview: (root, selected) => expect(root.locator('pre code')).toHaveText(selected ? 'beta' : 'code block'),
    },
  ];

  for (const control of wrap) {
    await write(WORD_LINE);
    await apply(control.name, rangeOf(WORD_LINE, 'beta'));
    await expectFormatted(`${control.name} around a selection`, control.selected);
    await control.preview(preview, true);

    await write(CARET_LINE);
    await apply(control.name, { start: CARET_LINE.length, end: CARET_LINE.length });
    await expectFormatted(`${control.name} with no selection`, control.plain);
    await control.preview(preview, false);
  }

  const lines = [
    {
      name: 'Heading 1',
      selected: 'keep\n# target\n# tail',
      plain: 'keep\n# target\ntail',
      preview: async (root, selected) => {
        await expect(root.locator('h1')).toHaveText(selected ? ['target', 'tail'] : 'target');
      },
    },
    {
      name: 'Heading',
      selected: 'keep\n## target\n## tail',
      plain: 'keep\n## target\ntail',
      preview: async (root, selected) => {
        await expect(root.locator('h2')).toHaveText(selected ? ['target', 'tail'] : 'target');
      },
    },
    {
      name: 'Bullet list',
      selected: 'keep\n- target\n- tail',
      plain: 'keep\n- target\ntail',
      preview: async (root, selected) => {
        await expect(root.locator('li')).toHaveText(selected ? ['target', 'tail'] : 'target');
      },
    },
    {
      name: 'Numbered list',
      selected: 'keep\n1. target\n2. tail',
      plain: 'keep\n1. target\ntail',
      preview: async (root, selected) => {
        await expect(root.locator('ol li')).toHaveText(selected ? ['target', 'tail'] : 'target');
      },
    },
    {
      name: 'Task list',
      selected: 'keep\n- [ ] target\n- [ ] tail',
      plain: 'keep\n- [ ] target\ntail',
      preview: async (root, selected) => {
        const items = root.locator('li');
        await expect(items).toHaveCount(selected ? 2 : 1);
        await expect(items.nth(0)).toContainText('target');
        if (selected) await expect(items.nth(1)).toContainText('tail');
      },
    },
    {
      name: 'Blockquote',
      selected: 'keep\n> target\n> tail',
      plain: 'keep\n> target\ntail',
      preview: async (root, selected) => {
        await expect(root.locator('blockquote')).toHaveText(selected ? ['target', 'tail'] : 'target');
      },
    },
  ];

  for (const control of lines) {
    await write(LINES);
    await apply(control.name, { start: LINES.indexOf('target'), end: LINES.length });
    await expectFormatted(`${control.name} on a selection`, control.selected);
    await control.preview(preview, true);

    await write(LINES);
    await apply(control.name, collapsed(LINES, 'target'));
    await expectFormatted(`${control.name} with no selection`, control.plain);
    await control.preview(preview, false);
  }

  await write(CARET_LINE);
  await apply('Insert date', { start: CARET_LINE.length, end: CARET_LINE.length });
  const dated = await editor.inputValue();
  const dateLine = dated.split('\n---\n')[1]?.split('\n')[0];
  expect(dateLine, 'date separator with no selection').toBeTruthy();
  await expect(preview.locator('hr')).toHaveCount(1);
  await expect(preview).toContainText(dateLine);

  await write(WORD_LINE);
  await apply('Insert date', rangeOf(WORD_LINE, 'beta'));
  const datedSelection = await editor.inputValue();
  expect(datedSelection, 'date separator keeps the selection').toContain(`\n---\n${dateLine}\n\nbeta`);
  await expect(preview.locator('hr')).toHaveCount(1);
  await expect(preview).toContainText('beta');

  const shortcuts = [
    { keys: 'Control+b', label: 'Bold', value: WORD_LINE, span: rangeOf(WORD_LINE, 'beta'), expected: 'alpha **beta** gamma' },
    { keys: 'Control+i', label: 'Italic', value: WORD_LINE, span: rangeOf(WORD_LINE, 'beta'), expected: 'alpha _beta_ gamma' },
    { keys: 'Control+k', label: 'Link', value: WORD_LINE, span: rangeOf(WORD_LINE, 'beta'), expected: 'alpha [beta](https://) gamma' },
    { keys: 'Tab', label: 'Indent', value: WORD_LINE, span: rangeOf(WORD_LINE, 'beta'), expected: 'alpha   beta gamma' },
    { keys: 'Tab', label: 'Indent with no selection', value: 'alpha', span: { start: 5, end: 5 }, expected: 'alpha  ' },
  ];
  for (const shortcut of shortcuts) {
    await write(shortcut.value);
    await editor.evaluate((el, next) => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    }, shortcut.span);
    await editor.press(shortcut.keys);
    await settleEditor();
    await expectFormatted(shortcut.label, shortcut.expected);
  }

  await write('alpha');
  await editor.evaluate((el) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
  await editor.press('Control+Shift+D');
  await settleEditor();
  const shortcutDate = (await editor.inputValue()).split('\n---\n')[1]?.split('\n')[0];
  expect(shortcutDate, 'date shortcut').toBeTruthy();
  await expect(preview.locator('hr')).toHaveCount(1);
  await expect(preview).toContainText(shortcutDate);

  await write('Launch checklist\nShip the toolbar\nQuote this\nTask this');
  await apply('Heading', rangeOf('Launch checklist\nShip the toolbar\nQuote this\nTask this', 'Launch checklist'));
  let gallery = await editor.inputValue();
  await apply('Bold', rangeOf(gallery, 'Ship the toolbar'));
  gallery = await editor.inputValue();
  await apply('Blockquote', rangeOf(gallery, 'Quote this'));
  gallery = await editor.inputValue();
  await apply('Task list', rangeOf(gallery, 'Task this'));
  const composed = [
    '## Launch checklist',
    '**Ship the toolbar**',
    '> Quote this',
    '- [ ] Task this',
  ].join('\n');
  await expectFormatted('composed note', composed);
  await expect(preview.locator('h2')).toHaveText('Launch checklist');
  await expect(preview.locator('strong')).toHaveText('Ship the toolbar');
  await expect(preview.locator('blockquote')).toHaveText('Quote this');
  await expect(preview.locator('li')).toContainText('Task this');
  await shot('preview');

  await page.getByTestId('scratch-note-title').dblclick();
  const titleDialog = page.getByRole('dialog', { name: 'Rename scratch note' });
  await expect(titleDialog).toBeVisible();
  await titleDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(titleDialog).toBeHidden();

  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename scratch note' });
  await dialog.getByLabel('Note name').fill('Field notes');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 2, name: 'Field notes' })).toBeVisible();
  await expect(page.getByTestId('scratch-save-status')).toHaveAttribute('data-save-state', /saved|idle/);

  await reopen();
  await views.getByRole('tab', { name: 'Split', exact: true }).click();
  await expect(editor).toHaveValue(composed);
  await expect(page.getByRole('heading', { level: 2, name: 'Field notes' })).toBeVisible();
  await expect(preview.locator('h2')).toHaveText('Launch checklist');
  await expect(preview.locator('strong')).toHaveText('Ship the toolbar');
  await expect(preview.locator('blockquote')).toHaveText('Quote this');
  await expect(preview.locator('li')).toContainText('Task this');
  await shot('reload');
}
