import { loadApiKey, loadSettings, maskApiKey, saveApiKey, saveSettings, clearApiKey, DEFAULT_MODEL } from '../shared/settings';
import type { DecisionModel, Settings, UsageTotals } from '../shared/types';
import type { Request, ResponseFor } from '../shared/messages';

/** Popup: the only place the key is entered, and the only place settings change. */

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing element #${id}`);
  return el as T;
};

const send = <T extends Request>(request: T): Promise<ResponseFor<T>> =>
  chrome.runtime.sendMessage(request) as Promise<ResponseFor<T>>;

function setStatus(el: HTMLElement, message: string, tone: 'good' | 'bad' | '') {
  el.textContent = message;
  el.dataset.tone = tone;
}

function formatUsd(value: number): string {
  if (value === 0) return '$0';
  if (value < 0.01) return `$${value.toFixed(6)}`;
  return `$${value.toFixed(4)}`;
}

function describeModel(model: DecisionModel): string {
  const perMillion = model.promptPricePerToken * 1_000_000;
  const price = perMillion === 0 ? 'free' : `$${perMillion.toFixed(2)}/M in`;
  const context = `${Math.round(model.contextLength / 1000)}k ctx`;
  return `${model.id} — ${price}, ${context}${model.supportsImages ? ', images' : ''}`;
}

async function populateModels(selected: string): Promise<void> {
  const select = $<HTMLSelectElement>('model');
  const status = $('modelStatus');
  const hasKey = Boolean(await loadApiKey());
  if (!hasKey) {
    select.innerHTML = '';
    const option = document.createElement('option');
    option.value = selected || DEFAULT_MODEL;
    option.textContent = `${option.value} (save a key to load the live list)`;
    select.append(option);
    setStatus(status, 'The model catalog needs a key.', '');
    return;
  }
  setStatus(status, 'Loading the live catalog...', '');
  const response = await send({ type: 'listModels' });
  if (!response.ok) {
    setStatus(status, `Could not load models: ${response.message}`, 'bad');
    return;
  }
  select.innerHTML = '';
  for (const model of response.models) {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = describeModel(model);
    select.append(option);
  }
  // A pinned model that left the catalog stays selectable so nothing silently changes.
  if (selected && !response.models.some((m) => m.id === selected)) {
    const option = document.createElement('option');
    option.value = selected;
    option.textContent = `${selected} (no longer in the catalog)`;
    select.append(option);
  }
  select.value = selected;
  setStatus(status, `${response.models.length} decision models available now.`, '');
}

function renderUsage(usage: UsageTotals): void {
  const calls = usage.calls;
  const average = calls > 0 ? usage.costUsd / calls : 0;
  const when = usage.lastCallAt ? new Date(usage.lastCallAt).toLocaleString() : 'never';
  setStatus(
    $('usage'),
    `${calls} classification${calls === 1 ? '' : 's'}, ${formatUsd(usage.costUsd)} total, ` +
      `${formatUsd(average)} each on average. Last one: ${when}.`,
    '',
  );
}

function readForm(): Partial<Settings> {
  const muted = $<HTMLTextAreaElement>('mutedAccounts')
    .value.split('\n')
    .map((line) => line.trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean);
  return {
    enabled: $<HTMLInputElement>('enabled').checked,
    consentToSendText: $<HTMLInputElement>('consent').checked,
    model: $<HTMLSelectElement>('model').value,
    localThreshold: Number($<HTMLInputElement>('localThreshold').value),
    aiThreshold: Number($<HTMLInputElement>('aiThreshold').value) / 100,
    showUnsure: $<HTMLInputElement>('showUnsure').checked,
    detectPosts: $<HTMLInputElement>('detectPosts').checked,
    detectReplies: $<HTMLInputElement>('detectReplies').checked,
    mutedAccounts: muted,
    maxCallsPerMinute: Number($<HTMLInputElement>('maxCalls').value),
  };
}

let current: Settings;

async function persist(): Promise<void> {
  current = { ...current, ...readForm() };
  await saveSettings(current);
  $('localThresholdValue').textContent = String(current.localThreshold);
  $('aiThresholdValue').textContent = String(Math.round(current.aiThreshold * 100));
  $('maxCallsValue').textContent = String(current.maxCallsPerMinute);
}

async function init(): Promise<void> {
  current = await loadSettings();
  const apiKey = await loadApiKey();

  $<HTMLInputElement>('enabled').checked = current.enabled;
  $<HTMLInputElement>('consent').checked = current.consentToSendText;
  $<HTMLInputElement>('showUnsure').checked = current.showUnsure;
  $<HTMLInputElement>('detectPosts').checked = current.detectPosts;
  $<HTMLInputElement>('detectReplies').checked = current.detectReplies;
  $<HTMLInputElement>('localThreshold').value = String(current.localThreshold);
  $<HTMLInputElement>('aiThreshold').value = String(Math.round(current.aiThreshold * 100));
  $<HTMLInputElement>('maxCalls').value = String(current.maxCallsPerMinute);
  $<HTMLTextAreaElement>('mutedAccounts').value = current.mutedAccounts.join('\n');
  $('localThresholdValue').textContent = String(current.localThreshold);
  $('aiThresholdValue').textContent = String(Math.round(current.aiThreshold * 100));
  $('maxCallsValue').textContent = String(current.maxCallsPerMinute);

  if (apiKey) {
    $<HTMLInputElement>('apiKey').value = apiKey;
    setStatus($('keyStatus'), `Saved key: ${maskApiKey(apiKey)}`, '');
  }

  await populateModels(current.model);
  const usageResponse = await send({ type: 'getUsage' });
  if (usageResponse.ok) renderUsage(usageResponse.usage);

  for (const id of [
    'enabled',
    'consent',
    'showUnsure',
    'detectPosts',
    'detectReplies',
    'localThreshold',
    'aiThreshold',
    'maxCalls',
    'mutedAccounts',
    'model',
  ]) {
    $(id).addEventListener('change', () => {
      void persist();
    });
    $(id).addEventListener('input', () => {
      $('localThresholdValue').textContent = String(Number($<HTMLInputElement>('localThreshold').value));
      $('aiThresholdValue').textContent = String(Number($<HTMLInputElement>('aiThreshold').value));
      $('maxCallsValue').textContent = String(Number($<HTMLInputElement>('maxCalls').value));
    });
  }

  $('saveKey').addEventListener('click', async () => {
    const value = $<HTMLInputElement>('apiKey').value.trim();
    if (!value) {
      setStatus($('keyStatus'), 'Paste a key first.', 'bad');
      return;
    }
    await saveApiKey(value);
    setStatus($('keyStatus'), `Saved key: ${maskApiKey(value)}`, 'good');
    await populateModels($<HTMLSelectElement>('model').value || current.model);
  });

  $('clearKey').addEventListener('click', async () => {
    await clearApiKey();
    $<HTMLInputElement>('apiKey').value = '';
    setStatus($('keyStatus'), 'Key removed from this browser.', '');
  });

  $('testKey').addEventListener('click', async () => {
    setStatus($('keyStatus'), 'Testing...', '');
    const response = await send({ type: 'testKey' });
    if (!response.ok) {
      setStatus($('keyStatus'), response.message, 'bad');
      return;
    }
    const { key } = response;
    const remaining = key.limitRemainingUsd === null ? 'no key limit' : `${formatUsd(key.limitRemainingUsd)} left`;
    setStatus($('keyStatus'), `Key works. ${remaining}${key.limitReset ? ` (${key.limitReset} reset)` : ''}.`, 'good');
  });

  $('reloadModels').addEventListener('click', async () => {
    await populateModels($<HTMLSelectElement>('model').value || current.model);
  });

  $('clearCache').addEventListener('click', async () => {
    const response = await send({ type: 'clearCache' });
    if (response.ok) setStatus($('usage'), `Cache cleared: ${response.removed} entries removed.`, '');
  });

  $('openBench').addEventListener('click', () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('bench/bench.html') });
  });

  $('resetUsage').addEventListener('click', async () => {
    await send({ type: 'resetUsage' });
    const usage = await send({ type: 'getUsage' });
    if (usage.ok) renderUsage(usage.usage);
  });
}

void init();
