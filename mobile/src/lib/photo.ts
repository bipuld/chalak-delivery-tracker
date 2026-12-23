import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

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
