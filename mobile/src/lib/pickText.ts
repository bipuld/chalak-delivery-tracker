import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

const TYPES = ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'text/plain'];

/** The text of a file the person chooses, or null. */
export async function pickText() {
  const r = await DocumentPicker.getDocumentAsync({ type: TYPES, copyToCacheDirectory: true });
  return r.canceled ? null : new File(r.assets[0].uri).text();
}
