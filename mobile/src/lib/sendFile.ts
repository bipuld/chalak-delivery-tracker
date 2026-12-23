import { FileSystemUploadType, getInfoAsync, uploadAsync } from 'expo-file-system/legacy';

/** Sends a file from this phone as the whole request, without loading it into memory. */
export async function sendFile(url: string, uri: string, headers: Record<string, string>) {
  if (!(await getInfoAsync(uri)).exists) return { status: 410, body: '' };
  const r = await uploadAsync(url, uri, { httpMethod: 'POST', uploadType: FileSystemUploadType.BINARY_CONTENT, headers });
  return { status: r.status, body: r.body };
}
