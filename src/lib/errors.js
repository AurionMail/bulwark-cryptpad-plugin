// Errors from CryptPad and its SDK, turned into a few
// codes the user gets a plain sentence for. Never a stack trace.

export class CpError extends Error {
  /**
   * @param {string} code one of ERROR_CODES
   * @param {{ status?: number, detail?: string }} [info]
   */
  constructor(code, info = {}) {
    super(info.detail ? `${code}: ${info.detail}` : code);
    this.name = 'CpError';
    this.code = code;
    this.status = info.status ?? 0;
    this.detail = info.detail ?? '';
  }
}

export const ERROR_CODES = [
  'not_connected', 'auth', 'forbidden', 'share_forbidden', 'not_found', 'exists', 'quota', 'too_large',
  'locked', 'rate_limited', 'timeout', 'unreachable', 'blocked', 'maintenance', 'server', 'cancelled',
  'wrong_server', 'login_expired', 'bad_answer', 'rejected', 'attach_refused', 'mail_rate_limited', 'mail_upload', 'switched', 'unsupported', 'unknown',
];

/** Another mail account became active: what was running for the one before stops. */
export const switchedError = () => new CpError('switched');

export const isSwitched = (err) => err instanceof CpError && err.code === 'switched';

/** Une exception du SDK, de CryptPad ou du navigateur. */
export function errorFromException(err, signal) {
  if (err instanceof CpError) return err;
  if (signal?.aborted) return new CpError('cancelled');
  const message = String(err?.message ?? err ?? '');
  const known = [
    [/cancel|abort/i, 'cancelled'],
    [/timed? ?out/i, 'timeout'],
    [/no account found|session token|account block unavailable|undecryptable|legacy account/i, 'auth'],
    [/not.?found|missing|does not identify/i, 'not_found'],
    [/already pending/i, 'locked'],
    [/not_enough_space|over.?limit|quota/i, 'quota'],
    [/too.?large/i, 'too_large'],
    [/rate.?limit|too many requests/i, 'rate_limited'],
    [/network|failed to fetch|load failed|disconnect/i, 'unreachable'],
  ].find(([re]) => re.test(message));
  return new CpError(known ? known[1] : 'unknown', known ? {} : { detail: message.slice(0, 200) });
}

/**
 * An exception from the mail server side (api.jmap.uploadBlob): these are
 * not CryptPad's fault, so they get their own messages.
 */
export function mailError(err, signal) {
  if (isSwitched(err)) return err;
  if (signal?.aborted) return new CpError('cancelled');
  const message = String(err?.message ?? err ?? '');
  if (/rate.?limit|too many requests|429/i.test(message)) return new CpError('mail_rate_limited');
  if (/larger than|too large|413/i.test(message)) return new CpError('too_large');
  return new CpError('mail_upload', { detail: message.slice(0, 200) });
}

/** Whether the user should be offered to sign in again. */
export function needsSignIn(err) {
  return err instanceof CpError && (err.code === 'auth' || err.code === 'not_connected');
}

/**
 * One sentence for the user. `t` is api.i18n.t. The raw message
 * is added where it says something useful.
 */
export function errorText(t, err) {
  const e = err instanceof CpError ? err : errorFromException(err);
  const text = t(`error.${ERROR_CODES.includes(e.code) ? e.code : 'unknown'}`);
  const withDetail = ['forbidden', 'share_forbidden', 'rejected', 'unknown', 'bad_answer', 'mail_upload'].includes(e.code) && e.detail;
  return withDetail ? `${text} (${e.detail})` : text;
}
