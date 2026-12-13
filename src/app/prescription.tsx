import React, { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Banner, Button, Card, Chip, Field, H2, OriginBadge, P, Row, Screen } from '../ui/kit';
import { dataSource } from '../data';
import { validatePrescription } from '../domain/logic';
import type { PrescriptionItem, SaveProtocolResult } from '../domain/types';
import { useAuthed, useSession } from '../state/session';
import { toApiError } from '../state/useAsync';

const SCHEDULES = ['1 раз в день', '2 раза в день', '3 раза в день', 'На ночь', 'При необходимости'];
const empty = (): PrescriptionItem => ({ drug: '', dose: '', schedule: '', days: '7' });

function PrescriptionInner() {
  const { clinicId, patientId } = useLocalSearchParams<{ clinicId: string; patientId: string }>();
  const { session } = useAuthed();
  const router = useRouter();
  const [items, setItems] = useState<PrescriptionItem[]>([empty()]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveProtocolResult | null>(null);

  const patch = (i: number, p: Partial<PrescriptionItem>) => setItems((list) => list.map((it, k) => (k === i ? { ...it, ...p } : it)));

  async function save() {
    const problem = validatePrescription({ items, note });
    if (problem) { setError(problem); return; }
    setBusy(true);
    setError(null);
    try {
      setResult(await dataSource.createPrescription(session, { clinicId: Number(clinicId), patientId: Number(patientId), items, note: note.trim() || undefined }));
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Screen>
        <H2>Рецепт выписан</H2>
        <Card>
          <OriginBadge origin={result.document.origin} />
          <P>{result.document.body}</P>
        </Card>
        <Banner tone={result.persistedInMyDoc ? 'ok' : 'warn'}>{result.note}</Banner>
        <Button title="К карточке пациента" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Banner>ДЕМО: рецепт показывается пациенту в приложении, но не является медицинским документом и не передаётся в MyDoc или аптеку.</Banner>
      {items.map((it, i) => (
        <Card key={i}>
          <H2>Препарат {i + 1}</H2>
          <Field label="Название *" value={it.drug} onChangeText={(t) => patch(i, { drug: t })} maxLength={80} />
          <Field label="Дозировка *" value={it.dose} onChangeText={(t) => patch(i, { dose: t })} placeholder="например, 500 мг" maxLength={40} />
          <P muted>Схема приёма *</P>
          <Row>{SCHEDULES.map((s) => <Chip key={s} label={s} selected={it.schedule === s} onPress={() => patch(i, { schedule: s })} />)}</Row>
          <Field label="Курс, дней *" value={it.days} onChangeText={(t) => patch(i, { days: t.replace(/\D/g, '').slice(0, 3) })} keyboardType="numeric" />
          {items.length > 1 ? <Button kind="danger" title="Убрать препарат" onPress={() => setItems((l) => l.filter((_, k) => k !== i))} /> : null}
        </Card>
      ))}
      {items.length < 10 ? <Button kind="secondary" title="Добавить препарат" onPress={() => setItems((l) => [...l, empty()])} /> : null}
      <Field label="Комментарий врача" value={note} onChangeText={setNote} multiline maxLength={300} />
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Button title="Выписать рецепт" onPress={save} loading={busy} />
    </Screen>
  );
}

export default function PrescriptionScreen() {
  const { session } = useSession();
  return session ? <PrescriptionInner /> : null;
}
