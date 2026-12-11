import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { useOTA } from '../updates/useOTA';

export default function About() {
  const ota = useOTA({ auto: false });
  const row = (k: string, v: string) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EAEAEA' }}>
      <Text style={{ color: '#6B6B6B' }}>{k}</Text><Text style={{ fontWeight: '600' }}>{v}</Text>
    </View>
  );
  const status = !ota.enabled ? 'Updates are off in development' : ota.ready ? 'Update ready' : ota.downloading ? 'Downloading' : ota.checking ? 'Checking' : ota.error ? 'Could not check. Try when online' : 'Up to date';
  const btn = (label: string, onPress: () => void, dark = true) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? '#111' : '#fff', borderWidth: dark ? 0 : 1, borderColor: '#EAEAEA' }}>
      <Text style={{ color: dark ? '#fff' : '#111', fontWeight: '600', fontSize: 16 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ flex: 1, padding: 24, paddingTop: 64, gap: 20, backgroundColor: '#fff' }}>
      <Text style={{ fontSize: 26, fontWeight: '600' }}>About</Text>
      <View>
        {row('Version', Constants.expoConfig?.version ?? '-')}
        {row('Channel', ota.channel ?? 'none')}
        {row('Update', ota.updateId ? ota.updateId.slice(0, 8) : 'built in')}
        {row('Status', status)}
      </View>
      <View style={{ marginTop: 'auto', gap: 12 }}>
        {ota.ready ? btn('Restart to apply', ota.restart) : btn('Check for updates', ota.check)}
        {btn('Back', () => router.back(), false)}
      </View>
    </View>
  );
}
