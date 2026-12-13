import React, { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Banner, Button, Card, H2, OriginBadge, P, Row, Screen, StateView } from '../../ui/kit';
import { AppointmentCard, DocumentItem } from '../../ui/shared';
import { dataSource } from '../../data';
import { formatDateRu } from '../../domain/logic';
import { useAuthed, useSession } from '../../state/session';
import { toApiError, useAsync } from '../../state/useAsync';

function PatientCardInner() {
  const { id, clinicId } = useLocalSearchParams<{ id: string; clinicId: string }>();
  const { session } = useAuthed();
  const router = useRouter();
  const cid = Number(clinicId);
  const pid = Number(id);
  const card = useAsync(() => dataSource.patientCard(session, cid, pid), [cid, pid]);
  const history = useAsync(() => dataSource.patientHistory(session, cid, pid), [cid, pid]);

  const [signErr, setSignErr] = useState<string | null>(null);
  // Подписать можно только материалы, созданные в приложении (id вида proto-/rx-/udoc-); записи MyDoc не изменяются
  const signable = (d: { id: string; origin: string }) => d.origin === 'demo' && /^(proto|rx|udoc)-/.test(d.id);
  async function sign(docId: string) {
    try { setSignErr(null); await dataSource.signDocument(session, cid, docId); history.reload(); } catch (e) { setSignErr(toApiError(e).message); }
  }

  return (
    <Screen state={history}>
      <StateView state={card}>
        {(c) => (
          <Card>
            <Row><OriginBadge origin={c.origin} /></Row>
            <H2>{c.fio}</H2>
            <P muted>Дата рождения: {c.dob ? formatDateRu(c.dob) : 'не указана'} · {c.sex === 'male' ? 'муж.' : 'жен.'}</P>
            <P muted>Телефон: {c.phone}</P>
            <P muted>ИИН: {c.iinMasked}</P>
          </Card>
        )}
      </StateView>
      <Button title="Выписать рецепт (демо)" kind="secondary"
        onPress={() => router.push({ pathname: '/prescription', params: { clinicId: String(cid), patientId: String(pid) } })} />
      <Button title="Добавить анализ / документ / УЗИ (демо)" kind="secondary"
        onPress={() => router.push({ pathname: '/document', params: { clinicId: String(cid), patientId: String(pid) } })} />
      {signErr ? <Banner tone="danger">{signErr}</Banner> : null}
      <StateView state={history} empty="История пуста">
        {(h) => (
          <>
            <H2>Рецепты</H2>
            {h.documents.filter((d) => d.kind === 'prescription').length === 0 ? <P muted>Рецептов пока нет</P> : h.documents.filter((d) => d.kind === 'prescription').map((d) => <DocumentItem key={d.id} d={d} onSign={signable(d) ? () => sign(d.id) : undefined} />)}
            <H2>Протоколы осмотров</H2>
            {h.documents.filter((d) => d.kind !== 'prescription').length === 0 ? <P muted>Протоколов пока нет</P> : h.documents.filter((d) => d.kind !== 'prescription').map((d) => <DocumentItem key={d.id} d={d} onSign={signable(d) ? () => sign(d.id) : undefined} />)}
            <H2>Визиты</H2>
            {h.visits.length === 0 ? <P muted>Визитов нет</P> : h.visits.map((a) => <AppointmentCard key={a.id} a={a} hideCost />)}
          </>
        )}
      </StateView>
    </Screen>
  );
}

export default function PatientCardScreen() {
  const { session } = useSession();
  return session ? <PatientCardInner /> : null;
}
