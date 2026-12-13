import React, { useState } from 'react';
import { ActivityIndicator, Modal, Text, View } from 'react-native';
import { Badge, Banner, Button, Row } from './kit';
import { colors, radius, space } from './theme';
import { formatDateRu, formatMoney } from '../domain/logic';
import type { Appointment } from '../domain/types';
import { paymentKey, usePay } from '../state/demoPayments';

type Phase = 'confirm' | 'processing' | 'success';

/**
 * ДЕМО-оплата записи («Kaspi», заглушка). Карта и пароли не запрашиваются, платёж не проводится и в MyDoc не передаётся.
 * Показывает путь «записался → оплатил → получил подтверждение»; факт оплаты хранится только на устройстве.
 */
export function PayControl({ a, clinicName }: { a: Appointment; clinicName?: string }) {
  const { payment, pay } = usePay(paymentKey(a.clinicId, a.id, a.origin), a.totalCost);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('confirm');

  if (a.status === 'cancelled' || a.status === 'arrived' || a.status === 'no_show') return null;
  if (payment) return <Row><Badge text="Оплачено (демо)" tone="ok" /></Row>;

  const start = async () => {
    setPhase('processing');
    await pay();
    setPhase('success');
  };
  const close = () => { setOpen(false); setPhase('confirm'); };

  return (
    <>
      <Button kind="secondary" title={`Оплатить ${formatMoney(a.totalCost)} (Kaspi, демо)`} onPress={() => setOpen(true)} />
      <Modal visible={open} transparent animationType="slide" onRequestClose={phase === 'processing' ? () => undefined : close}>
        <View style={{ flex: 1, backgroundColor: 'rgba(10,25,30,0.5)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.card, borderTopLeftRadius: radius + 6, borderTopRightRadius: radius + 6, padding: space.lg, gap: space.md }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>Оплата приёма</Text>
            <Banner>ДЕМО-ЗАГЛУШКА: настоящая оплата Kaspi не подключена. Деньги не списываются, данные карты не запрашиваются.</Banner>
            <Text style={{ color: colors.text, fontSize: 15 }}>{formatDateRu(a.day)}, {a.timeFrom} · {a.doctorName}</Text>
            <Text style={{ color: colors.muted, fontSize: 13 }}>{a.serviceNames.join(', ')}{clinicName ? ` · ${clinicName}` : ''}</Text>
            <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text }}>{formatMoney(a.totalCost)}</Text>
            {phase === 'confirm' ? (
              <>
                <Button title="Оплатить через Kaspi (демо)" onPress={start} />
                <Button kind="secondary" title="Отмена" onPress={close} />
              </>
            ) : null}
            {phase === 'processing' ? (
              <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ color: colors.muted }}>Ожидаем подтверждение платежа…</Text>
              </View>
            ) : null}
            {phase === 'success' ? (
              <>
                <Banner tone="ok">Платёж подтверждён (демо). Запись отмечена как оплаченная на этом устройстве.</Banner>
                <Button title="Готово" onPress={close} />
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </>
  );
}
