import React, { useCallback, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { Banner, Button, H1, H2, P, Row, Screen, StateView } from '../../ui/kit';
import { MonthCalendar } from '../../ui/MonthCalendar';
import { AppointmentCard, ClinicSwitcher } from '../../ui/shared';
import { dataSource } from '../../data';
import { formatDateRu, monthBounds, monthStart, pickDefaultDay, todayIso } from '../../domain/logic';
import { useAuthed } from '../../state/session';
import { toApiError, useAsync } from '../../state/useAsync';
import type { Appointment, DoctorMarkStatus } from '../../domain/types';

export default function DoctorSchedule() {
  const { session, clinic, setClinicId } = useAuthed();
  const router = useRouter();
  const today = todayIso();
  const clinicId = clinic?.id ?? 0;
  const [month, setMonth] = useState(monthStart(today));
  const [picked, setPicked] = useState<string | null>(null);

  const busy = useAsync(
    () => { const b = monthBounds(month); return dataSource.doctorBusyDays(session, clinicId, b.from, b.to); },
    [clinicId, month, session.token], !!clinic,
  );
  // Выбранный день, если в нём есть записи; иначе сегодня (если есть записи) или ближайший день с записями
  const day = busy.data ? (picked && (busy.data[picked] ?? 0) > 0 ? picked : pickDefaultDay(busy.data, today)) : null;
  const list = useAsync(() => dataSource.doctorSchedule(session, clinicId, day!), [clinicId, day, session.token], !!clinic && day !== null);

  // Вернулись на вкладку (например, после протокола) — обновляем отметки и список
  useFocusEffect(useCallback(() => { if (clinic) { busy.reload(); list.reload(); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId]));

  const [markErr, setMarkErr] = useState<string | null>(null);
  async function mark(a: Appointment, status: DoctorMarkStatus) {
    try { setMarkErr(null); await dataSource.setAppointmentStatus(session, a.clinicId, a.id, status); list.reload(); } catch (e) { setMarkErr(toApiError(e).message); }
  }

  const hasAny = busy.data ? Object.values(busy.data).some((n) => n > 0) : false;

  return (
    <Screen state={list}>
      <H1>Расписание</H1>
      {markErr ? <Banner tone="danger">{markErr}</Banner> : null}
      {busy.data && (busy.data[today] ?? 0) > 0 ? <P>Сегодня приёмов: {busy.data[today]}</P> : null}
      <ClinicSwitcher clinics={session.clinics} value={clinic?.id ?? null} onChange={(id) => { setPicked(null); setClinicId(id); }} />
      <MonthCalendar
        month={month} counts={busy.data ?? {}} selected={day} today={today} loading={busy.loading}
        onSelect={setPicked} onMonthChange={(m) => { setMonth(m); setPicked(null); }}
      />
      {month !== monthStart(today) ? <Button kind="secondary" title="К текущему месяцу" onPress={() => { setMonth(monthStart(today)); setPicked(null); }} /> : null}
      {busy.error ? <StateView state={busy}>{() => null}</StateView> : null}
      {busy.data && !hasAny ? <P muted>В этом месяце записей нет. Листайте месяцы стрелками.</P> : null}

      {day ? (
        <>
          <H2>{formatDateRu(day)}</H2>
          <StateView state={list} empty="На этот день записей нет">
            {(items) => items.map((a) => (
              <AppointmentCard key={a.id} a={a} showPatient>
                {a.status !== 'cancelled' ? (
                  <Row>
                    <Button kind="secondary" title="Пациент пришёл" disabled={a.status === 'arrived'} onPress={() => mark(a, 'arrived')} />
                    <Button kind="secondary" title="Не пришёл" disabled={a.status === 'no_show'} onPress={() => mark(a, 'no_show')} />
                  </Row>
                ) : null}
                <Button kind="secondary" title="Карточка пациента"
                  onPress={() => router.push({ pathname: '/patient-card/[id]', params: { id: String(a.patientId), clinicId: String(a.clinicId) } })} />
                <Button title="Открыть приём / протокол"
                  onPress={() => router.push({ pathname: '/protocol', params: { apptId: String(a.id), patientId: String(a.patientId), clinicId: String(a.clinicId), patientName: a.patientName } })} />
              </AppointmentCard>
            ))}
          </StateView>
        </>
      ) : null}
    </Screen>
  );
}
