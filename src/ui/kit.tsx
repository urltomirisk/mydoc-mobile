import React, { type ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, space } from './theme';
import type { DataOrigin } from '../domain/types';
import type { AsyncState } from '../state/useAsync';

export function Screen({ children, state, scroll = true, edges = ['top'] }: {
  children: ReactNode; state?: AsyncState<unknown>; scroll?: boolean; edges?: ('top' | 'bottom')[];
}) {
  const body = (
    <View style={{ padding: space.lg, gap: space.md }}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={edges}>
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          refreshControl={state ? <RefreshControl refreshing={state.refreshing} onRefresh={state.reload} /> : undefined}
        >
          {body}
        </ScrollView>
      ) : body}
    </SafeAreaView>
  );
}

export function H1({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.h1}>{children}</Text>;
}
export function H2({ children }: { children: ReactNode }) {
  return <Text accessibilityRole="header" style={styles.h2}>{children}</Text>;
}
export function P({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<ViewStyle> }) {
  return <Text style={[styles.p, muted && { color: colors.muted }, style as object]}>{children}</Text>;
}

export function Card({ children, onPress, style }: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  const content = <View style={[styles.card, style]}>{children}</View>;
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{content}</Pressable> : content;
}

export function Button({ title, onPress, kind = 'primary', loading, disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger'; loading?: boolean; disabled?: boolean;
}) {
  const off = disabled || loading;
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.dangerSoft : colors.primarySoft;
  const fg = kind === 'primary' ? '#fff' : kind === 'danger' ? colors.danger : colors.primaryDark;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.btn, { backgroundColor: bg, opacity: off ? 0.55 : pressed ? 0.85 : 1 }]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        accessibilityLabel={label}
        {...props}
        style={[styles.input, props.multiline && { minHeight: 90, textAlignVertical: 'top' }, error ? { borderColor: colors.danger } : null]}
      />
      {error ? <Text style={styles.err}>{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, disabled }: { label: string; selected?: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      disabled={disabled} onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: colors.primary, borderColor: colors.primary }, disabled && { opacity: 0.4 }]}
    >
      <Text style={{ color: selected ? '#fff' : colors.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ text, tone = 'muted' }: { text: string; tone?: 'ok' | 'warn' | 'danger' | 'muted' | 'primary' }) {
  const map = {
    ok: [colors.okSoft, colors.ok], warn: [colors.warnSoft, colors.warn], danger: [colors.dangerSoft, colors.danger],
    muted: ['#E8EEF0', colors.muted], primary: [colors.primarySoft, colors.primaryDark],
  } as const;
  const [bg, fg] = map[tone];
  return <View style={[styles.badge, { backgroundColor: bg }]}><Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{text}</Text></View>;
}

/** Различает данные из MyDoc и демонстрационные. */
export function OriginBadge({ origin }: { origin: DataOrigin }) {
  return origin === 'demo' ? <Badge text="ДЕМО" tone="warn" /> : <Badge text="MyDoc" tone="ok" />;
}

export function Banner({ tone = 'warn', children }: { tone?: 'warn' | 'danger' | 'ok'; children: ReactNode }) {
  const bg = tone === 'warn' ? colors.warnSoft : tone === 'danger' ? colors.dangerSoft : colors.okSoft;
  const fg = tone === 'warn' ? colors.warn : tone === 'danger' ? colors.danger : colors.ok;
  return <View style={{ backgroundColor: bg, padding: space.md, borderRadius: 10 }}><Text style={{ color: fg, fontSize: 13 }}>{children}</Text></View>;
}

/** Единое отображение состояний загрузки / ошибки / пустого списка. */
export function StateView<T>({ state, empty, children }: {
  state: AsyncState<T>; empty?: string; children: (data: T) => ReactNode;
}) {
  if (state.loading) return <View style={{ padding: space.xl }}><ActivityIndicator color={colors.primary} /></View>;
  if (state.error) {
    return (
      <Banner tone="danger">
        {state.error.message}
        {'\n'}
        <Text onPress={state.reload} style={{ fontWeight: '700', textDecorationLine: 'underline' }}>Повторить</Text>
      </Banner>
    );
  }
  const data = state.data;
  if (data === undefined || data === null || (Array.isArray(data) && data.length === 0)) {
    return <P muted>{empty ?? 'Нет данных'}</P>;
  }
  return <>{children(data)}</>;
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  h1: { fontSize: 24, fontWeight: '800', color: colors.text },
  h2: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: space.sm },
  p: { fontSize: 15, color: colors.text, lineHeight: 21 },
  card: { backgroundColor: colors.card, borderRadius: radius, padding: space.lg, gap: 6, borderWidth: 1, borderColor: colors.border },
  btn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  btnText: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff', paddingHorizontal: 14, fontSize: 16, color: colors.text },
  err: { color: colors.danger, fontSize: 12 },
  chip: { paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, alignSelf: 'flex-start' },
});
