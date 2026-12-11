import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOTA } from '../updates/useOTA';

/** Appears only when an update has been downloaded and is waiting to be applied. */
export function UpdateBanner() {
  const { ready, restart } = useOTA();
  const insets = useSafeAreaInsets();
  if (!ready) return null;
  return (
    <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16, backgroundColor: '#111', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text style={{ color: '#fff', fontSize: 15 }}>Update ready</Text>
      <Pressable accessibilityRole="button" onPress={restart} style={{ backgroundColor: '#fff', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14 }}>
        <Text style={{ color: '#111', fontWeight: '600' }}>Restart</Text>
      </Pressable>
    </View>
  );
}
