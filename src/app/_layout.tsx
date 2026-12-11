import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { UpdateBanner } from '../components/UpdateBanner';

export default function Layout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#fff' } }} />
      <UpdateBanner />
    </>
  );
}
