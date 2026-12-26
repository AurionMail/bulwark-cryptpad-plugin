export type BinaryInput = string | Blob | File | ArrayBuffer | Uint8Array;

export async function fileBlobToBytes(fileOrBytes: BinaryInput): Promise<string | Uint8Array> {
  if (typeof fileOrBytes === 'string') {
    return fileOrBytes;
  }
  if (fileOrBytes instanceof Blob) {
    return new Uint8Array(await fileOrBytes.arrayBuffer());
  }
  if (fileOrBytes instanceof ArrayBuffer) {
    return new Uint8Array(fileOrBytes);
  }
  return fileOrBytes;
}