// Диагностика входа врача: показывает СТРУКТУРУ (найден ли логин, сколько строк графика, в каких филиалах состоит),
// без имён и телефонов. Запуск: npm run diag:doctor -- 79990000001
import { loadConfig } from '../src/config';
import { MyDocClient } from '../src/mydocClient';
import type { RawUser, RawWorktime } from '../src/raw';

const login = (process.argv[2] ?? '').replace(/\D/g, '');
if (!login) { console.log('Укажите логин цифрами: npm run diag:doctor -- 79990000001'); process.exit(1); }
const cfg = loadConfig();
const api = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: Math.max(cfg.minIntervalMs, 2000) });
const tail = (v: string) => v.replace(/\D/g, '').slice(-10);

const r = await api.get<RawUser[]>('users', { username: login, limit: 5 }, 0);
const rows = r.Data ?? [];
console.log(`users?username: строк=${rows.length}`);
const user = rows.find((u) => tail(u.username ?? '') === tail(login));
console.log(`  точное совпадение логина: ${user ? 'да (id=' + user.id + ')' : 'НЕТ'}`);
if (!user) process.exit(0);
const wt = await api.getAllPages<RawWorktime>('worktime', { user_id: user.id }, 2, 0);
console.log(`worktime?user_id: строк=${wt.length}, филиалы=[${[...new Set(wt.map((w) => w.branch_id))].join(', ')}], user_id в строках: ${wt.every((w) => w.user_id === user.id) ? 'совпадает' : 'НЕ совпадает (фильтр игнорируется?)'}`);
const branches = await api.getAllPages<{ id: number }>('branches', {}, 2, 0);
for (const b of branches) {
  const us = await api.getAllPages<RawUser>('users', { branche_id: b.id }, 3, 0);
  console.log(`users?branche_id=${b.id}: всего=${us.length}, среди них этот врач: ${us.some((u) => u.id === user.id) ? 'да' : 'нет'}`);
}
