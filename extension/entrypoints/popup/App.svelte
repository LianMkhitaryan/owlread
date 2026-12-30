<script lang="ts">
  // Popup (architecture 9): the per-site switch for the current tab and the text size for all sites.
  // Each change is saved at once, so open pages update live through storage (7).
  import {
    layersFor,
    RANGES,
    resolveSettings,
    updateProfile,
    updateSite,
    type EditContext,
    type StoredData,
  } from '@owlread/engine';
  import { onMount } from 'svelte';
  import { t } from '../../lib/i18n';
  import { allowAllSites, currentPage, reloadTab, type Page } from '../../lib/page';
  import { editContext, loadData, onDataChanged, updateData, type LoadedData } from '../../lib/storage';

  type Change = (data: StoredData, context: EditContext) => StoredData;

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
  let siteSwitch = $state<HTMLInputElement>();

  const resolved = $derived(loaded && page?.kind === 'site' ? resolveSettings(layersFor(loaded.data, page.host)) : undefined);
  const writable = $derived(loaded?.writable === true);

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
    // No host: no site overrides, so this is the size for all sites. While saving, the slider keeps
    // the value under the user's hand.
    if (saving) return;
    size = resolveSettings(layersFor(loaded.data, '')).settings.text.sizePercent;
    // Svelte skips the DOM write when the stored value is unchanged, so after a failed save the box
    // would keep the user's click: set it directly.
    if (siteSwitch && resolved) siteSwitch.checked = resolved.settings.enabled;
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

  function setSiteOn(on: boolean): void {
    if (page?.kind !== 'site' || page.private) return;
    const host = page.host;
    void save('site', (data, context) => updateSite(data, host, { enabled: on }, context));
  }

  function setSize(value: number): void {
    const clamped = Math.min(RANGES.sizePercent.max, Math.max(RANGES.sizePercent.min, value));
    if (!writable || clamped === size) return;
    size = clamped;
    const sizePercent = size;
    void save('size', (data, context) => updateProfile(data, { text: { sizePercent } }, context));
  }

  // One step down or up, snapped to the slider's steps, so a stored size such as 135 goes to 130 or 140.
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
    window.close();
  }

  onMount(() => {
    void currentPage()
      .catch((): Page => ({ kind: 'unreachable' }))
      .then((found) => (page = found));
    void refresh();
    return onDataChanged(() => void refresh());
  });
</script>

<main>
  <h1>{t('extensionName')}</h1>

  {#if loadFailed}
    <p class="notice" role="alert">{t('loadFailed')}</p>
  {:else if loaded === undefined || page === undefined}
    <p>{t('loading')}</p>
  {:else}
    {#if !loaded.writable}
      <p class="notice" role="alert">
        {t(loaded.reason === 'newer-version' ? 'newerVersion' : 'unreadable')}
      </p>
    {/if}
    {#if saveFailed}
      <p class="notice" role="alert">{t('saveFailed')}</p>
    {/if}

    <section aria-labelledby="site-heading">
      {#if page.kind === 'site' && resolved}
        <h2 id="site-heading">{page.host}</h2>
        <label class="switch">
          <input
            type="checkbox"
            role="switch"
            bind:this={siteSwitch}
            checked={resolved.settings.enabled}
            disabled={!writable || page.private}
            onchange={(event) => setSiteOn(event.currentTarget.checked)}
          />
          {t('siteOn')}
        </label>
        {#if page.private}
          <p class="hint">{t('privateWindow')}</p>
        {:else if !resolved.settings.enabled && resolved.sources.enabled === 'domain'}
          <p class="hint">{t('domainOff')}</p>
        {/if}
      {:else}
        <h2 id="site-heading">{t('thisPage')}</h2>
        {#if page.kind === 'no-access'}
          {@const tabId = page.tabId}
          <!-- One status line and one button that change with the answer, so screen readers hear the
               change and keyboard focus stays on the button (9). -->
          <p class="hint" role="status">
            {t(access === 'granted' ? 'accessGranted' : access === 'refused' ? 'accessRefused' : 'noAccess')}
          </p>
          <button type="button" class="action" aria-disabled={busy} onclick={() => (access === 'granted' ? reload(tabId) : allow())}>
            {t(access === 'granted' ? 'reloadPage' : 'allowAccess')}
          </button>
        {:else}
          <p class="hint">{t(page.kind === 'file' ? 'localFile' : 'unreachable')}</p>
        {/if}
      {/if}
    </section>

    <section aria-labelledby="size-heading">
      <div class="size-heading">
        <h2 id="size-heading">{t('textSizeAllSites')}</h2>
        <output for="size">{t('percent', String(size))}</output>
      </div>
      <div class="size">
        <!-- aria-disabled, not disabled, so keyboard focus stays on the button at the limit (9). -->
        <button type="button" aria-label={t('smallerText')} aria-disabled={!writable || size <= RANGES.sizePercent.min} onclick={stepDown}>−</button>
        <input
          id="size"
          type="range"
          aria-labelledby="size-heading"
          aria-valuetext={t('percent', String(size))}
          min={RANGES.sizePercent.min}
          max={RANGES.sizePercent.max}
          step={SIZE_STEP}
          value={size}
          disabled={!writable}
          oninput={(event) => setSize(event.currentTarget.valueAsNumber)}
        />
        <button type="button" aria-label={t('largerText')} aria-disabled={!writable || size >= RANGES.sizePercent.max} onclick={stepUp}>+</button>
      </div>
    </section>
  {/if}
</main>

<style>
  /* Low-vision first (9): large text in rem so the browser's text size applies, strong contrast without
     pure black or white, big targets and a clear focus ring, light and dark from the system setting. */
  :global(html) {
    color-scheme: light dark;
    --text: #1c1c1c;
    --background: #fbfaf7;
    --muted: #3d3d3d;
    --accent: #0b57d0;
    --notice: #fff4d6;
  }
  @media (prefers-color-scheme: dark) {
    :global(html) {
      --text: #ececec;
      --background: #1e1f22;
      --muted: #c8c8c8;
      --accent: #8ab4f8;
      --notice: #3a3220;
    }
  }
  :global(body) {
    margin: 0;
    color: var(--text);
    background: var(--background);
    font: 1.125rem/1.5 system-ui, sans-serif;
  }
  /* Fits Chrome's 800 x 600 popup limit at 200% browser zoom (9), without notices. */
  main {
    width: 20rem;
    padding: 0.75rem 1rem 1rem;
  }
  h1 {
    margin: 0;
    font-size: 1.375rem;
    line-height: 1.2;
  }
  h2 {
    margin: 0.5rem 0 0.25rem;
    font-size: 1.125rem;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0.5rem 0;
  }
  .hint {
    color: var(--muted);
  }
  .notice {
    padding: 0.5rem 0.75rem;
    border-radius: 0.375rem;
    background: var(--notice);
  }
  .switch {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 2.75rem;
    cursor: pointer;
  }
  input[type='checkbox'] {
    width: 1.5rem;
    height: 1.5rem;
    margin: 0;
    accent-color: var(--accent);
  }
  .size {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  input[type='range'] {
    flex: 1;
    min-height: 2.75rem;
    margin: 0;
    accent-color: var(--accent);
  }
  button {
    min-width: 2.75rem;
    min-height: 2.75rem;
    border: 2px solid var(--text);
    border-radius: 0.375rem;
    color: var(--text);
    background: transparent;
    font: inherit;
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
  }
  .action {
    width: 100%;
    padding: 0.5rem 0.75rem;
    font-size: 1.125rem;
    font-weight: 600;
  }
  button[aria-disabled='true'],
  input:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .size-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }
  output {
    font-size: 1.25rem;
    font-weight: 600;
  }
  :focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
</style>
