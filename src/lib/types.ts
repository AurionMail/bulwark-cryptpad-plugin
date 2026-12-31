export type CryptPadCredentials =
  | {
      username: string;
      password: string;
      sessionToken?: string;
      label?: string;
      sso?: false;
    }
  | {
      sso: true;
      seed: string;
      password?: string;
      sessionToken?: string;
      label?: string;
      username?: string;
    };

export interface CryptPadAuthContext {
  api: PluginHostApi;
  serverUrl: string;
}

export interface CryptPadConfig {
  serverUrl: string;
  publicUrl: string;
  loginSalt?: string;
  websocketPath?: string;
}

export interface RawConfigInput {
  serverUrl?: string;
  publicUrl?: string;
  loginSalt?: string;
  websocketPath?: string;
}

export interface CryptPadConnection {
  origin: string;
  username: string;
  userId: string;
  displayName: string;
}

export type RememberedConnection =
  | { connected: true; conn: CryptPadConnection }
  | { connected: false };

export interface DriveFileData {
  channel?: string;
  answersChannel?: string;
  fileType?: string;
  href?: string;
  roHref?: string;
  owners?: string[];
  title?: string;
  filename?: string;
  atime?: number;
  ctime?: number;
  password?: string;
}

export type DriveTreeNode = string | number | { [key: string]: DriveTreeNode };

export interface DriveTree {
  root?: Record<string, DriveTreeNode>;
  filesData?: Record<string, DriveFileData | undefined>;
  sharedFolders?: Record<string, unknown>;
  sharedFoldersTemp?: Record<string, unknown>;
  static?: Record<string, unknown>;
  template?: unknown[];
  trash?: Record<string, unknown>;
}

export interface DriveEntry {
  path: string;
  name: string;
  isFolder: boolean;
  keys: string[];
  fileId?: string;
  size: number;
  type: string;
  modified: number;
  href?: string;
  roHref?: string;
  channel?: string;
  password?: string;
}

export interface UploadFileOptions {
  name?: string;
  path?: string[];
  onPending?: (pending: { id: string; size: number }) => boolean | Promise<boolean>;
  onProgress?: (percent: number) => void;
}

export interface UploadFileResult {
  id: string;
  channel: string;
  href: string;
  metadata: unknown;
}

export interface ProxySession {
  getDriveTree(): DriveTree;
  refreshDriveTree?: () => Promise<DriveTree>;
  createFolder(path: string[], name: string): Promise<string[]>;
  /** Permanent deletion; one drive path or several. */
  deleteFile(paths: string[] | string[][]): Promise<void>;
  trashItem(paths: string[] | string[][]): Promise<void>;
  renameFile(path: string[], newName: string): Promise<void>;
  uploadFile(file: File | Blob, options: UploadFileOptions): Promise<UploadFileResult>;
  downloadFile(path: string[]): Promise<File>;
  close(): void;
  moveItem(fromPaths: string[] | string[][], destinationPath: string[]): Promise<unknown>;
}

export interface SessionContext {
  session: ProxySession;
  config: CryptPadConfig;
  user: string;
  uploads: Promise<unknown>;
}

export interface PluginStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface PluginHostApi {
  storage: PluginStorage;
  config: {
    get(): Promise<RawConfigInput | null | undefined>;
  };
  isActive?: () => boolean | Promise<boolean>;
}

export type ErrorCode =
  | 'not_connected'
  | 'auth'
  | 'forbidden'
  | 'share_forbidden'
  | 'not_found'
  | 'exists'
  | 'quota'
  | 'too_large'
  | 'locked'
  | 'rate_limited'
  | 'timeout'
  | 'unreachable'
  | 'blocked'
  | 'maintenance'
  | 'server'
  | 'cancelled'
  | 'wrong_server'
  | 'login_expired'
  | 'bad_answer'
  | 'rejected'
  | 'attach_refused'
  | 'mail_rate_limited'
  | 'mail_upload'
  | 'switched'
  | 'unsupported'
  | 'unknown';

export interface ErrorInfo {
  status?: number;
  detail?: string;
}

export interface JmapBlob {
  blobId: string;
  type?: string;
  size?: number;
}

export interface AttachmentPayload {
  blobId: string;
  name: string;
  type: string;
  size: number;
}

export interface ShareLinkInput {
  id?: string;
  name: string;
  type?: string;
  size?: number;
  url: string;
}

export interface FileLinkItem {
  name: string;
  url: string;
  icon?: unknown;
  size?: number;
}

export interface PromptField {
  name: string;
  label: string;
  placeholder?: string;
  required?: boolean;
}

export interface PromptOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  fields: PromptField[];
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export interface OpenDialogOptions {
  extraProps?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StorageChangeCallback {
  (): void;
}

export interface PluginStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  onChange?(key: string, listener: StorageChangeCallback): (() => void) | void;
}

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

export interface PluginSettings {
  offerLargeUpload?: boolean;
  largeFileMb?: number;
  uploadFolder?: string;
  folderLayout?: 'flat' | 'date' | string;
}

export interface OffloadFileInfo {
  name: string;
  size: number;
  type?: string;
  tooLarge?: boolean;
  limit?: number;
  batch?: {
    id?: string;
    files?: Array<{ name: string; size: number; tooLarge?: boolean }>;
  };
}

export interface PickerResultLink {
  name: string;
  url: string;
  type?: string;
  size?: number;
}

export interface PickerResult {
  action?: 'attach' | 'links' | string;
  attached?: number;
  links?: PickerResultLink[];
}

export interface EmailAttachmentData {
  data: BlobPart;
  type?: string;
  name?: string;
}

export interface PluginHostApi {
  storage: PluginStorage;
  config: {
    get(): Promise<RawConfigInput | null | undefined>;
  };
  plugin?: {
    settings?: PluginSettings;
  };
  i18n: {
    t: TranslateFn;
    getLocale: () => string | undefined;
    onLocaleChange(listener: () => void): (() => void) | void;
  };
  jmap: {
    uploadBlob(bytes: Uint8Array | ArrayBuffer, name: string, type: string): Promise<JmapBlob>;
  };
  compose: {
    open(payload: { attachments: AttachmentPayload[] }): Promise<unknown>;
  };
  composer?: {
    attach?(payload: AttachmentPayload): Promise<boolean | void>;
    addFileLinks?(composerId: string, links: FileLinkItem[], theme: unknown): Promise<boolean | number | void>;
  };
  upfiles?: {
    get(fileId: string): Promise<File | null | undefined>;
    progress(fileId: string, loaded: number, total: number): Promise<boolean | void>;
  };
  toast?: {
    success(message: string): void;
    error(message: string): void;
    info(message:string): void
  };
  ui: {
    downloadFile(payload: {
      content: Uint8Array | ArrayBuffer | Blob | File | string;
      filename: string;
      contentType: string;
    }): Promise<void>;
    prompt(options: PromptOptions): Promise<{ name?: string } | null | undefined>;
    openDialog(options: OpenDialogOptions): Promise<unknown>;
    /** The host's own dialog; `window.confirm` is unavailable in the sandboxed frame. */
    confirm(options: ConfirmOptions): Promise<boolean>;
    setOfferedSlots(slots: unknown): Promise<void> | void;
    openExternalUrl(url: string): void;
    setActions?(surface: string, actions: ActionDescriptor[]): Promise<void>;
    setPages?(pages: PageDescriptor[]): Promise<void>;
  };
  isActive?: () => boolean | Promise<boolean>;
  log?: {
    warn(message: string, detail?: unknown): void;
  };
  email?: {
    get?(emailId: string, accountId?: string): Promise<EmailSummary | null | undefined>;
    getRaw?(emailId: string, accountId?: string): Promise<BlobPart>;
    getAttachment?(emailId: string, blobId: string, accountId?: string): Promise<EmailAttachmentData>;
  };
}

export interface ActionDescriptor {
  id: string;
  label: string;
  icon?: string;
  order?: number;
  static?: boolean;
  acceptNoBlobId?: boolean;
}

export interface PageDescriptor {
  id: string;
  title: string;
  icon?: string;
}

export interface EmailSummary {
  subject?: string;
}

export interface ActionContextPayload {
  surface?: string;
  actionId?: string;
  context?: {
    composerId?: string;
    accountId?: string;
    emailId?: string;
    blobId?: string;
    name?: string;
    size?: number;
  };
}