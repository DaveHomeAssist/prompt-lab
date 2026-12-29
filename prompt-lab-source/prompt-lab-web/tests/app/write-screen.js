// Shared steps for the hosted Write screen and its header (Q-043). Before the
// first result, Write shows one box and one button; everything else is behind
// the settings button in the box or the header More menu.
export async function openMore(page) {
  const panel = page.locator('#pl-header-more-panel');
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'More actions', exact: true }).click();
  return panel;
}

export async function chooseMore(page, name) {
  const panel = await openMore(page);
  await panel.getByRole('button', { name, exact: typeof name === 'string' }).click();
}

export async function openSettings(page) {
  await chooseMore(page, 'Settings');
  return page.getByRole('dialog', { name: 'Settings', exact: true });
}

/** Open the generation settings inside the box, with every option showing. */
export async function openGenerationSettings(page, { all = true } = {}) {
  const toggle = page.getByTestId('generation-settings-toggle');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const settings = page.getByTestId('write-box-settings');
  const more = settings.getByTestId('more-generation-settings');
  if (all && !(await more.evaluate(el => el.open))) await more.locator(':scope > summary').click();
  return settings;
}
