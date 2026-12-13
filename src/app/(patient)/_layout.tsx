import React from 'react';
import { Tabs } from 'expo-router/js-tabs';
import { colors } from '../../ui/theme';
import { useSession } from '../../state/session';
import { tabIcon } from '../../ui/shared';

const icon = tabIcon;

export default function PatientTabs() {
  const { session } = useSession();
  // При выходе или смене роли экраны не должны рендериться без сессии
  if (!session || session.activeRole !== 'patient') return null;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarLabelStyle: { fontSize: 12, fontWeight: '600' } }}>
      <Tabs.Screen name="index" options={{ title: 'Записи', tabBarIcon: icon('📅') }} />
      <Tabs.Screen name="book" options={{ title: 'Запись', tabBarIcon: icon('➕') }} />
      <Tabs.Screen name="records" options={{ title: 'Карта', tabBarIcon: icon('📋') }} />
      <Tabs.Screen name="profile" options={{ title: 'Профиль', tabBarIcon: icon('👤') }} />
    </Tabs>
  );
}
