import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRoleLinks } from '../src/config';

describe('демо-связка врач ↔ пациент', () => {
  it('двусторонняя таблица по цифрам номера', () => {
    const m = parseRoleLinks('79991234561:+7 777 777 77 71, 7000:7001');
    assert.equal(m['79991234561'], '77777777771');
    assert.equal(m['77777777771'], '79991234561');
    assert.equal(m['7000'], '7001');
  });
  it('пустое и некорректное значение игнорируются', () => {
    assert.deepEqual(parseRoleLinks(undefined), {});
    assert.deepEqual(parseRoleLinks('abc, :1, 5:5, 12'), {});
  });
});
