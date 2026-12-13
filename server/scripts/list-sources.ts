// Справочник источников пациентов MyDoc (patientsources): нужен, чтобы выбрать MYDOC_SOURCE_ID для записей из приложения.
// Выводит только id и название справочника (персональных данных там нет). Запуск: npm run sources
import { loadConfig } from '../src/config';
import { MyDocClient } from '../src/mydocClient';

const cfg = loadConfig();
const api = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: Math.max(cfg.minIntervalMs, 2000) });
const rows = await api.getAllPages<Record<string, unknown>>('patientsources', {}, 3, 0);
if (!rows.length) console.log('Справочник источников пуст.');
for (const r of rows) {
  const name = ['name', 'title', 'source_name'].map((k) => r[k]).find((v) => typeof v === 'string') ?? '(без названия)';
  console.log(`id=${String(r.id)}  ${String(name)}`);
}
console.log('\nВыберите подходящий источник (например, «Приложение»/«Сайт»), впишите MYDOC_SOURCE_ID=<id> в server/.env и перезапустите сервер.');
