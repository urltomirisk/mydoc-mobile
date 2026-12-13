import React, { useMemo, useState } from 'react';
import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner, Button, Card, Chip, H1, H2, OriginBadge, P, Row, Screen, StateView } from '../../ui/kit';
import { ClinicSwitcher } from '../../ui/shared';
import { PayControl } from '../../ui/PayControl';
import { colors } from '../../ui/theme';
import { dataSource } from '../../data';
import { formatDateRu, formatMoney, relativeDay, todayIso } from '../../domain/logic';
import type { Appointment, ServiceItem, Staff } from '../../domain/types';
import { useAuthed } from '../../state/session';
import { toApiError, useAsync } from '../../state/useAsync';

/** Смена клиники полностью сбрасывает мастер записи (через key), без синхронизации состояния в эффекте. */
export default function Book() {
  const { clinic } = useAuthed();
  return <BookFlow key={clinic?.id ?? 0} />;
}

function BookFlow() {
  const { session, clinic, setClinicId } = useAuthed();
  const router = useRouter();
  const clinicId = clinic?.id ?? 0;
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [staff, setStaff] = useState<Staff | null>(null);
  const [date, setDate] = useState<string | undefined>();
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Appointment | null>(null);

  const services = useAsync(() => dataSource.getServices(session, clinicId), [clinicId], !!clinic);
  const staffState = useAsync(() => dataSource.getStaff(session, clinicId, [serviceId!]), [clinicId, serviceId], serviceId !== null);
  const nearest = useAsync(() => dataSource.nearestSlots(session, clinicId, [serviceId!]), [clinicId, serviceId], serviceId !== null);
  const avail = useAsync(() => dataSource.getAvailability(session, clinicId, [serviceId!], staff!.id, date), [clinicId, serviceId, staff?.id, date], serviceId !== null && staff !== null);

  const service = useMemo(() => services.data?.find((s) => s.id === serviceId), [services.data, serviceId]);
  const servicesData = services.data;
  const grouped = useMemo(() => {
    const m = new Map<string, ServiceItem[]>();
    for (const s of servicesData ?? []) m.set(s.categoryName, [...(m.get(s.categoryName) ?? []), s]);
    return [...m.entries()];
  }, [servicesData]);

  async function confirm() {
    if (!serviceId || !staff || !avail.data?.date || !time) return;
    setBusy(true);
    setError(null);
    try {
      setDone(await dataSource.createAppointment(session, { clinicId, doctorId: staff.id, serviceIds: [serviceId], day: avail.data.date, timeFrom: time }));
    } catch (e) {
      setError(toApiError(e).message);
      setTime(null);
      avail.reload(); // слот мог быть занят — обновляем список
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Screen>
        <H1>Вы записаны</H1>
        <Card>
          <OriginBadge origin={done.origin} />
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{formatDateRu(done.day)}, {done.timeFrom}</Text>
          <P>{done.doctorName}</P>
          <P muted>{done.serviceNames.join(', ')} · {formatMoney(done.totalCost)}</P>
          <P muted>{clinic?.name}</P>
        </Card>
        {done.origin === 'demo' ? <Banner>ДЕМО: запись сохранена только в приложении, в MyDoc она не отправлялась.</Banner> : <Banner tone="ok">Запись создана в MyDoc через API.</Banner>}
        <PayControl a={done} clinicName={clinic?.name} />
        <Button title="К моим записям" onPress={() => { setDone(null); router.navigate('/(patient)'); }} />
        <Button kind="secondary" title="Записаться ещё" onPress={() => { setDone(null); setServiceId(null); setStaff(null); setDate(undefined); setTime(null); }} />
      </Screen>
    );
  }

  return (
    <Screen>
      <H1>Запись к врачу</H1>
      <ClinicSwitcher clinics={session.clinics} value={clinic?.id ?? null} onChange={setClinicId} />

      <H2>1. Услуга</H2>
      <StateView state={services} empty="В этой клинике нет услуг для онлайн-записи">
        {() => grouped.map(([cat, list]) => (
          <Card key={cat}>
            <Text style={{ fontWeight: '700', color: colors.muted }}>{cat}</Text>
            <Row>{list.map((s) => (
              <Chip key={s.id} label={`${s.name} · ${formatMoney(s.cost)}`} selected={s.id === serviceId}
                onPress={() => { setServiceId(s.id); setStaff(null); setDate(undefined); setTime(null); }} />
            ))}</Row>
          </Card>
        ))}
      </StateView>

      {serviceId !== null ? (
        <>
          <H2>Ближайшее время</H2>
          <P muted>Самое раннее свободное время у специалистов — запись в один тап.</P>
          <StateView state={nearest} empty="Нет свободного времени у специалистов этой услуги">
            {(list) => (
              <Row>{list.map((n) => (
                <Chip key={n.staff.id}
                  label={`${relativeDay(n.date, todayIso())}, ${n.time} · ${n.staff.fullname.split(' ').slice(0, 2).join(' ')}`}
                  selected={staff?.id === n.staff.id && date === n.date && time === n.time}
                  onPress={() => { setStaff(n.staff); setDate(n.date); setTime(n.time); }} />
              ))}</Row>
            )}
          </StateView>
          <H2>2. Специалист</H2>
          <StateView state={staffState} empty="Нет специалистов для этой услуги">
            {(list) => (
              <Row>{list.map((s) => (
                <Chip key={s.id} label={`${s.fullname.split(' ').slice(0, 2).join(' ')} · ${s.position}`} selected={staff?.id === s.id}
                  onPress={() => { setStaff(s); setDate(undefined); setTime(null); }} />
              ))}</Row>
            )}
          </StateView>
        </>
      ) : null}

      {staff ? (
        <>
          <H2>3. Дата и время</H2>
          <StateView state={avail} empty="Нет свободного времени у этого специалиста">
            {(d) => (
              <>
                {d.availableDates.length === 0 ? <P muted>Нет свободных дат</P> : null}
                <Row>{d.availableDates.slice(0, 14).map((x) => (
                  <Chip key={x} label={formatDateRu(x).slice(0, -5)} selected={x === d.date} onPress={() => { setDate(x); setTime(null); }} />
                ))}</Row>
                <Row>{d.slots.map((s) => <Chip key={s.fromTime} label={s.fromTime} selected={time === s.fromTime} onPress={() => setTime(s.fromTime)} />)}</Row>
              </>
            )}
          </StateView>
        </>
      ) : null}

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {time && service && staff && avail.data?.date ? (
        <Card>
          <P>{service.name}</P>
          <P muted>{staff.fullname} · {formatDateRu(avail.data.date)}, {time}</P>
          <Button title={`Подтвердить запись · ${formatMoney(service.cost)}`} onPress={confirm} loading={busy} />
        </Card>
      ) : null}
    </Screen>
  );
}
