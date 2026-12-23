import { createUploadTask, FileSystemUploadType, getInfoAsync } from 'expo-file-system/legacy';

/** Sends a file from this phone as the whole request, without loading it into memory. */
export async function sendFile(url: string, uri: string, headers: Record<string, string>, onProgress: (part: number) => void) {
  if (!(await getInfoAsync(uri)).exists) return { status: 410, body: '' };
  const task = createUploadTask(url, uri, { httpMethod: 'POST', uploadType: FileSystemUploadType.BINARY_CONTENT, headers }, (p) =>
    onProgress(p.totalBytesSent / Math.max(1, p.totalBytesExpectedToSend)),
  );
  const r = await task.uploadAsync();
  if (!r) throw new Error('stopped');
  return { status: r.status, body: r.body };
}
