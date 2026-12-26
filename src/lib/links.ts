// Share links as the webmail's file links: a row per file with a Download
// button, in one block at the end of the message (api.composer.addFileLinks).

import { FILE_ICONS } from './ressources/pictures.js';
import type { FileLinkItem, ShareLinkInput, TranslateFn } from './types.js';

const BY_EXTENSION: Record<string, string> = {
  'application-pdf': 'pdf',
  'package-x-generic': 'zip rar 7z tar gz tgz bz2 xz zst deb rpm iso',
  'x-office-spreadsheet': 'xls xlsx xlsm ods csv numbers',
  'x-office-presentation': 'ppt pptx pptm pps ppsx odp key',
  'x-office-document': 'doc docx docm odt rtf pages',
  'text-calendar': 'ics',
  'text-vcard': 'vcf',
  'text-code': 'js ts jsx tsx json xml html css php py java c cpp h sh sql yml yaml go rs rb',
  application: 'exe msi apk dmg appimage',
  image: 'jpg jpeg png gif webp heic heif avif tif tiff bmp svg raw cr2 nef dng psd',
  video: 'mp4 m4v mov mkv avi webm wmv mpg mpeg mts',
  audio: 'mp3 m4a wav flac ogg opus aac',
  text: 'txt md log',
  font: 'ttf otf woff woff2',
};

const ICON_OF = new Map<string, string>(
  Object.entries(BY_EXTENSION).flatMap(([icon, list]) => list.split(' ').map((ext) => [ext, icon])),
);

const MEDIA_FAMILIES = new Set(['image', 'video', 'audio', 'text', 'font']);

interface FileIconInput {
  name?: string;
  type?: string;
  isFolder?: boolean;
}

/** The picture for the file type. The browser often knows no type for a picked file. */
export function fileIcon({ name = '', type = '', isFolder = false }: FileIconInput): unknown {
  const icons = FILE_ICONS as Record<string, unknown>;
  if (isFolder) return icons.folder;
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  const family = type.split('/')[0] ?? '';
  const key = ICON_OF.get(extension) ?? (MEDIA_FAMILIES.has(family) ? family : 'file');
  return icons[key];
}

/** A share as a file link. */
export function fileLink(_t: TranslateFn, link: ShareLinkInput): FileLinkItem {
  return {
    name: link.name,
    url: link.url,
    icon: fileIcon(link),
    ...(link.size ? { size: link.size } : {}),
  };
}