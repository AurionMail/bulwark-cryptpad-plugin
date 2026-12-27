import type { ReactNode } from 'react';
import type { CryptPadClient } from '../lib/client.js';
import type { CryptPadConnection, ErrorCode, PluginHostApi } from '../lib/types.js';

export type ConnectionStatus = 'loading' | 'disconnected' | 'connected' | 'expired' | 'error';

export interface ConnectionState {
  status: ConnectionStatus;
  conn?: CryptPadConnection;
  error?: unknown;
  refresh: () => Promise<CryptPadConnection | null>;
  connect: () => Promise<CryptPadConnection | null>;
  signOut: () => Promise<void>;
  report: (err: unknown) => void;
}

export interface DialogResult {
  changed?: boolean;
  action?: 'upload' | 'attach' | 'links' | string;
  attached?: number;
  links?: Array<{ name: string; url: string; type?: string; size?: number }>;
  path?: string;
  url?: string;
}

export interface PickerDialogProps {
  api: PluginHostApi;
  client: CryptPadClient;
  onResult: (result: DialogResult | null) => void;
  report?: (err: unknown) => void;
  composerId?: string;
}

export interface SaveDialogProps {
  api: PluginHostApi;
  client: CryptPadClient;
  onResult: (result: DialogResult | null) => void;
  report?: (err: unknown) => void;
  kind?: 'message' | 'attachment' | string;
  emailId: string;
  accountId?: string;
  blobId?: string;
  name?: string;
  size?: number;
}

export interface ShareDialogProps {
  api: PluginHostApi;
  client: CryptPadClient;
  onResult: (result: DialogResult | null) => void;
  report?: (err: unknown) => void;
  path: string;
  roPath?: string;
  name?: string;
}

export interface AccountDialogProps {
  api: PluginHostApi;
  connection: ConnectionState;
  onResult: (result: DialogResult | null) => void;
}

export interface ConnectionDialogBodyProps {
  api: PluginHostApi;
  connection: ConnectionState;
  onCancel: () => void;
}

export interface OffloadFileSummary {
  name: string;
  size: number;
}

export interface OffloadProblem {
  code: ErrorCode;
  status?: number;
  detail?: string;
}

export interface OffloadDialogProps {
  api: PluginHostApi;
  onResult: (result: DialogResult | null) => void;
  files: OffloadFileSummary[];
  limit?: number | null;
  problem?: OffloadProblem | null;
}

export interface PluginDialogProps {
  view: string;
  login?: string | null;
  onResult?: (result: DialogResult | null) => void;
  path?: string;
  name?: string;
  files?: OffloadFileSummary[];
  limit?: number | null;
  problem?: OffloadProblem | null;
}

export type DialogViewComponent = (props: Record<string, unknown>) => ReactNode;