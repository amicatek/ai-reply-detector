import type { Classification, DecisionModel, KeyInfo, Settings, UsageTotals, ExtractedPost } from './types';

/** Requests the content script and the popup send to the service worker. */
export type Request =
  | { type: 'classify'; post: ExtractedPost }
  | { type: 'listModels' }
  | { type: 'testKey' }
  | { type: 'getUsage' }
  | { type: 'resetUsage' }
  | { type: 'clearCache' };

export type Failure = { ok: false; kind: string; message: string };

export type ResponseMap = {
  classify: { ok: true; classification: Classification } | Failure;
  listModels: { ok: true; models: DecisionModel[] } | Failure;
  testKey: { ok: true; key: KeyInfo } | Failure;
  getUsage: { ok: true; usage: UsageTotals } | Failure;
  resetUsage: { ok: true } | Failure;
  clearCache: { ok: true; removed: number } | Failure;
};

export type ResponseFor<T extends Request> = ResponseMap[T['type']];

export type PopupState = {
  settings: Settings;
  hasKey: boolean;
  usage: UsageTotals;
};
