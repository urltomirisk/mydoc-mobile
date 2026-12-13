import React, { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Banner, Button, Card, H1, H2, OriginBadge, P, Row, Screen } from '../../ui/kit';
import { dataSource, isMock } from '../../data';
import { MockDataSource } from '../../data/mockSource';
import { useAuthed, useSession } from '../../state/session';
import { toApiError } from '../../state/useAsync';
import { remindersEnabled, setRemindersEnabled } from '../../data/reminders';

export default function Profile() {
  const { session } = useAuthed();
  const { signOut, switchRole } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [remindOn, setRemindOn] = useState(true);
  useEffect(() => { remindersEnabled().then(setRemindOn); }, []);
  const other = session.activeRole === 'patient' ? 'doctor' : 'patient';
  const canSwitch = session.roles.length > 1 || !isMock;

  return (
    <Screen>
      <H1>Профиль</H1>
      <Card>
        <Row><OriginBadge origin={session.origin} /></Row>
        <H2>{session.fullName}</H2>
        <P muted>{session.phone}</P>
        <P muted>Клиник с вашими данными: {session.clinics.length}</P>
      </Card>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Card>
        <H2>Уведомления</H2>
        <P muted>Напоминания о приёме приходят на телефон за 48 часов и за 2 часа. Текст нейтральный: дата, время и клиника, без медицинских сведений. Серверные push-уведомления из MyDoc не подключены.</P>
        <Button kind="secondary" title={remindOn ? 'Напоминания включены — выключить' : 'Напоминания выключены — включить'}
          onPress={async () => { const v = !remindOn; setRemindOn(v); await setRemindersEnabled(v); }} />
      </Card>
      {canSwitch ? (
        <Button kind="secondary" title={other === 'doctor' ? 'Перейти в кабинет врача' : 'Перейти в кабинет пациента'}
          onPress={async () => { try { setError(null); await switchRole(other); } catch (e) { setError(toApiError(e).message); } }} />
      ) : null}
      {isMock ? (
        <>
          <Banner>Режим ДЕМО: данные вымышленные, изменения хранятся только на этом устройстве.</Banner>
          <Button kind="secondary" title="Сбросить демо-данные" onPress={() => Alert.alert('Сбросить демо-данные?', 'Созданные записи и протоколы будут удалены.', [
            { text: 'Отмена', style: 'cancel' },
            { text: 'Сбросить', style: 'destructive', onPress: async () => { await (dataSource as MockDataSource).reset(); await signOut(); } },
          ])} />
        </>
      ) : <Banner tone="ok">Подключено к MyDoc через защищённый прокси-сервер.</Banner>}
      <Button kind="danger" title="Выйти" onPress={signOut} />
    </Screen>
  );
}
