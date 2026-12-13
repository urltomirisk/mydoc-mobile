import { createApp } from './app';
import { loadConfig } from './config';
import { MyDocClient } from './mydocClient';
import { MyDocService } from './service';

const cfg = loadConfig();
const client = new MyDocClient({ baseUrl: cfg.mydocBase, token: cfg.mydocToken, minIntervalMs: cfg.minIntervalMs });
const app = createApp(cfg, new MyDocService(client, cfg.sourceId));
if (!cfg.sourceId) console.log('MYDOC_SOURCE_ID не задан — источник записи будет найден в справочнике MyDoc автоматически (Интернет/Приложение/Сайт).');
const server = app.listen(cfg.port, () => console.log(`MyDoc proxy слушает порт ${cfg.port} (источник данных: ${new URL(cfg.mydocBase).host})`));

// Корректная остановка (Docker/systemd шлют SIGTERM): дожидаемся текущих запросов, но не дольше 10 с
function shutdown(signal: string) {
  console.log(`Получен ${signal}, останавливаемся…`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
// В логи — только тип ошибки, без сообщений, которые могут содержать персональные данные
process.on('unhandledRejection', (e) => console.error(`[unhandledRejection] ${e instanceof Error ? e.name : 'unknown'}`));
