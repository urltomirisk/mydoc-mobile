// ДЕМО-ОПЛАТА. Настоящий платёж (WebKassa/Kaspi) в приложении не реализован: в API MyDoc нет сценария запуска оплаты
// из приложения. Здесь — заглушка того же пользовательского пути; факт «оплачено» хранится ТОЛЬКО на этом устройстве
// и никуда не отправляется. Деньги не списываются.
import { useCallback, useEffect, useState } from 'react';

export interface DemoPayment { paidAt: string; amount: number; operation: string }
export type DemoPayments = Record<string, DemoPayment>;

const KEY = 'demo_payments_v1';
const listeners = new Set<(p: DemoPayments) => void>();
let cache: DemoPayments | null = null;

export const paymentKey = (clinicId: number, apptId: number, origin: string) => `${origin}:${clinicId}:${apptId}`;

async function storage() {
  const mod = await import('@react-native-async-storage/async-storage');
  return mod.default;
}

async function load(): Promise<DemoPayments> {
  if (cache) return cache;
  try {
    const raw = await (await storage()).getItem(KEY);
    cache = raw ? (JSON.parse(raw) as DemoPayments) : {};
  } catch {
    cache = {};
  }
  return cache;
}

/** Имитирует подтверждение платежа: небольшая задержка, затем запись «оплачено» на устройстве. */
export async function payDemo(key: string, amount: number): Promise<DemoPayment> {
  await new Promise((r) => setTimeout(r, 1800));
  const all = { ...(await load()) };
  const payment: DemoPayment = {
    paidAt: new Date().toISOString(), amount,
    operation: `DEMO-${Math.floor(100000 + Math.random() * 900000)}`,
  };
  all[key] = payment;
  cache = all;
  try { await (await storage()).setItem(KEY, JSON.stringify(all)); } catch { /* память устройства недоступна — остаётся в кэше */ }
  listeners.forEach((l) => l(all));
  return payment;
}

export function useDemoPayments(): DemoPayments {
  const [state, setState] = useState<DemoPayments>(cache ?? {});
  useEffect(() => {
    let alive = true;
    void load().then((p) => { if (alive) setState(p); });
    const l = (p: DemoPayments) => setState(p);
    listeners.add(l);
    return () => { alive = false; listeners.delete(l); };
  }, []);
  return state;
}

export function usePay(key: string, amount: number) {
  const payments = useDemoPayments();
  const pay = useCallback(() => payDemo(key, amount), [key, amount]);
  return { payment: payments[key] as DemoPayment | undefined, pay };
}
