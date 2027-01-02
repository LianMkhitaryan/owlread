<script lang="ts">
  // Popup (architecture 9), low vision first: the per-site switch and the text size, with the other
  // text settings under More settings. Each change is saved at once, so open pages update live (7).
  // Light or dark follows the system setting.
  import {
    layersFor,
    RANGES,
    resolveSettings,
    updateProfile,
    updateSite,
    type EditContext,
    type Settings,
    type StoredData,
  } from '@owlread/engine';
  import { onMount, tick } from 'svelte';
  import Choice from './Choice.svelte';
  import { formatNumber, t } from '../../lib/i18n';
  import { allowAllSites, currentPage, openInTab, reloadTab, targetTabId, type Page } from '../../lib/page';
  import { editContext, loadData, onDataChanged, updateData, type LoadedData } from '../../lib/storage';

  type Change = (data: StoredData, context: EditContext) => StoredData;
  type TextPatch = Partial<Settings['text']>;

  const SIZE_STEP = 10;

  // undefined until the tab and the stored data are read.
  let page = $state<Page>();
  let loaded = $state<LoadedData>();
  let loadFailed = $state(false);
  let size = $state(100);
  let saveFailed = $state(false);
  // The answer to the last access request, if any.
  let access = $state<'granted' | 'refused'>();
  // A permission request or a reload is under way: further clicks are ignored.
  let busy = $state(false);
  // Which screen of the popup is shown, and where focus goes when it changes (9).
  let view = $state<'home' | 'more'>('home');
  let moreButton = $state<HTMLButtonElement>();
  let moreHeading = $state<HTMLHeadingElement>();
  async function show(next: 'home' | 'more'): Promise<void> {
    view = next;
    await tick();
    (next === 'more' ? moreHeading : moreButton)?.focus();
  }
  // Values just chosen, shown at once until the saved data comes back (or a failed save clears them).
  let siteDraft = $state<{ host: string; on: boolean }>();
  let textDraft = $state<TextPatch>({});

  const resolved = $derived(loaded && page?.kind === 'site' ? resolveSettings(layersFor(loaded.data, page.host)) : undefined);
  const writable = $derived(loaded?.writable === true);
  // Settings for all sites (no host, so no site overrides): what More settings shows and changes.
  const allSites = $derived(loaded ? { ...resolveSettings(layersFor(loaded.data, '')).settings.text, ...textDraft } : undefined);
  // A value just chosen for another site (the settings tab followed its tab elsewhere) is not shown.
  const siteOn = $derived(
    siteDraft && page?.kind === 'site' && siteDraft.host === page.host ? siteDraft.on : (resolved?.settings.enabled ?? true),
  );

  // Changes waiting to be saved, one per control, so dragging the slider saves only its latest value.
  // Not shown on screen, so it needs no Svelte reactivity.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const pending = new Map<string, Change>();
  let saving = false;

  async function refresh(): Promise<void> {
    try {
      loaded = await loadData();
    } catch {
      loadFailed = true;
      return;
    }
    // No host: no site overrides, so this is the size for all sites. While saving, the shown size
    // stays the one the user just chose.
    if (saving) return;
    size = resolveSettings(layersFor(loaded.data, '')).settings.text.sizePercent;
    siteDraft = undefined;
    textDraft = {};
  }

  async function save(control: string, change: Change): Promise<void> {
    pending.set(control, change);
    if (saving) return;
    saving = true;
    try {
      while (pending.size > 0) {
        const changes = [...pending.values()];
        pending.clear();
        const context = await editContext();
        if (!(await updateData((data) => changes.reduce((next, apply) => apply(next, context), data)))) saveFailed = true;
      }
    } catch {
      saveFailed = true;
      // Dropped with the failed round, so they never ride along with a later save.
      pending.clear();
    } finally {
      saving = false;
    }
    // Storage is unchanged after a failure, so show the saved values again.
    if (saveFailed) await refresh();
  }

  async function setSiteOn(on: boolean): Promise<void> {
    if (page?.kind !== 'site' || page.private) return;
    const shown = page.host;
    // In a settings tab, the tab it is for may have moved to another site: check first, and only
    // save for the site on screen.
    if (inTab) {
      const now = await readPage();
      if (now.kind !== 'site' || now.private || now.host !== shown) return;
    }
    siteDraft = { host: shown, on };
    void save('site', (data, context) => updateSite(data, shown, { enabled: on }, context));
  }

  function setSize(value: number): void {
    const clamped = Math.min(RANGES.sizePercent.max, Math.max(RANGES.sizePercent.min, value));
    if (!writable || clamped === size) return;
    size = clamped;
    const sizePercent = size;
    void save('size', (data, context) => updateProfile(data, { text: { sizePercent } }, context));
  }

  /** Saves text settings for all sites, in the active profile. */
  function setText(control: string, patch: TextPatch): void {
    if (!writable) return;
    textDraft = { ...textDraft, ...patch };
    void save(control, (data, context) => updateProfile(data, { text: patch }, context));
  }

  // One step down or up, snapped to steps of 10, so a stored size such as 135 goes to 130 or 140.
  const stepDown = (): void => setSize(Math.ceil(size / SIZE_STEP) * SIZE_STEP - SIZE_STEP);
  const stepUp = (): void => setSize(Math.floor(size / SIZE_STEP) * SIZE_STEP + SIZE_STEP);

  async function allow(): Promise<void> {
    if (busy) return;
    busy = true;
    // Cleared first, so a repeated answer is still a change that screen readers announce.
    access = undefined;
    try {
      access = (await allowAllSites()) ? 'granted' : 'refused';
    } catch {
      access = 'refused';
    } finally {
      busy = false;
    }
  }

  async function reload(tabId: number): Promise<void> {
    if (busy) return;
    busy = true;
    await reloadTab(tabId).catch(() => {});
    if (!inTab) {
      window.close();
      return;
    }
    // In a tab of its own it stays open, showing the reloaded page, with focus on its switch (9).
    busy = false;
    access = undefined;
    await readPage();
    await tick();
    document.querySelector<HTMLElement>('[role="switch"]')?.focus();
  }

  // Opened in a tab of its own (popup.html?tab=<id>), it has room for everything and never moves.
  const inTab = targetTabId() !== undefined;

  // The tab's page, read again whenever a settings tab is shown, as its tab may have moved to another
  // site or closed meanwhile.
  let reads = 0;
  function readPage(): Promise<Page> {
    const read = ++reads;
    return currentPage()
      .catch((): Page => ({ kind: 'unreachable' }))
      .then((result) => {
        // Reads can finish out of order: only the latest one is shown.
        if (read === reads) page = result;
        return result;
      });
  }

  // The browser's popup window has a size limit (about 800 × 600): when the popup is bigger, as at
  // 200% zoom, it opens in a tab of its own instead, so nothing is cut off (9).
  async function fitOrOpenInTab(): Promise<void> {
    if (inTab) return;
    await tick();
    // The browser resizes the popup window to its content a little later: wait two frames, and if it
    // still looks too big, give it up to 250 ms to grow before deciding.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = document.documentElement;
    const overflows = (): boolean => root.scrollHeight > window.innerHeight + 1 || root.scrollWidth > window.innerWidth + 1;
    if (overflows()) {
      await new Promise((resolve) => {
        window.addEventListener('resize', resolve, { once: true });
        setTimeout(resolve, 250);
      });
    }
    const fits = !overflows();
    if (!fits && (await openInTab().catch(() => false))) window.close();
    // For tests: the size has been checked.
    else root.dataset.measured = '';
  }

  onMount(() => {
    // Measured once both are on screen, so the size is the real one.
    void Promise.all([readPage(), refresh()]).then(fitOrOpenInTab);
    // Switching back to the settings tab shows it (visibilitychange) and focuses it (focus).
    const onShow = (): void => {
      if (document.visibilityState === 'visible') void readPage();
    };
    if (inTab) {
      document.addEventListener('visibilitychange', onShow);
      window.addEventListener('focus', onShow);
    }
    const stop = onDataChanged(() => void refresh());
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  });
</script>

<main>
  <header>
    <h1>{t('extensionName')}</h1>
    {#if page?.kind === 'site'}<span class="muted">{page.host}</span>{/if}
  </header>

  {#if loadFailed}
    <p class="notice" role="alert">{t('loadFailed')}</p>
  {:else if loaded === undefined || page === undefined || allSites === undefined}
    <p>{t('loading')}</p>
  {:else}
    {#if !loaded.writable}
      <p class="notice" role="alert">{t(loaded.reason === 'newer-version' ? 'newerVersion' : 'unreadable')}</p>
    {/if}
    {#if saveFailed}
      <p class="notice" role="alert">{t('saveFailed')}</p>
    {/if}

    {#if view === 'home'}
      {#if page.kind === 'site' && resolved}
        {@const on = siteOn}
        <section class="card">
          <div class="card-text">
            <h2 id="site-heading">{t('onThisSite')}</h2>
            <p class="muted">
              {t(page.private ? 'privateWindow' : !on && resolved.sources.enabled === 'domain' ? 'domainOff' : on ? 'siteChanged' : 'siteUnchanged')}
            </p>
          </div>
          <!-- aria-disabled, not disabled, so focus stays and the click reaches the private-window check. -->
          <button
            type="button"
            class="switch"
            role="switch"
            aria-checked={on}
            aria-labelledby="site-heading"
            aria-disabled={!writable || page.private}
            onclick={() => writable && void setSiteOn(!on)}>{t(on ? 'on' : 'off')}</button
          >
        </section>
      {:else}
        <section class="card column">
          <h2>{t('thisPage')}</h2>
          {#if page.kind === 'no-access'}
            {@const tabId = page.tabId}
            <!-- One status line and one button that change with the answer, so screen readers hear the
                 change and keyboard focus stays on the button (9). -->
            <p class="muted" role="status">
              {t(access === 'granted' ? 'accessGranted' : access === 'refused' ? 'accessRefused' : 'noAccess')}
            </p>
            <button type="button" class="action" aria-disabled={busy} onclick={() => (access === 'granted' ? reload(tabId) : allow())}>
              {t(access === 'granted' ? 'reloadPage' : 'allowAccess')}
            </button>
          {:else}
            <p class="muted">{t(page.kind === 'file' ? 'localFile' : 'unreachable')}</p>
          {/if}
        </section>
      {/if}

      <section class="group" aria-labelledby="size-heading">
        <div class="size-heading">
          <h2 id="size-heading">{t('textSize')}</h2>
          <!-- No live region: the slider announces its value, and the buttons keep focus beside it. -->
          <output>{t('percent', String(size))}</output>
        </div>
        <div class="strip two">
          <!-- aria-disabled, not disabled, so keyboard focus stays on the button at the limit (9). -->
          <button type="button" aria-disabled={!writable || size <= RANGES.sizePercent.min} onclick={stepDown}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14" /></svg>{t('smaller')}
          </button>
          <button type="button" aria-disabled={!writable || size >= RANGES.sizePercent.max} onclick={stepUp}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14M12 5v14" /></svg>{t('larger')}
          </button>
        </div>
        <!-- For big jumps, such as 100% to 300%, without 20 presses of Larger. A stored size off the
             10% steps (such as 135) shows its thumb at the nearest step; the number stays exact. -->
        <input
          type="range"
          class="size-slider"
          aria-labelledby="size-heading"
          aria-valuetext={t('percent', String(size))}
          min={RANGES.sizePercent.min}
          max={RANGES.sizePercent.max}
          step={SIZE_STEP}
          value={size}
          disabled={!writable}
          oninput={(event) => setSize(event.currentTarget.valueAsNumber)}
        />
      </section>

      <button type="button" class="more" bind:this={moreButton} onclick={() => show('more')}>
        {t('moreSettings')}<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    {:else}
      <div class="more-heading">
        <button type="button" class="back" onclick={() => show('home')}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>{t('back')}
        </button>
        <h2 tabindex="-1" bind:this={moreHeading}>{t('moreSettings')}</h2>
      </div>
      <p class="muted">{t('allSitesNote')}</p>

      <Choice
        label={t('font')}
        options={[
          { value: 'site', label: t('fontSite') },
          { value: 'atkinson', label: 'Atkinson' },
          { value: 'verdana', label: 'Verdana' },
          { value: 'system', label: t('fontSystem') },
        ] as const}
        value={allSites.font}
        otherLabel={t('custom')}
        columns={2}
        disabled={!writable}
        onchange={(font) => setText('font', { font })}
      />
      <Choice
        label={t('letterThickness')}
        options={[
          { value: 400, label: t('thicknessNormal') },
          { value: 600, label: t('thicknessThicker') },
          { value: 800, label: t('thicknessThickest') },
        ]}
        value={allSites.weight}
        otherLabel={t('custom')}
        disabled={!writable}
        onchange={(weight) => setText('weight', { weight })}
      />
      <Choice
        label={t('letterSpacing')}
        options={[
          { value: 0, label: t('spacingNone') },
          { value: 0.25, label: t('spacingLittle') },
          { value: 0.5, label: t('spacingMore') },
          { value: 1, label: t('spacingMost') },
        ]}
        value={allSites.spacingLinked ? allSites.spacing : -1}
        otherLabel={t('custom')}
        disabled={!writable}
        onchange={(spacing) => setText('spacing', { spacing, spacingLinked: true })}
      />
      <Choice
        label={t('lineSpacing')}
        options={[
          { value: null, label: t('lineSite') },
          { value: 1.5, label: formatNumber(1.5) },
          { value: 1.8, label: formatNumber(1.8) },
          { value: 2, label: formatNumber(2) },
        ]}
        value={allSites.lineHeight}
        otherLabel={t('custom')}
        disabled={!writable}
        onchange={(lineHeight) => setText('lineHeight', { lineHeight })}
      />
      <Choice
        label={t('lineLength')}
        options={[
          { value: null, label: t('lengthFull') },
          { value: 70, label: t('lengthMedium') },
          { value: 50, label: t('lengthShort') },
        ]}
        value={allSites.maxLineWidthCh}
        otherLabel={t('custom')}
        disabled={!writable}
        onchange={(maxLineWidthCh) => setText('width', { maxLineWidthCh })}
      />
      <section class="card">
        <div class="card-text">
          <h3 id="even-heading">{t('alignLeft')}</h3>
          <p class="muted">{t('alignLeftHint')}</p>
        </div>
        <button
          type="button"
          class="switch"
          role="switch"
          aria-checked={allSites.noJustify}
          aria-labelledby="even-heading"
          aria-disabled={!writable}
          onclick={() => setText('noJustify', { noJustify: !allSites.noJustify })}>{t(allSites.noJustify ? 'on' : 'off')}</button
        >
      </section>
    {/if}
  {/if}
</main>

<style>
  /* Low vision first (9): clear rather than big. Type in rem so the browser's text size applies, 16 px
     text, controls at least 44 px, 2 px borders, text contrast at least 7:1 with no pure black or white, light or dark
     from the system setting, and a focus ring in a colour of its own. */
  :global(html) {
    color-scheme: light dark;
    --bg: #eef2f7;
    --surface: #fbfcfe;
    --track: #dce3ec;
    --line: #66758a;
    --text: #13233b;
    --muted: #3c4b60;
    --accent: #1b4fa6;
    --on-accent: #fbfcfe;
    --off: #c9d2dd;
    --notice: #fdf0d2;
    --focus: #c45d00;
  }
  @media (prefers-color-scheme: dark) {
    :global(html) {
      --bg: #0d1117;
      --surface: #161b22;
      --track: #0a0d12;
      --line: #6e7681;
      --text: #e6edf3;
      --muted: #b1bac4;
      --accent: #79b8ff;
      --on-accent: #0d1117;
      --off: #30363d;
      --notice: #3a2f12;
      --focus: #f2a93b;
    }
  }
  :global(body) {
    margin: 0;
    color: var(--text);
    background: var(--bg);
    font: 1rem/1.45 Verdana, system-ui, sans-serif;
  }
  main {
    width: 22rem;
    max-width: 100%;
    margin: 0 auto;
    box-sizing: border-box;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  header,
  .size-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }
  h1 {
    margin: 0;
    font-size: 1.25rem;
  }
  h2,
  h3 {
    margin: 0;
    font-size: 1.0625rem;
  }
  p {
    margin: 0;
  }
  .muted {
    color: var(--muted);
    font-size: 0.9375rem;
    overflow-wrap: anywhere;
  }
  .notice {
    padding: 0.75rem 1rem;
    border-radius: 0.75rem;
    background: var(--notice);
  }
  .card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem 0.875rem;
    border: 2px solid var(--line);
    border-radius: 0.75rem;
    background: var(--surface);
  }
  .card.column {
    flex-direction: column;
    align-items: stretch;
  }
  .card-text,
  .group {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  output {
    font-size: 1.375rem;
    font-weight: 700;
  }
  button {
    font: inherit;
    font-weight: 700;
    color: var(--text);
    cursor: pointer;
  }
  .switch {
    flex: none;
    width: 4.5rem;
    min-height: 2.75rem;
    border: 2px solid var(--line);
    border-radius: 1.375rem;
    background: var(--off);
  }
  .switch[aria-checked='true'] {
    background: var(--accent);
    color: var(--on-accent);
  }
  .strip {
    display: grid;
    gap: 0.25rem;
    padding: 0.25rem;
    border: 2px solid var(--line);
    border-radius: 0.75rem;
    background: var(--track);
  }
  .strip.two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .strip button {
    min-height: 2.75rem;
    border: 2px solid var(--line);
    border-radius: 0.625rem;
    background: var(--surface);
  }
  .strip button,
  .more,
  .back {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.625rem;
  }
  .size-slider {
    width: 100%;
    min-height: 2.75rem;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .size-slider:disabled {
    opacity: 0.7;
    cursor: default;
  }
  .more {
    justify-content: space-between;
    min-height: 2.75rem;
    padding: 0 0.875rem;
    border: 2px solid var(--accent);
    border-radius: 0.75rem;
    background: var(--surface);
    color: var(--accent);
  }
  .more-heading {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .back {
    min-height: 2.75rem;
    padding: 0 0.75rem;
    border: 2px solid var(--line);
    border-radius: 0.75rem;
    background: var(--surface);
  }
  .action {
    min-height: 2.75rem;
    border: 2px solid var(--accent);
    border-radius: 0.75rem;
    background: var(--accent);
    color: var(--on-accent);
  }
  svg {
    flex: none;
    width: 1.125rem;
    height: 1.125rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* Disabled controls keep full colours, so their text stays at least 7:1; a dashed border marks them. */
  button[aria-disabled='true'] {
    border-style: dashed;
    cursor: default;
  }
  :focus-visible {
    outline: 4px solid var(--focus);
    outline-offset: 2px;
  }
</style>
