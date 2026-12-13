import Constants from 'expo-constants';
import type { DataSource } from './DataSource';
import { HttpDataSource } from './httpSource';
import { MockDataSource } from './mockSource';

/**
 * Режим выбирается переменной EXPO_PUBLIC_DATA_MODE (mock | api). Секретов в EXPO_PUBLIC_* быть не должно:
 * они попадают в бандл приложения. Здесь только публичный адрес прокси-сервера.
 */
function create(): DataSource {
  const mode = process.env.EXPO_PUBLIC_DATA_MODE ?? Constants.expoConfig?.extra?.dataMode ?? 'mock';
  if (mode === 'api') {
    const url = process.env.EXPO_PUBLIC_API_URL;
    if (!url) throw new Error('Для EXPO_PUBLIC_DATA_MODE=api задайте EXPO_PUBLIC_API_URL (адрес прокси-сервера).');
    return new HttpDataSource(url);
  }
  return new MockDataSource();
}

export const dataSource: DataSource = create();
export const isMock = dataSource.mode === 'mock';
