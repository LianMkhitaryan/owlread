<script lang="ts" generics="T">
  // One setting with a few choices, shown as a strip with the chosen one filled (architecture 9).
  interface Props {
    label: string;
    options: readonly { value: T; label: string }[];
    value: T;
    /** Shown as the current value when it matches no option, such as a value set elsewhere. */
    otherLabel: string;
    disabled: boolean;
    onchange: (value: T) => void;
  }
  const { label, options, value, otherLabel, disabled, onchange }: Props = $props();
  const id = $props.id();
  const current = $derived(options.find((option) => option.value === value)?.label ?? otherLabel);
</script>

<div class="choice" role="group" aria-labelledby={id}>
  <div class="heading">
    <h3 {id}>{label}</h3>
    <span class="current">{current}</span>
  </div>
  <div class="strip" style:grid-template-columns={`repeat(${options.length}, minmax(0, 1fr))`}>
    {#each options as option (option.value)}
      <button
        type="button"
        aria-pressed={option.value === value}
        aria-disabled={disabled}
        onclick={() => !disabled && option.value !== value && onchange(option.value)}>{option.label}</button
      >
    {/each}
  </div>
</div>

<style>
  .choice {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }
  h3 {
    margin: 0;
    font-size: 1.3125rem;
  }
  .current {
    font-size: 1.125rem;
    color: var(--muted);
  }
  .strip {
    display: grid;
    gap: 0.25rem;
    padding: 0.25rem;
    border: 2px solid var(--line);
    border-radius: 1rem;
    background: var(--track);
  }
  button {
    min-height: 3.25rem;
    padding: 0.375rem 0.25rem;
    border: 2px solid transparent;
    border-radius: 0.75rem;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 1.1875rem;
    font-weight: 700;
    cursor: pointer;
  }
  button[aria-pressed='true'] {
    background: var(--accent);
    color: var(--on-accent);
  }
  /* Disabled controls keep full colours, so their text stays at least 7:1; a dashed border marks them. */
  button[aria-disabled='true'] {
    border-color: var(--line);
    border-style: dashed;
    cursor: default;
  }
</style>
