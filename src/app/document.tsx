import React, { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Banner, Button, Card, Chip, Field, H2, OriginBadge, P, Row, Screen } from '../ui/kit';
import { dataSource } from '../data';
import { validateDocument } from '../domain/logic';
import type { DemoDocKind, SaveProtocolResult } from '../domain/types';
import { useAuthed, useSession } from '../state/session';
import { toApiError } from '../state/useAsync';

const KINDS: { kind: DemoDocKind; label: string; hint: string }[] = [
  { kind: 'analysis', label: 'Анализ', hint: 'Например: Общий анализ крови' },
  { kind: 'media', label: 'УЗИ: фото/видео', hint: 'Например: УЗИ щитовидной железы' },
  { kind: 'document', label: 'Документ / справка', hint: 'Например: Справка о состоянии здоровья' },
];

function DocumentInner() {
  const { clinicId, patientId } = useLocalSearchParams<{ clinicId: string; patientId: string }>();
  const { session } = useAuthed();
  const router = useRouter();
  const [kind, setKind] = useState<DemoDocKind>('analysis');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveProtocolResult | null>(null);

  async function save() {
    const problem = validateDocument({ kind, title, body });
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    try {
      setResult(await dataSource.createDocument(session, { clinicId: Number(clinicId), patientId: Number(patientId), kind, title: title.trim(), body: body.trim() }));
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Screen>
        <H2>Материал добавлен</H2>
        <Card>
          <OriginBadge origin={result.document.origin} />
          <P>{result.document.title}</P>
        </Card>
        <Banner tone="warn">{result.note}</Banner>
        <P muted>Откройте материал в карточке пациента и нажмите «Подписать (демо)», чтобы поставить электронную подпись врача.</P>
        <Button title="К карточке пациента" onPress={() => router.back()} />
      </Screen>
    );
  }

  const hint = KINDS.find((k) => k.kind === kind)?.hint;
  return (
    <Screen>
      <Banner>ДЕМО: материал виден пациенту в приложении, но не отправляется в MyDoc. В API нет методов документов, анализов и файлов УЗИ.</Banner>
      <P muted>Тип материала</P>
      <Row>{KINDS.map((k) => <Chip key={k.kind} label={k.label} selected={kind === k.kind} onPress={() => setKind(k.kind)} />)}</Row>
      <Field label="Название *" value={title} onChangeText={setTitle} placeholder={hint} maxLength={80} />
      <Field label="Результат / описание *" value={body} onChangeText={setBody} multiline maxLength={1000} />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Button title="Добавить" onPress={save} loading={busy} />
    </Screen>
  );
}

export default function DocumentScreen() {
  const { session } = useSession();
  return session ? <DocumentInner /> : null;
}
