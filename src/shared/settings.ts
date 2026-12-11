import type { Settings } from './types';

/**
 * Default model. Pinned to a dated build on purpose: an alias can move to a new
 * build and the thresholds in `gate.ts` were measured against this one.
 */
export const DEFAULT_MODEL = 'typesafe/jev-1.14';

export const DEFAULT_SETTINGS: Settings = {
  model: DEFAULT_MODEL,
  enabled: true,
  detectPosts: true,
  detectReplies: true,
  consentToSendText: false,
  localThreshold: 30,
  aiThreshold: 0.7,
  showUnsure: false,
  mutedAccounts: [],
  maxCallsPerMinute: 20,
};

export const SETTINGS_KEY = 'settings';
export const API_KEY_STORAGE_KEY = 'openrouterApiKey';
export const USAGE_KEY = 'usage';

const hasChromeStorage = (): boolean =>
  typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.local;

export async function loadSettings(): Promise<Settings> {
  if (!hasChromeStorage()) return { ...DEFAULT_SETTINGS };
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const partial = (stored?.[SETTINGS_KEY] ?? {}) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...partial };
}

export async function saveSettings(settings: Settings): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

/** The key lives in `local`, never in `sync`, and is never logged. */
export async function loadApiKey(): Promise<string> {
  if (!hasChromeStorage()) return '';
  const stored = await chrome.storage.local.get(API_KEY_STORAGE_KEY);
  const value = stored?.[API_KEY_STORAGE_KEY];
  return typeof value === 'string' ? value.trim() : '';
}

export async function saveApiKey(apiKey: string): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.local.set({ [API_KEY_STORAGE_KEY]: apiKey.trim() });
}

export async function clearApiKey(): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.local.remove(API_KEY_STORAGE_KEY);
}

/** Never render a full key: show the first 10 and last 4 characters. */
export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 16) return apiKey ? '****' : '';
  return `${apiKey.slice(0, 10)}...${apiKey.slice(-4)}`;
}
