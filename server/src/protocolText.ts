// Протоколы осмотра в MyDoc приходят как PHP-сериализованный массив с HTML внутри
// (a:2:{i:0;a:6:{i:0;s:14:"Жалобы";i:1;s:8:"textarea";i:2;s:48:"<p>…</p>";…}}).
// Здесь он разбирается и превращается в читаемый текст. Любая ошибка разбора -> безопасный запасной вариант (текст без тегов).

type PhpVal = string | number | boolean | null | PhpVal[];

const MAX_DEPTH = 8;

class Reader {
  constructor(readonly buf: Buffer, public pos = 0) {}
  expect(s: string): void {
    if (this.buf.subarray(this.pos, this.pos + s.length).toString('latin1') !== s) throw new Error(`ожидалось "${s}" на ${this.pos}`);
    this.pos += s.length;
  }
  until(ch: string): string {
    const end = this.buf.indexOf(ch, this.pos, 'latin1');
    if (end < 0) throw new Error('нет закрывающего символа');
    const out = this.buf.subarray(this.pos, end).toString('latin1');
    this.pos = end + ch.length;
    return out;
  }
}

function readString(r: Reader): string {
  const len = Number(r.until(':'));
  if (!Number.isInteger(len) || len < 0) throw new Error('плохая длина строки');
  r.expect('"');
  const start = r.pos;
  let end = start + len;
  // Длина в байтах. Если текст при хранении изменился (например, \r\n), длина не сходится — ищем реальный конец строки.
  const closes = (at: number) => r.buf[at] === 0x22 && (r.buf[at + 1] === 0x3b); // ";
  if (end > r.buf.length || !closes(end)) {
    end = -1;
    for (let i = start; i < r.buf.length - 1; i++) {
      if (closes(i)) {
        const next = r.buf[i + 2];
        // после строки ожидаем следующий ключ/значение (i:, s:, a:, b:, d:, N;) или закрытие массива
        if (next === 0x7d || next === 0x69 || next === 0x73 || next === 0x61 || next === 0x62 || next === 0x64 || next === 0x4e) { end = i; break; }
      }
    }
    if (end < 0) throw new Error('не найден конец строки');
  }
  const s = r.buf.subarray(start, end).toString('utf8');
  r.pos = end;
  r.expect('";');
  return s;
}

function readValue(r: Reader, depth: number): PhpVal {
  if (depth > MAX_DEPTH) throw new Error('слишком глубокая вложенность');
  const t = String.fromCharCode(r.buf[r.pos] ?? 0);
  switch (t) {
    case 'N': r.expect('N;'); return null;
    case 'i': case 'd': { r.pos += 2; return Number(r.until(';')); }
    case 'b': { r.pos += 2; return r.until(';') === '1'; }
    case 's': { r.pos += 2; return readString(r); }
    case 'a': {
      r.pos += 2;
      const n = Number(r.until(':'));
      if (!Number.isInteger(n) || n < 0 || n > 10_000) throw new Error('плохой размер массива');
      r.expect('{');
      const out: PhpVal[] = [];
      for (let i = 0; i < n; i++) {
        readValue(r, depth + 1); // ключ
        out.push(readValue(r, depth + 1));
      }
      r.expect('}');
      return out;
    }
    default: throw new Error(`неизвестный тип "${t}"`);
  }
}

/** Разбор PHP serialize(); бросает исключение, если строка не в этом формате. */
export function parsePhpSerialized(text: string): PhpVal {
  const r = new Reader(Buffer.from(text.trim(), 'utf8'));
  return readValue(r, 0);
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', deg: '°',
};

export function htmlToText(html: string): string {
  const hasTags = /<\/?[a-z][^>]*>/i.test(html);
  // В HTML переносы строк в исходнике — это просто пробелы; настоящие переносы дают теги.
  const src = (hasTags ? html.replace(/\s+/g, ' ') : html).replace(/\r\n?/g, '\n');
  return src
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(ul|ol)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|tr|table)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n').map((l) => l.trim()).filter((l) => l !== '•')
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const str = (v: PhpVal | undefined): string => (typeof v === 'string' ? htmlToText(v) : '');

/** Значения вида «A|1|A» (списки, МКБ-диагнозы с флагами): убираем служебные числа и повторы. */
function listValue(raw: string, sep: string): string {
  const parts = htmlToText(raw).split('|').map((x) => x.trim()).filter((x) => x && !/^\d+$/.test(x));
  return [...new Set(parts)].join(sep);
}

/**
 * Поле протокола MyDoc: [название, тип, шаблон/варианты, время, флаги, ЗНАЧЕНИЕ].
 * Реальное значение, введённое врачом, — шестой элемент; третий — шаблон или список вариантов.
 */
function fieldText(item: PhpVal[]): string {
  const type = typeof item[1] === 'string' ? item[1] : '';
  const raw = item.length >= 6 ? item[5] : item[2];
  const rawStr = typeof raw === 'string' ? raw : '';
  let value: string;
  switch (type) {
    case 'select': case 'select2': case 'checkbox': value = listValue(rawStr, ', '); break;
    case 'mkb': value = listValue(rawStr, '; '); break;
    case 'radio': value = /^\d+$/.test(rawStr.trim()) ? '' : listValue(rawStr, ', '); break;
    case 'numbers': {
      const unit = str(item[2]);
      value = htmlToText(rawStr);
      if (value && unit && !/^\d+$/.test(unit)) value = `${value} ${unit}`;
      break;
    }
    default: value = htmlToText(rawStr);
  }
  const title = str(item[0]).replace(/[:\s]+$/, '');
  if (!value) return '';
  if (!title) return value;
  return value.includes('\n') || value.length > 70 ? `${title}\n${value}` : `${title}: ${value}`;
}

/** Текст одного блока протокола. Принимает и PHP-сериализацию, и обычный текст/HTML. */
export function protocolDataToText(data: string): string {
  const d = (data ?? '').trim();
  if (/^a:\d+:\{/.test(d)) {
    try {
      const parsed = parsePhpSerialized(d);
      if (Array.isArray(parsed)) {
        const blocks = parsed.filter((x): x is PhpVal[] => Array.isArray(x)).map(fieldText).filter(Boolean);
        return blocks.join('\n');
      }
    } catch {
      // запасной вариант ниже
    }
  }
  return htmlToText(d);
}

/** Полный текст протокола: заголовок группы + разобранное содержимое. */
export function protocolBody(details: { group_name: string; data: string }[]): string {
  return details
    .map((x) => {
      const head = htmlToText(x.group_name ?? '');
      const text = protocolDataToText(x.data);
      if (!text) return '';
      return [head, text].filter(Boolean).join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
}
