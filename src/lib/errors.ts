// Errors from CryptPad and its SDK, turned into a few
// codes the user gets a plain sentence for. Never a stack trace.

import type { ErrorCode, ErrorInfo, TranslateFn } from './types.js';

export const ERROR_CODES: readonly ErrorCode[] = [
  'not_connected',
  'auth',
  'forbidden',
  'share_forbidden',
  'not_found',
  'exists',
  'quota',
  'too_large',
  'locked',
  'rate_limited',
  'timeout',
  'unreachable',
  'blocked',
  'maintenance',
  'server',
  'cancelled',
  'wrong_server',
  'login_expired',
  'bad_answer',
  'rejected',
  'attach_refused',
  'mail_rate_limited',
  'mail_upload',
  'switched',
  'unsupported',
  'unknown',
];

const DETAIL_CODES = new Set<ErrorCode>([
  'forbidden',
  'share_forbidden',
  'rejected',
  'unknown',
  'bad_answer',
  'mail_upload',
]);

export class CpError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly detail: string;

  constructor(code: ErrorCode, info: ErrorInfo = {}) {
    super(info.detail ? `${code}: ${info.detail}` : code);
    this.name = 'CpError';
    this.code = code;
    this.status = info.status ?? 0;
    this.detail = info.detail ?? '';
  }
}

/** Another mail account became active: what was running for the one before stops. */
export const switchedError = (): CpError => new CpError('switched');

export const isSwitched = (err: unknown): err is CpError =>
  err instanceof CpError && err.code === 'switched';

function extractMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message?: unknown }).message ?? '');
  }
  return String(err ?? '');
}

const KNOWN_PATTERNS: ReadonlyArray<readonly [RegExp, ErrorCode]> = [
  [/cancel|abort/i, 'cancelled'],
  [/timed? ?out/i, 'timeout'],
  [/no account found|session token|account block unavailable|undecryptable|legacy account/i, 'auth'],
  [/not.?found|missing|does not identify/i, 'not_found'],
  [/already pending/i, 'locked'],
  [/not_enough_space|over.?limit|quota/i, 'quota'],
  [/too.?large/i, 'too_large'],
  [/rate.?limit|too many requests/i, 'rate_limited'],
  [/network|failed to fetch|load failed|disconnect/i, 'unreachable'],
];

/** Une exception du SDK, de CryptPad ou du navigateur. */
export function errorFromException(err: unknown, signal?: AbortSignal): CpError {
  if (err instanceof CpError) return err;
  if (signal?.aborted) return new CpError('cancelled');
  const message = extractMessage(err);
  const match = KNOWN_PATTERNS.find(([re]) => re.test(message));
  return new CpError(match ? match[1] : 'unknown', match ? {} : { detail: message.slice(0, 200) });
}

/**
 * An exception from the mail server side (api.jmap.uploadBlob): these are
 * not CryptPad's fault, so they get their own messages.
 */
export function mailError(err: unknown, signal?: AbortSignal): CpError {
  if (isSwitched(err)) return err;
  if (signal?.aborted) return new CpError('cancelled');
  const message = extractMessage(err);
  if (/rate.?limit|too many requests|429/i.test(message)) return new CpError('mail_rate_limited');
  if (/larger than|too large|413/i.test(message)) return new CpError('too_large');
  return new CpError('mail_upload', { detail: message.slice(0, 200) });
}

/** Whether the user should be offered to sign in again. */
export function needsSignIn(err: unknown): boolean {
  return err instanceof CpError && (err.code === 'auth' || err.code === 'not_connected');
}

/**
 * One sentence for the user. `t` is api.i18n.t. The raw message
 * is added where it says something useful.
 */
export function errorText(t: TranslateFn, err: unknown): string {
  const e = err instanceof CpError ? err : errorFromException(err);
  const code: ErrorCode = ERROR_CODES.includes(e.code) ? e.code : 'unknown';
  const text = t(`error.${code}`);
  return DETAIL_CODES.has(e.code) && e.detail ? `${text} (${e.detail})` : text;
}