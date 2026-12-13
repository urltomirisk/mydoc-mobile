import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Banner, Button, Card, Chip, Field, H1, P, Row, Screen } from '../ui/kit';
import { colors } from '../ui/theme';
import { dataSource, isMock } from '../data';
import { normalizePhone } from '../domain/logic';
import type { Role } from '../domain/types';
import { useSession } from '../state/session';
import { toApiError } from '../state/useAsync';

export default function Login() {
  const { signIn } = useSession();
  const [role, setRole] = useState<Role>('patient');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [byCode, setByCode] = useState(false);
  const [otpHint, setOtpHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phoneError = phone && !normalizePhone(phone) ? 'Формат: +7 701 123 45 67' : undefined;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(toApiError(e).message); } finally { setBusy(false); }
  }

  const submit = () => run(async () => {
    if (!normalizePhone(phone)) throw new Error('bad phone');
    if (byCode && role === 'doctor') {
      if (!otpHint) {
        setOtpHint((await dataSource.requestDoctorOtp(phone)).hint);
        return;
      }
      await signIn(await dataSource.loginDoctorOtp(phone, code.trim()));
    } else {
      if (!password) throw new Error('no password');
      await signIn(await dataSource.login(phone, password, role));
    }
  }).catch(() => undefined);

  const disabled = !normalizePhone(phone) || (byCode && role === 'doctor' ? !!otpHint && code.length < 4 : !password);

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ marginTop: 24, gap: 4 }}>
        <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 14, letterSpacing: 2 }}>MYDOC</Text>
        <H1>Вход в приложение</H1>
        <P muted>Единое приложение для пациентов и врачей всех клиник MyDoc.</P>
      </View>

      <Row>
        <Chip label="Я пациент" selected={role === 'patient'} onPress={() => { setRole('patient'); setByCode(false); setOtpHint(null); }} />
        <Chip label="Я врач" selected={role === 'doctor'} onPress={() => setRole('doctor')} />
      </Row>

      <Field label="Номер телефона (WhatsApp)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" placeholder="+7 701 123 45 67" error={phoneError} />
      {byCode && role === 'doctor' ? (
        otpHint ? (
          <>
            <Banner tone="warn">{otpHint}</Banner>
            <Field label="Код из WhatsApp" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={8} />
          </>
        ) : null
      ) : (
        <Field label="Пароль" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="password" />
      )}

      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Button title={byCode && role === 'doctor' && !otpHint ? 'Получить код' : 'Войти'} onPress={submit} loading={busy} disabled={disabled} />
      {role === 'doctor' ? (
        <Button kind="secondary" title={byCode ? 'Войти по паролю' : 'Войти по коду из WhatsApp'} onPress={() => { setByCode((v) => !v); setOtpHint(null); setError(null); }} />
      ) : null}

      {isMock ? (
        <Card>
          <Text style={{ fontWeight: '800', color: colors.warn }}>ДЕМО-РЕЖИМ · тестовые доступы</Text>
          <P muted>Данные демонстрационные, MyDoc не затрагивается. Пароль для всех: demo1234, код врача: 123456.</P>
          <P>Пациент (2 клиники): +7 701 123 45 67</P>
          <P>Пациент (1 клиника): +7 701 222 33 44</P>
          <P>Врач (1 клиника): +7 701 999 00 11</P>
          <P>Врач (2 клиники + пациент): +7 701 999 00 12</P>
        </Card>
      ) : null}
    </Screen>
  );
}
