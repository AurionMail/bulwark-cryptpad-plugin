export async function fileBlobToBytes(fileOrBytes) {
     let content;
  if (typeof fileOrBytes === 'string') {
    content = fileOrBytes;
  } else if (fileOrBytes instanceof Blob) {
    // File extends Blob, so this covers both File and Blob
    content = new Uint8Array(await fileOrBytes.arrayBuffer());
  } else if (fileOrBytes instanceof ArrayBuffer) {
    content = new Uint8Array(fileOrBytes);
  } else {
    content = fileOrBytes;
  }
  return content;
}