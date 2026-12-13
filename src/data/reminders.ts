// Локальные напоминания о приёме (ТЗ 8.1: за 48 часов и за 2 часа). Планируются на самом телефоне
// и не зависят от сервера. Серверные push-уведомления из событий MyDoc не реализованы (нет методов в API).
// В тексте нет медицинских сведений (ТЗ 10): только дата, время и название клиники.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { formatDateRu, reminderTimes } from '../domain/logic';
import type { Appointment } from '../domain/types';

const KEY = 'reminders_enabled_v1';
const ID_PREFIX = 'appt-reminder-';

export type ReminderResult = 'scheduled' | 'disabled' | 'denied' | 'unsupported' | 'error';

export async function remindersEnabled(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(KEY)) !== 'off'; } catch { return true; }
}

export async function setRemindersEnabled(on: boolean): Promise<void> {
  try { await AsyncStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* не критично */ }
}

async function loadModule() {
  if (Platform.OS === 'web') return null;
  try { return await import('expo-notifications'); } catch { return null; }
}

/**
 * Пересоздаёт напоминания по списку предстоящих записей одной клиники: отменяет прежние (наши) и планирует будущие.
 * Возвращает количество запланированных напоминаний или причину, по которой их нет.
 */
export async function syncReminders(clinicId: number, upcoming: Appointment[], clinicNames: Record<number, string>): Promise<{ result: ReminderResult; count: number }> {
  const N = await loadModule();
  if (!N) return { result: 'unsupported', count: 0 };
  try {
    const scheduled = await N.getAllScheduledNotificationsAsync();
    await Promise.all(scheduled.filter((s) => s.identifier.startsWith(`${ID_PREFIX}${clinicId}-`)).map((s) => N.cancelScheduledNotificationAsync(s.identifier)));
    if (!(await remindersEnabled())) return { result: 'disabled', count: 0 };

    let perm = await N.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await N.requestPermissionsAsync();
    if (!perm.granted) return { result: 'denied', count: 0 };

    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('reminders', { name: 'Напоминания о приёмах', importance: N.AndroidImportance.DEFAULT });
    }
    const now = new Date();
    let count = 0;
    for (const a of upcoming) {
      for (const r of reminderTimes(a, now)) {
        const when = r.kind === '48h' ? 'через 2 дня' : 'через 2 часа';
        await N.scheduleNotificationAsync({
          identifier: `${ID_PREFIX}${a.clinicId}-${a.id}-${r.kind}`,
          content: {
            title: 'Напоминание о приёме',
            body: `Приём ${when}: ${formatDateRu(a.day)}, ${a.timeFrom}. ${clinicNames[a.clinicId] ?? 'Клиника'}`,
          },
          trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: 'reminders' },
        });
        count++;
      }
    }
    return { result: 'scheduled', count };
  } catch {
    return { result: 'error', count: 0 };
  }
}

/** Показывать уведомление и когда приложение открыто. */
export async function initNotificationHandler(): Promise<void> {
  const N = await loadModule();
  if (!N) return;
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}
