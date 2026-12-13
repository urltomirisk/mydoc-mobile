import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Banner, Button, Card, Chip, H1, H2, P, Row, Screen, StateView } from '../../ui/kit';
import { colors } from '../../ui/theme';
import { AppointmentCard, ClinicSwitcher } from '../../ui/shared';
import { dataSource } from '../../data';
import { formatDateRu, relativeDay, splitAppointments, todayIso, minutesToHhmm } from '../../domain/logic';
import { addAppointmentToCalendar } from '../../data/calendar';
import type { Appointment } from '../../domain/types';
import { useAuthed } from '../../state/session';
import { toApiError, useAsync } from '../../state/useAsync';
import { PayControl } from '../../ui/PayControl';
import { syncReminders, type ReminderResult } from '../../data/reminders';

function nowParts() {
  const n = new Date();
  return { date: todayIso(n), time: minutesToHhmm(n.getHours() * 60 + n.getMinutes()) };
}

function Reschedule({ appt, onDone }: { appt: Appointment; onDone: () => void }) {
  const { session } = useAuthed();
  const [date, setDate] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const av = useAsync(() => dataSource.getAvailability(session, appt.clinicId, appt.serviceIds, appt.doctorId, date), [appt.id, date]);

  async function pick(timeFrom: string) {
    const day = av.data?.date;
    if (!day) return;
    setBusy(true);
    setErr(null);
    try {
      await dataSource.rescheduleAppointment(session, appt, day, timeFrom);
      onDone();
    } catch (e) {
      setErr(toApiError(e).message);
      av.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <H2>Выберите новое время</H2>
      <StateView state={av} empty="Нет свободного времени">
        {(d) => (
          <>
            <Row>{d.availableDates.slice(0, 10).map((x) => <Chip key={x} label={formatDateRu(x).slice(0, -5)} selected={x === d.date} onPress={() => setDate(x)} />)}</Row>
            <Row>{d.slots.map((s) => <Chip key={s.fromTime} label={s.fromTime} disabled={busy} onPress={() => pick(s.fromTime)} />)}</Row>
          </>
        )}
      </StateView>
      {err ? <Banner tone="danger">{err}</Banner> : null}
    </>
  );
}

export default function PatientHome() {
  const { session, clinic, setClinicId } = useAuthed();
  const clinicId = clinic?.id ?? 0;
  const list = useAsync(() => dataSource.patientAppointments(session, clinicId), [clinicId, session.token], !!clinic);
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => { if (clinic) list.reload(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId]));

  const cancel = (a: Appointment) => {
    Alert.alert('Отменить запись?', `${formatDateRu(a.day)}, ${a.timeFrom} — ${a.doctorName}`, [
      { text: 'Нет', style: 'cancel' },
      {
        text: 'Отменить запись', style: 'destructive',
        onPress: async () => {
          try { await dataSource.cancelAppointment(session, a); setError(null); list.reload(); } catch (e) { setError(toApiError(e).message); }
        },
      },
    ]);
  };

  const split = list.data ? splitAppointments(list.data, nowParts()) : null;
  const next = split?.upcoming[0];
  const [remind, setRemind] = useState<{ result: ReminderResult; count: number } | null>(null);
  useEffect(() => {
    if (!list.data || !clinic) return;
    const names = Object.fromEntries(session.clinics.map((c) => [c.id, c.name]));
    const up = splitAppointments(list.data, nowParts()).upcoming;
    let alive = true;
    syncReminders(clinic.id, up, names).then((r) => { if (alive) setRemind(r); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, clinic?.id]);
  const [calMsg, setCalMsg] = useState<string | null>(null);

  async function addToCalendar(a: Appointment) {
    const res = await addAppointmentToCalendar(a, clinic?.name ?? '');
    setCalMsg(res === 'saved' ? 'Событие добавлено в календарь телефона.' : res === 'unsupported' ? 'Добавление в календарь доступно в мобильном приложении.' : res === 'error' ? 'Не удалось открыть календарь.' : null);
  }

  return (
    <Screen state={list}>
      <H1>Мои записи</H1>
      <ClinicSwitcher clinics={session.clinics} value={clinic?.id ?? null} onChange={setClinicId} />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {next ? (
        <Card style={{ backgroundColor: colors.primary, borderColor: colors.primary }}>
          <Text style={{ color: '#CFEDEA', fontWeight: '700', fontSize: 12, letterSpacing: 1 }}>БЛИЖАЙШИЙ ПРИЁМ · {relativeDay(next.day, nowParts().date).toUpperCase()}</Text>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>{formatDateRu(next.day)}, {next.timeFrom}</Text>
          <Text style={{ color: '#fff', fontSize: 15 }}>{next.doctorName}</Text>
          <Text style={{ color: '#CFEDEA', fontSize: 13 }}>{next.serviceNames.join(', ')} · {clinic?.name}</Text>
          <Button kind="secondary" title="Добавить в календарь телефона" onPress={() => addToCalendar(next)} />
          {calMsg ? <Text style={{ color: '#fff', fontSize: 13 }}>{calMsg}</Text> : null}
        </Card>
      ) : null}
      {remind?.result === 'scheduled' && remind.count > 0 ? <P muted>Напоминания за 48 часов и за 2 часа до приёма запланированы на телефоне: {remind.count}.</P> : null}
      {remind?.result === 'denied' ? <P muted>Напоминания выключены: разрешите уведомления для приложения в настройках телефона.</P> : null}
      <H2>Предстоящие</H2>
      <StateView state={{ ...list, data: split?.upcoming }} empty="Нет предстоящих записей. Откройте вкладку «Запись», чтобы записаться.">
        {(items) => items.map((a) => (
          <AppointmentCard key={a.id} a={a}>
            {editing === a.id ? (
              <>
                <Reschedule appt={a} onDone={() => { setEditing(null); list.reload(); }} />
                <Button kind="secondary" title="Закрыть" onPress={() => setEditing(null)} />
              </>
            ) : (
              <>
                <PayControl a={a} clinicName={clinic?.name} />
                <Row>
                  <Button kind="secondary" title="Перенести" onPress={() => setEditing(a.id)} />
                  <Button kind="danger" title="Отменить" onPress={() => cancel(a)} />
                </Row>
              </>
            )}
          </AppointmentCard>
        ))}
      </StateView>
      <H2>История посещений</H2>
      {split && split.past.length === 0 ? <P muted>Посещений пока нет</P> : null}
      {split?.past.map((a) => <AppointmentCard key={a.id} a={a} />)}
    </Screen>
  );
}
