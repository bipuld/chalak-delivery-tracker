export async function sendFile(url: string, uri: string, headers: Record<string, string>) {
  // A browser forgets chosen files when the page is loaded again.
  const file = await fetch(uri).then((r) => r.blob()).catch(() => null);
  if (!file) return { status: 410, body: '' };
  const r = await fetch(url, { method: 'POST', headers, body: file });
  return { status: r.status, body: await r.text() };
}
