import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { cacheDirectory, copyAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

const LIMIT = 850_000; // base64 characters the server accepts, with a margin

/** A small JPEG as base64, or null if no photo was taken. */
export async function takePhoto(face = false): Promise<string | null | 'denied'> {
  if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'denied';
  const shot = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'], quality: 0.7, cameraType: face ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
  });
  if (shot.canceled) return null;
  for (const [width, compress] of [[1100, 0.5], [800, 0.4], [600, 0.3]] as const) {
    const image = await ImageManipulator.manipulate(shot.assets[0].uri).resize({ width }).renderAsync();
    const { base64 } = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
    if (base64 && base64.length < LIMIT) return base64.replace(/^data:[^,]*,/, '');
  }
  return null;
}

export interface Picked { kind: 'photo' | 'video' | 'file'; uri: string; width: number; height: number; seconds: number; name?: string; size?: number }
export type Source = 'camera' | 'film' | 'library' | 'file';

/** How many go out at once. */
export const MOST = 20;

/** Photos, videos or files for a message, handed over one by one as each is ready. */
export async function pickMedia(source: Source, most: number, ready: (p: Picked) => void): Promise<'denied' | void> {
  if (source === 'file') {
    const android = Platform.OS === 'android';
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: !android, multiple: true });
    for (const f of (r.assets ?? []).slice(0, most)) {
      let uri = f.uri;
      if (android) {
        // The picker's own copy lies where the app may not read it inside Expo Go, so this makes one.
        uri = `${cacheDirectory}${randomUUID()}`;
        await copyAsync({ from: f.uri, to: uri });
      }
      ready({ kind: 'file', uri, width: 0, height: 0, seconds: 0, name: f.name, size: f.size ?? 0 });
    }
    return;
  }
  if (source !== 'library' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'denied';
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: source === 'camera' ? ['images'] : source === 'film' ? ['videos'] : ['images', 'videos'],
    quality: 0.8, videoMaxDuration: 60, ...(source === 'library' && { allowsMultipleSelection: true, orderedSelection: true, selectionLimit: most }),
    // iPhones otherwise hand over very large files that many computers cannot play.
    videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    videoExportPreset: ImagePicker.VideoExportPreset.MediumQuality,
  };
  const r = source === 'library' ? await ImagePicker.launchImageLibraryAsync(options) : await ImagePicker.launchCameraAsync(options);
  let bad: unknown;
  for (const a of (r.assets ?? []).slice(0, most))
    try {
      ready(await prepared(a));
    } catch (e) {
      bad = e; // the others still go
    }
  if (bad) throw bad;
}

async function prepared(a: Pick<ImagePicker.ImagePickerAsset, 'uri' | 'width' | 'height' | 'type' | 'mimeType' | 'duration'>): Promise<Picked> {
  if (a.type === 'video' || a.mimeType?.startsWith('video/'))
    return { kind: 'video', uri: a.uri, width: a.width ?? 0, height: a.height ?? 0, seconds: Math.round((a.duration ?? 0) / (Platform.OS === 'web' ? 1 : 1000)) };
  const wide = a.width >= a.height;
  const size = Math.min(1600, Math.max(a.width, a.height) || 1600);
  const image = await ImageManipulator.manipulate(a.uri).resize(wide ? { width: size } : { height: size }).renderAsync();
  const small = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
  return { kind: 'photo', uri: small.uri, width: small.width, height: small.height, seconds: 0 };
}

/** What was dropped or pasted into the page on a computer. */
export async function takeFiles(files: File[], most: number, ready: (p: Picked) => void) {
  for (const f of files.slice(0, most)) {
    const uri = URL.createObjectURL(f);
    const plain: Picked = { kind: 'file', uri, width: 0, height: 0, seconds: 0, name: f.name, size: f.size };
    try {
      if (/^image\/(jpeg|png|webp|gif|bmp)$/.test(f.type)) {
        const { width, height } = await createImageBitmap(f);
        ready(await prepared({ uri, width, height, type: 'image' }));
      } else if (/^video\/(mp4|webm)$/.test(f.type)) {
        const v = document.createElement('video');
        await new Promise((done, failed) => { v.onloadedmetadata = done; v.onerror = failed; v.preload = 'metadata'; v.src = uri; });
        ready(await prepared({ uri, width: v.videoWidth, height: v.videoHeight, type: 'video', duration: Number.isFinite(v.duration) ? v.duration : 0 }));
      } else ready(plain);
    } catch {
      ready(plain); // a picture that this browser cannot read still goes as a file
    }
  }
}

/** A square photo for the profile, as base64. Phones let the person choose the part to keep. */
export async function pickPortrait(camera: boolean): Promise<string | null | 'denied'> {
  if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'denied';
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: Platform.OS !== 'web', aspect: [1, 1], quality: 0.9, cameraType: ImagePicker.CameraType.front };
  const r = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const image = await ImageManipulator.manipulate(a.uri).renderAsync();
  const side = Math.min(image.width, image.height);
  const square = await ImageManipulator.manipulate(a.uri)
    .crop({ originX: Math.floor((image.width - side) / 2), originY: Math.floor((image.height - side) / 2), width: side, height: side })
    .resize({ width: Math.min(720, side) }).renderAsync();
  const { base64 } = await square.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
  return base64?.replace(/^data:[^,]*,/, '') ?? null;
}
