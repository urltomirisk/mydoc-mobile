import { Platform } from 'react-native';
import { almatyDate } from '../domain/logic';
import type { Appointment } from '../domain/types';

export type CalendarResult = 'saved' | 'canceled' | 'unsupported' | 'error';

/**
 * Открывает системное окно «Добавить событие» с данными приёма. Разрешения на доступ к календарю не требуются:
 * пользователь сам подтверждает сохранение в окне ОС.
 */
export async function addAppointmentToCalendar(a: Appointment, clinicName: string): Promise<CalendarResult> {
  if (Platform.OS === 'web') return 'unsupported';
  try {
    const { createEventInCalendarAsync } = await import('expo-calendar/legacy');
    const res = await createEventInCalendarAsync({
      title: `Приём: ${a.serviceNames.join(', ') || 'MyDoc'}`,
      startDate: almatyDate(a.day, a.timeFrom),
      endDate: almatyDate(a.day, a.timeTo),
      timeZone: 'Asia/Almaty',
      location: clinicName,
      notes: `Врач: ${a.doctorName}. Запись создана в приложении MyDoc.`,
      alarms: [{ relativeOffset: -120 }, { relativeOffset: -1440 }],
    });
    return res.action === 'canceled' ? 'canceled' : 'saved';
  } catch {
    return 'error';
  }
}
