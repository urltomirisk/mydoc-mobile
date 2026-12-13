import React from 'react';
import { Tabs } from 'expo-router/js-tabs';
import { colors } from '../../ui/theme';
import { useSession } from '../../state/session';
import { tabIcon } from '../../ui/shared';

export default function DoctorTabs() {
  const { session } = useSession();
  // При выходе или смене роли экраны не должны рендериться без сессии
  if (!session || session.activeRole !== 'doctor') return null;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarLabelStyle: { fontSize: 12, fontWeight: '600' } }}>
      <Tabs.Screen name="index" options={{ title: 'Расписание', tabBarIcon: tabIcon('🗓') }} />
      <Tabs.Screen name="profile" options={{ title: 'Профиль', tabBarIcon: tabIcon('👤') }} />
    </Tabs>
  );
}
