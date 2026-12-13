import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { htmlToText, parsePhpSerialized, protocolBody, protocolDataToText } from '../src/protocolText';

// Строка собирается так же, как PHP serialize(): длины в БАЙТАХ UTF-8.
const s = (v: string) => `s:${Buffer.byteLength(v, 'utf8')}:"${v}";`;
const field = (title: string, type: string, tpl: string, value: string) =>
  `a:6:{i:0;${s(title)}i:1;${s(type)}i:2;${s(tpl)}i:3;${s('1778828099')}i:4;${s('1,1')}i:5;${s(value)}}`;
const list = (...f: string[]) => `a:${f.length}:{${f.map((x, i) => `i:${i};${x}`).join('')}}`;
const sample = list(
  field('Жалобы \n', 'textarea', '<p>Шаблон жалоб</p>\n', '<p>нет.&nbsp;</p>\n'),
  field('Анамнез жизни\n', 'textarea', '', '<p>Росла.</p>\n<ul>\n\t<li>Аллергоанамнез не отягощен.</li>\n\t<li>Травмы: не было</li>\n\t<li>&nbsp;</li>\n</ul>\n'),
);

describe('протоколы MyDoc (PHP serialize + HTML)', () => {
  it('разбирает сериализованный массив', () => {
    const v = parsePhpSerialized(sample);
    assert.ok(Array.isArray(v) && v.length === 2);
  });
  it('берёт значение врача, а не шаблон; без тегов, &nbsp; и пустых маркеров', () => {
    const t = protocolDataToText(sample);
    assert.match(t, /^Жалобы: нет\./);
    assert.ok(!t.includes('Шаблон'));
    assert.match(t, /Анамнез жизни\nРосла\./);
    assert.match(t, /• Аллергоанамнез не отягощен\.\n• Травмы: не было$/);
    assert.ok(!/[<>]|&nbsp;|a:\d+:\{/.test(t));
  });
  it('диагнозы МКБ: без флагов и повторов', () => {
    const t = protocolDataToText(list(field('Диагноз ', 'mkb', '0', 'F51.0 - Бессонница|1|F51.0 - Бессонница')));
    assert.equal(t, 'Диагноз: F51.0 - Бессонница');
  });
  it('списки выбора, числа с единицами, радио-индексы', () => {
    const t = protocolDataToText(list(
      field('Жалобы ', 'checkbox', '1а|2б|3в', '1а|3в'),
      field('Вес ', 'numbers', 'кг', '62'),
      field('Тип ', 'radio', '1', '1'),
      field('Пусто ', 'input', '1', ''),
    ));
    assert.equal(t, 'Жалобы: 1а, 3в\nВес: 62 кг');
  });
  it('переживает изменённую длину строки (например, \\r\\n)', () => {
    const broken = sample.replace('Росла.', 'Росла.\r\nРазвивалась.');
    const t = protocolDataToText(broken);
    assert.match(t, /Росла\.\s*Развивалась\./);
    assert.match(t, /Анамнез жизни/);
  });
  it('обычный HTML и текст не ломаются, мусор не падает', () => {
    assert.equal(protocolDataToText('<p>Здоров.</p>'), 'Здоров.');
    assert.equal(protocolDataToText('просто текст'), 'просто текст');
    assert.equal(protocolDataToText('a:3:{i:0;s:99:"обрыв'), 'a:3:{i:0;s:99:"обрыв');
  });
  it('protocolBody добавляет название группы и пропускает пустые', () => {
    const b = protocolBody([{ group_name: 'Прием врача', data: sample }, { group_name: 'Пусто', data: list(field('x', 'input', '', '')) }]);
    assert.match(b, /^Прием врача\nЖалобы: нет\./);
    assert.ok(!b.includes('Пусто'));
  });
  it('htmlToText: сущности и переносы', () => {
    assert.equal(htmlToText('13&nbsp;лет<br>&laquo;ок&raquo; &#1072;'), '13 лет\n«ок» а');
  });
});
