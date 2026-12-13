import React, { useState } from 'react';
import { Text, View, type ColorValue } from 'react-native';
import { Badge, Button, Card, Chip, OriginBadge, P, Row } from './kit';
import { colors } from './theme';
import { STATUS_LABELS, formatDateRu, formatMoney, isPastUnmarked, minutesToHhmm, todayIso } from '../domain/logic';
import type { Appointment, Clinic, MedDocument } from '../domain/types';

export function ClinicSwitcher({ clinics, value, onChange }: { clinics: Clinic[]; value: number | null; onChange: (id: number) => void }) {
  if (clinics.length === 0) return <P muted>Нет доступных клиник</P>;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.muted, fontSize: 12, fontWeight: '700' }}>КЛИНИКА / ФИЛИАЛ</Text>
      <Row>
        {clinics.map((c) => <Chip key={c.id} label={c.shortName} selected={c.id === value} onPress={() => onChange(c.id)} />)}
      </Row>
      <Text style={{ color: colors.muted, fontSize: 12 }}>{clinics.find((c) => c.id === value)?.name}</Text>
    </View>
  );
}

const TONE: Record<Appointment['status'], 'ok' | 'warn' | 'danger' | 'muted' | 'primary'> = {
  waiting: 'warn', arrived: 'ok', no_show: 'danger', confirmed: 'primary', prepaid: 'primary', cancelled: 'muted',
};

export function StatusBadge({ status, pastUnmarked }: { status: Appointment['status']; pastUnmarked?: boolean }) {
  if (pastUnmarked) return <Badge text="Прошла, без отметки" tone="muted" />;
  return <Badge text={STATUS_LABELS[status]} tone={TONE[status]} />;
}

export function AppointmentCard({ a, showPatient, hideCost, children, onPress }: {
  a: Appointment; showPatient?: boolean; hideCost?: boolean; children?: React.ReactNode; onPress?: () => void;
}) {
  const n = new Date();
  const pastUnmarked = isPastUnmarked(a, { date: todayIso(n), time: minutesToHhmm(n.getHours() * 60 + n.getMinutes()) });
  return (
    <Card onPress={onPress}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
          {a.timeFrom}–{a.timeTo}  ·  {formatDateRu(a.day)}
        </Text>
      </Row>
      <Row><StatusBadge status={a.status} pastUnmarked={pastUnmarked && !a.statusDemo} /><OriginBadge origin={a.origin} />{a.statusDemo ? <Badge text="Отметка врача (демо)" tone="muted" /> : null}</Row>
      {showPatient ? <P>{a.patientName}</P> : <P>{a.doctorName}</P>}
      <P muted>{a.serviceNames.join(', ') || 'Услуга'}{showPatient || hideCost ? '' : ` · ${formatMoney(a.totalCost)}`}</P>
      {children}
    </Card>
  );
}

function preview(body?: string): string {
  const flat = (body ?? '').replace(/\s+/g, ' ').trim();
  if (!flat) return 'Нажмите, чтобы открыть';
  return `${flat.length > 150 ? `${flat.slice(0, 150).trim()}…` : flat} (нажмите, чтобы открыть)`;
}

function MediaPreview() {
  // ДЕМО: настоящих файлов нет (в API MyDoc нет методов для фото/видео), рисуем заглушку-превью
  return (
    <View style={{ gap: 6 }}>
      <Row>
        <View style={{ flex: 1, height: 84, borderRadius: 10, backgroundColor: '#1F2933', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#9AA5B1', fontWeight: '700' }}>Снимок 1</Text>
        </View>
        <View style={{ flex: 1, height: 84, borderRadius: 10, backgroundColor: '#1F2933', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#9AA5B1', fontWeight: '700' }}>Снимок 2</Text>
        </View>
        <View style={{ flex: 1, height: 84, borderRadius: 10, backgroundColor: '#3E4C59', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 22 }}>▶</Text>
          <Text style={{ color: '#CBD2D9', fontSize: 11 }}>Видео</Text>
        </View>
      </Row>
      <P muted>ДЕМО: заглушки вместо файлов УЗИ. Реальные снимки и видео доступны только через методы MyDoc, которых нет в API.</P>
    </View>
  );
}

function SignatureStamp({ sig }: { sig: NonNullable<MedDocument['signature']> }) {
  return (
    <View style={{ borderWidth: 1.5, borderColor: colors.primary, borderRadius: 10, padding: 10, gap: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color: colors.primary, fontSize: 18, fontStyle: 'italic', fontWeight: '700' }}>{sig.doctorName}</Text>
      <Text style={{ color: colors.muted, fontSize: 12 }}>Подписано {formatDateRu(sig.date)} · ДЕМО-подпись (изображение подписи MyDoc недоступно через API)</Text>
    </View>
  );
}

export function DocumentItem({ d, onSign }: { d: MedDocument; onSign?: () => void }) {
  const [open, setOpen] = useState(false);
  const kind = { protocol: 'Протокол', analysis: 'Анализ', document: 'Документ', media: 'Фото/видео', prescription: 'Рецепт' }[d.kind];
  return (
    <Card onPress={() => setOpen((v) => !v)}>
      <Row><Badge text={kind} tone="primary" /><OriginBadge origin={d.origin} />{d.signature ? <Badge text="Подписано (демо)" tone="ok" /> : null}</Row>
      <Text style={{ fontWeight: '700', color: colors.text, fontSize: 15 }}>{d.title}</Text>
      <P muted>{formatDateRu(d.date)}{d.doctorName ? ` · ${d.doctorName}` : ''}</P>
      {open ? <P>{d.body ?? 'Содержимое недоступно'}</P> : <P muted>{preview(d.body)}</P>}
      {open && d.kind === 'media' ? <MediaPreview /> : null}
      {open && d.signature ? <SignatureStamp sig={d.signature} /> : null}
      {open && onSign && !d.signature ? <Button kind="secondary" title="Подписать (демо)" onPress={onSign} /> : null}
    </Card>
  );
}

export { Button };

export function tabIcon(glyph: string) {
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ fontSize: 18, color }}>{glyph}</Text>;
  }
  return TabIcon;
}
