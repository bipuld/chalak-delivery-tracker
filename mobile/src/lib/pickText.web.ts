import * as DocumentPicker from 'expo-document-picker';

export async function pickText() {
  const r = await DocumentPicker.getDocumentAsync({ type: ['text/csv', '.csv', 'text/plain'] });
  return r.canceled ? null : ((await r.assets[0].file?.text()) ?? null);
}
