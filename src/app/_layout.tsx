import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider } from 'expo-sqlite';
import { UpdateBanner } from '../components/UpdateBanner';
import { DATABASE_NAME, initialiseDatabase } from '../data/database';

export default function Layout() {
  return (
    <SQLiteProvider databaseName={DATABASE_NAME} onInit={initialiseDatabase}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F6F7F9' } }} />
      <UpdateBanner />
    </SQLiteProvider>
  );
}
