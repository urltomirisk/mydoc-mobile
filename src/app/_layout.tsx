import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../state/session';
import { colors } from '../ui/theme';
import { initNotificationHandler } from '../data/reminders';

/** Маршрутизация по состоянию сессии и активной роли. */
function Gate() {
  const { ready, session } = useSession();
  const router = useRouter();
  const segments = useSegments();
  const top = segments[0] as string | undefined;

  useEffect(() => {
    if (!ready) return;
    const doctorArea = top === '(doctor)' || top === 'patient-card' || top === 'protocol' || top === 'prescription' || top === 'document';
    if (!session) {
      if (top !== 'login') router.replace('/login');
    } else if (session.activeRole === 'doctor') {
      if (!doctorArea) router.replace('/(doctor)');
    } else if (top !== '(patient)') {
      router.replace('/(patient)');
    }
  }, [ready, session, top, router]);

  if (!ready) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.primary} size="large" /></View>;
  }
  return (
    <Stack screenOptions={{ headerTintColor: colors.primaryDark, headerStyle: { backgroundColor: colors.bg }, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="(patient)" options={{ headerShown: false }} />
      <Stack.Screen name="(doctor)" options={{ headerShown: false }} />
      <Stack.Screen name="patient-card/[id]" options={{ title: 'Карточка пациента' }} />
      <Stack.Screen name="protocol" options={{ title: 'Протокол приёма' }} />
      <Stack.Screen name="prescription" options={{ title: 'Рецепт' }} />
      <Stack.Screen name="document" options={{ title: 'Материал пациента' }} />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => { initNotificationHandler(); }, []);
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Gate />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
