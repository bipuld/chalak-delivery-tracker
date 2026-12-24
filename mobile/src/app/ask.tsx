import { Ask } from '@/components/Ask';
import { goBack } from '@/lib/back';

import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAvoidingView } from 'react-native';
import { useColors } from '@/lib/theme';

export default function AskScreen() {
  const color = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.page }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}><Ask onClose={goBack} /></KeyboardAvoidingView>
    </SafeAreaView>
  );
}
