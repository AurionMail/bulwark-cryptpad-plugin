import type { PluginHostApi } from './types.js';

// The api object inside a slot iframe. Background code gets it through
// activate(api); slot components ask the runtime for it here. Tests set it.

declare const require: ((id: string) => PluginHostApi) | undefined;

let hostApi: PluginHostApi | null = null;

export function getApi(): PluginHostApi | null {
  if (!hostApi && typeof require === 'function') {
    hostApi = require('@plugin-host');
  }
  return hostApi;
}

export function setApi(api: PluginHostApi | null): void {
  hostApi = api;
}