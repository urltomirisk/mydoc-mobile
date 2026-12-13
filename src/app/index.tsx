import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { colors } from '../ui/theme';

// Перенаправление выполняется в Gate (_layout.tsx) в зависимости от сессии и роли.
export default function Index() {
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.primary} /></View>;
}
