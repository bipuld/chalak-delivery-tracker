export async function sendFile(url: string, uri: string, headers: Record<string, string>, onProgress: (part: number) => void) {
  // A browser forgets chosen files when the page is loaded again.
  const file = await fetch(uri).then((r) => r.blob()).catch(() => null);
  if (!file) return { status: 410, body: '' };
  return new Promise<{ status: number; body: string }>((done, failed) => {
    const r = new XMLHttpRequest();
    r.open('POST', url);
    for (const [k, v] of Object.entries(headers)) r.setRequestHeader(k, v);
    r.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    r.onload = () => done({ status: r.status, body: r.responseText });
    r.onerror = () => failed(new Error('network'));
    r.send(file);
  });
}
