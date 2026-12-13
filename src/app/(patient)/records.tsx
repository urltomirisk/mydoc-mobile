import React, { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { Linking, Text } from 'react-native';
import { Badge, Button, Card, H1, H2, OriginBadge, P, Row, Screen, StateView } from '../../ui/kit';
import { ClinicSwitcher, DocumentItem } from '../../ui/shared';
import { colors } from '../../ui/theme';
import { dataSource } from '../../data';
import { formatDateRu, formatMoney } from '../../domain/logic';
import { useAuthed } from '../../state/session';
import { useAsync } from '../../state/useAsync';
import { paymentKey, useDemoPayments } from '../../state/demoPayments';

export default function Records() {
  const { session, clinic, setClinicId } = useAuthed();
  const clinicId = clinic?.id ?? 0;
  const docs = useAsync(() => dataSource.patientDocuments(session, clinicId), [clinicId], !!clinic);
  const pays = useAsync(() => dataSource.patientPayments(session, clinicId), [clinicId], !!clinic);
  // ДЕМО-оплаты этого устройства показываем только по записям текущего пациента (данные разных пациентов не смешиваются)
  const appts = useAsync(() => dataSource.patientAppointments(session, clinicId), [clinicId], !!clinic);
  const demoPaid = useDemoPayments();
  const demoList = (appts.data ?? [])
    .map((a) => ({ a, p: demoPaid[paymentKey(a.clinicId, a.id, a.origin)] }))
    .filter((x): x is { a: typeof x.a; p: NonNullable<typeof x.p> } => !!x.p)
    .sort((x, y) => y.p.paidAt.localeCompare(x.p.paidAt));
  const bonus = useAsync(() => dataSource.patientBonuses(session, clinicId), [clinicId], !!clinic);
  // Врач мог выписать рецепт или добавить протокол, пока вкладка была открыта в фоне — обновляем при возврате на экран
  useFocusEffect(useCallback(() => { if (clinic) { docs.reload(); pays.reload(); appts.reload(); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId]));

  return (
    <Screen state={docs}>
      <H1>Медицинская карта</H1>
      <ClinicSwitcher clinics={session.clinics} value={clinic?.id ?? null} onChange={setClinicId} />
      <P muted>Данные показываются отдельно по каждой клинике и не смешиваются.</P>

      <H2>Бонусы</H2>
      <StateView state={bonus}>
        {(b) => (
          <Card>
            <Row><OriginBadge origin={b.origin} /><Badge text={clinic?.shortName ?? ''} tone="muted" /></Row>
            <Text style={{ fontSize: 26, fontWeight: '800', color: colors.primary }}>{b.balance.toLocaleString('ru-RU')} бонусов</Text>
            {b.history.map((h, i) => <P key={i} muted>{formatDateRu(h.date)}: {h.delta > 0 ? `+${h.delta}` : h.delta} · {h.note}</P>)}
          </Card>
        )}
      </StateView>

      <H2>Платежи и чеки</H2>
      {demoList.map(({ a, p }) => (
        <Card key={`demo-${a.id}`}>
          <Row><Badge text="Оплата (демо)" tone="ok" /><OriginBadge origin="demo" /></Row>
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{formatMoney(p.amount)}</Text>
          <P muted>{formatDateRu(p.paidAt.slice(0, 10))} · {p.operation} · приём {formatDateRu(a.day)}, {a.timeFrom}</P>
          <P muted>Демо-заглушка: деньги не списывались, платёж в MyDoc не создавался.</P>
        </Card>
      ))}
      <StateView state={pays} empty={demoList.length ? 'Других оплат в MyDoc нет' : 'Оплат в этой клинике пока нет'}>
        {(list) => list.map((p) => (
          <Card key={p.id}>
            <Row><Badge text={p.kind === 'refund' ? 'Возврат' : 'Оплата'} tone={p.kind === 'refund' ? 'warn' : 'ok'} /><OriginBadge origin={p.origin} /></Row>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{formatMoney(p.amount)}</Text>
            <P muted>{formatDateRu(p.date)}{p.number ? ` · чек № ${p.number}` : ''}</P>
            {p.url ? <Button kind="secondary" title="Открыть чек" onPress={() => { void Linking.openURL(p.url!); }} /> : null}
          </Card>
        ))}
      </StateView>

      <H2>Рецепты</H2>
      <StateView state={{ ...docs, data: docs.data?.filter((d) => d.kind === 'prescription') }} empty="Рецептов пока нет">
        {(list) => list.map((d) => <DocumentItem key={d.id} d={d} />)}
      </StateView>

      <H2>Протоколы, анализы, документы</H2>
      <StateView state={{ ...docs, data: docs.data?.filter((d) => d.kind !== 'prescription') }} empty="В этой клинике пока нет документов">
        {(list) => list.map((d) => <DocumentItem key={d.id} d={d} />)}
      </StateView>
    </Screen>
  );
}
