// Share links as the webmail's file links: a row per file with a Download
// button, in one block at the end of the message (api.composer.addFileLinks).

import type { FileLinkItem, ShareLinkInput, TranslateFn } from './types.js';


/** A share as a file link. */
export function fileLink(_t: TranslateFn, link: ShareLinkInput): FileLinkItem {
  return {
    name: link.name,
    url: link.url,
    ...(link.size ? { size: link.size } : {}),
  };
}