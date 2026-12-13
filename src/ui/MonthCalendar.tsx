import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { addMonths, monthGrid, monthTitle } from '../domain/logic';
import { colors, radius, space } from './theme';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

interface Props {
  /** Первое число показываемого месяца (YYYY-MM-01). */
  month: string;
  /** Количество записей по дням. Дни без записей серые и недоступны для нажатия. */
  counts: Record<string, number>;
  selected: string | null;
  today: string;
  loading?: boolean;
  onSelect: (day: string) => void;
  onMonthChange: (month: string) => void;
}

function plural(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'запись';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'записи';
  return 'записей';
}

/** Календарь месяца: дни с записями подсвечены и показывают их количество, пустые дни серые и неактивные. */
export function MonthCalendar({ month, counts, selected, today, loading, onSelect, onMonthChange }: Props) {
  const weeks = monthGrid(month);
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel="Предыдущий месяц" onPress={() => onMonthChange(addMonths(month, -1))} style={styles.nav}>
          <Text style={styles.navText}>‹</Text>
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text accessibilityRole="header" style={styles.title}>{monthTitle(month)}</Text>
          {loading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Следующий месяц" onPress={() => onMonthChange(addMonths(month, 1))} style={styles.nav}>
          <Text style={styles.navText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.row}>
        {WEEKDAYS.map((w, i) => <Text key={w} style={[styles.weekday, i >= 5 && { color: colors.danger }]}>{w}</Text>)}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} style={styles.row}>
          {week.map((day, di) => {
            if (!day) return <View key={di} style={styles.cell} />;
            const n = counts[day] ?? 0;
            const busy = n > 0;
            const isSel = day === selected;
            const isToday = day === today;
            return (
              <View key={day} style={styles.cell}>
                <Pressable
                  disabled={!busy}
                  onPress={() => onSelect(day)}
                  accessibilityRole="button"
                  accessibilityLabel={`${Number(day.slice(8))} число, ${busy ? `${n} ${plural(n)}` : 'записей нет'}`}
                  accessibilityState={{ disabled: !busy, selected: isSel }}
                  style={[
                    styles.day,
                    busy && { backgroundColor: colors.primarySoft },
                    isSel && { backgroundColor: colors.primary },
                    isToday && { borderWidth: 2, borderColor: colors.primary },
                  ]}
                >
                  <Text style={[styles.dayText, busy ? { color: colors.text, fontWeight: '800' } : { color: '#B5C0C4' }, isSel && { color: '#fff' }]}>
                    {Number(day.slice(8))}
                  </Text>
                  {busy ? <Text style={[styles.count, isSel && { color: '#fff' }]}>{n}</Text> : null}
                </Pressable>
              </View>
            );
          })}
        </View>
      ))}
      <Text style={styles.legend}>Число под датой — количество записей. Серые дни без записей недоступны.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: radius, padding: space.md, borderWidth: 1, borderColor: colors.border, gap: 4 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  title: { fontSize: 17, fontWeight: '800', color: colors.text },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.primarySoft },
  navText: { fontSize: 24, color: colors.primaryDark, fontWeight: '700', marginTop: -2 },
  row: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '700', color: colors.muted, paddingVertical: 4 },
  cell: { flex: 1, aspectRatio: 1, padding: 2 },
  day: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 15 },
  count: { fontSize: 10, fontWeight: '800', color: colors.primaryDark, marginTop: -1 },
  legend: { fontSize: 11, color: colors.muted, marginTop: 4 },
});
