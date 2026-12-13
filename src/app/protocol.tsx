import React, { useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Banner, Button, Card, Chip, Field, H2, OriginBadge, P, Row, Screen, StateView } from '../ui/kit';
import { dataSource } from '../data';
import { validateProtocol } from '../domain/logic';
import type { SaveProtocolResult } from '../domain/types';
import { useAuthed, useSession } from '../state/session';
import { toApiError, useAsync } from '../state/useAsync';

function ProtocolInner() {
  const p = useLocalSearchParams<{ apptId: string; patientId: string; clinicId: string; patientName: string }>();
  const { session } = useAuthed();
  const router = useRouter();
  const clinicId = Number(p.clinicId);
  const templates = useAsync(() => dataSource.protocolTemplates(session, clinicId), [clinicId]);
  const [tplId, setTplId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SaveProtocolResult | null>(null);

  const tpl = templates.data?.find((t) => t.id === tplId);
  const errors = useMemo(() => (tpl ? validateProtocol(tpl.fields, values) : {}), [tpl, values]);

  async function save() {
    if (!tpl) return;
    setTouched(true);
    if (Object.keys(errors).length) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await dataSource.saveProtocol(session, {
        clinicId, appointmentId: Number(p.apptId), patientId: Number(p.patientId), templateId: tpl.id, values,
      }));
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Screen>
        <H2>Протокол сохранён</H2>
        <Card>
          <OriginBadge origin={result.document.origin} />
          <P>{result.document.title}</P>
          <P muted>{result.document.body}</P>
        </Card>
        <Banner tone={result.persistedInMyDoc ? 'ok' : 'warn'}>{result.note}</Banner>
        <Button title="К расписанию" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <P muted>Пациент: {p.patientName}</P>
      <H2>Шаблон протокола</H2>
      <StateView state={templates} empty="Для этой клиники нет шаблонов">
        {(list) => <Row>{list.map((t) => <Chip key={t.id} label={t.title} selected={t.id === tplId} onPress={() => { setTplId(t.id); setValues({}); setTouched(false); }} />)}</Row>}
      </StateView>
      {tpl ? (
        <>
          <P muted>{tpl.specialty} · поля со звёздочкой обязательны</P>
          {tpl.fields.map((f) => f.type === 'select' ? (
            <Card key={f.key}>
              <P>{f.label}{f.required ? ' *' : ''}</P>
              <Row>{f.options?.map((o) => <Chip key={o} label={o} selected={values[f.key] === o} onPress={() => setValues((v) => ({ ...v, [f.key]: o }))} />)}</Row>
              {touched && errors[f.key] ? <P muted>{errors[f.key]}</P> : null}
            </Card>
          ) : (
            <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`} value={values[f.key] ?? ''}
              onChangeText={(t) => setValues((v) => ({ ...v, [f.key]: t }))}
              multiline={f.type === 'longtext'} keyboardType={f.type === 'number' ? 'numeric' : 'default'}
              error={touched ? errors[f.key] : undefined} />
          ))}
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <Button title="Сохранить протокол" onPress={save} loading={busy} />
        </>
      ) : null}
    </Screen>
  );
}

export default function ProtocolScreen() {
  const { session } = useSession();
  return session ? <ProtocolInner /> : null;
}
