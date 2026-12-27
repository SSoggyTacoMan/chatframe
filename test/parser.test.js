'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

require('../public/parser.js');
const { parse, normalizeStructured, detect } = globalThis.ChatParser;

const texts = (result) => result.messages.map((m) => m.text || m.actionText);

test('WhatsApp keeps continuation lines that sound like system events', () => {
  const result = parse([
    '12/01/2024, 10:00 - Ann: morning',
    'I left my keys at home',
    'and added milk to the list',
    '12/01/2024, 10:01 - Ann added Bo',
    '12/01/2024, 10:02 - Bo: ok'
  ].join('\n'));
  assert.equal(result.source, 'whatsapp');
  assert.deepEqual(texts(result), ['morning\nI left my keys at home\nand added milk to the list', 'Ann added Bo', 'ok']);
  assert.equal(result.messages[1].type, 'system');
});

test('WhatsApp bracket format and media placeholders', () => {
  const result = parse('[12/01/2024, 10:00:00] Ann: <Media omitted>\n[12/01/2024, 10:01:00] Bo: hi', { format: 'whatsapp' });
  assert.equal(result.messages[0].attachment, true);
  assert.equal(result.messages[0].text, '');
});

test('Snapchat copies with quoted replies', () => {
  const result = parse('Sam\n6:50 PM\nare you coming?\nMe\n6:51 PM\nSam\n  are you coming?\nyes');
  assert.equal(result.source, 'snapchat');
  assert.equal(result.messages[1].quotes[0].text, 'are you coming?');
  assert.equal(result.messages[1].text, 'yes');
});

test('a short last line is kept unless it is a dangling speaker name', () => {
  assert.equal(parse('Sam\n6:50 PM\nso?\nMe\n6:51 PM\nfine\nbye').messages.at(-1).text, 'fine\nbye');
  assert.equal(parse('Sam\n6:50 PM\nso?\nMe\n6:51 PM\nfine\nSam').messages.at(-1).text, 'fine');
});

test('Discord headers and generic lines', () => {
  const discord = parse('Ann — Today at 10:00 AM\nhello\nBo — Today at 10:01 AM\nhi\nthere');
  assert.equal(discord.source, 'discord');
  assert.deepEqual(texts(discord), ['hello', 'hi\nthere']);
  const generic = parse('Ann: one\nBo: two\nAnn: three\nhttps://example.com/a');
  assert.deepEqual(texts(generic), ['one', 'two', 'three\nhttps://example.com/a']);
});

test('pathological input is parsed quickly', () => {
  const inputs = [
    'a' + ' '.repeat(100000) + 'b\nx: y',
    'Bob — ' + ' '.repeat(100000),
    '😀'.repeat(30000) + ' took a screenshot x',
    'n: m\n' + 'line\n'.repeat(40000),
    '12/01/2024, 10:00 - A: x\n' + 'more\n'.repeat(40000)
  ];
  const started = Date.now();
  for (const input of inputs) {
    detect(input);
    parse(input);
  }
  assert.ok(Date.now() - started < 5000, 'took ' + (Date.now() - started) + 'ms');
});

test('thousands of distinct names do not stall alias merging', () => {
  const messages = Array.from({ length: 2500 }, (_, i) => ({ sender: 'person ' + i, text: 'x' }));
  const started = Date.now();
  assert.equal(normalizeStructured({ messages }).participants.length, 2500);
  assert.ok(Date.now() - started < 3000);
});

test('names that look like object properties are ordinary names', () => {
  const result = parse('__proto__: a\nconstructor: b\ntoString: c');
  assert.equal(result.participants.length, 3);
});
