'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

require('../public/parser.js');
require('../public/renderer.js');
const { renderSheet, renderTurns, countVisible, marked } = globalThis.ChatRenderer;
const { rebuild } = globalThis.ChatParser;

const X = '"><img src=x onerror=alert(1)><script>alert(1)</script>';

function hostile() {
  return rebuild({
    source: 'generic',
    warnings: [X],
    messages: [
      { type: 'message', senderRaw: X, senderKey: X, time: X, dayLabel: X, text: X, quotes: [{ sender: X, senderKey: X, text: X }], preview: { title: X, domain: X }, attachment: true },
      { type: 'message', senderRaw: 'Bo', senderKey: 'bo', dayLabel: 'other', text: 'hi', quotes: [] },
      { type: 'system', actorRaw: X, actionType: 'join', actionText: X },
      { type: 'context', text: X }
    ]
  }, {});
}

test('no chat field can create markup, in any view', () => {
  for (const interactive of [true, false]) {
    for (const style of ['feed', 'bubbles']) {
      const html = renderSheet(hostile(), { title: X, summary: X, meName: X, query: interactive ? '<' : '', style, interactive, avatars: true, aiAvailable: true, expiresAt: X });
      assert.ok(!/<img|<script/i.test(html));
      // Every tag is one the renderer writes itself.
      for (const [, tag] of html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)/g)) {
        assert.match(tag, /^(a|article|b|blockquote|button|cite|dd|div|dl|dt|figcaption|figure|footer|h1|h2|header|input|label|li|mark|ol|option|p|path|section|select|span|svg|time|ul)$/);
      }
    }
  }
});

test('search highlighting escapes both sides of the match', () => {
  assert.equal(marked('<b>Hi</b>', 'hi'), '&lt;b&gt;<mark>Hi</mark>&lt;/b&gt;');
  assert.equal(marked('a&amp', '&'), 'a<mark>&amp;</mark>amp');
});

test('person filter and search narrow the transcript', () => {
  const data = rebuild({ source: 'generic', messages: [
    { type: 'message', senderRaw: 'Ann', senderKey: 'ann', text: 'pizza tonight?' },
    { type: 'message', senderRaw: 'Bo', senderKey: 'bo', text: 'yes pizza' },
    { type: 'message', senderRaw: 'Ann', senderKey: 'ann', text: 'great' }
  ] }, {});
  assert.equal(countVisible(data, {}), 3);
  assert.equal(countVisible(data, { filter: 'ann' }), 2);
  assert.equal(countVisible(data, { filter: 'ann', query: 'PIZZA' }), 1);
  assert.match(renderTurns(data, { query: 'zzz', interactive: true }), /Nothing matches/);
});
