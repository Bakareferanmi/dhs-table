import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Logo } from '../components/Logo';

// Onboarding: the logo alone. Long-press it to open About (version and update status).
export default function Onboarding() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }}>
      <Pressable onLongPress={() => router.push('/about')} accessibilityLabel="DHS Table">
        <Logo size={132} />
      </Pressable>
    </View>
  );
}
