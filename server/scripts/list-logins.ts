// ЛОКАЛЬНЫЙ помощник: показывает, чем можно войти в приложение в режиме api (номера пациентов с онлайн-доступом
// и логины врачей из тестовой базы MyDoc). ВЫВОДИТ ПЕРСОНАЛЬНЫЕ ДАННЫЕ тестовой базы — не публикуйте и не пересылайте вывод.
// Запуск: npm run logins
import { loadConfig } from '../src/config';
import { MyDocClient } from '../src/mydocClient';
import type { RawPatient, RawUser } from '../src/raw';

const cfg = loadConfig();
const api = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: Math.max(cfg.minIntervalMs, 2000) });
const branches = await api.getAllPages<{ id: number; short_name: string }>('branches', {}, 2);
for (const b of branches) {
  console.log(`\nКлиника id=${b.id} (${b.short_name})`);
  const patients = await api.getAllCursor<RawPatient>('patients', { branch_id: b.id, limit: 20 }, 1, 0);
  const ok = patients.filter((p) => p.online_access === 1).slice(0, 3);
  if (!ok.length) console.log('  пациенты: нет карточек с онлайн-доступом');
  for (const p of ok) console.log(`  пациент: ${p.phone}`);
  const users = await api.getAllPages<RawUser>('users', { branche_id: b.id }, 1, 0);
  for (const u of users.slice(0, 4)) console.log(`  врач/сотрудник: ${u.username}`);
}
console.log('\nПароль для входа = значение AUTH_DEMO_PASSWORD из server/.env. Врач вводит логин (username) в поле телефона, если он состоит из цифр.');
