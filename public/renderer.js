/* Chatframe renderer: a conversation set as a numbered transcript.
   Shared by the app, server-rendered share pages and downloaded files.
   Every value from a chat goes through esc() before it reaches markup. */
(function (global) {
  'use strict';

  var SPEAKERS = 7;
  var MAP_TICKS = 240;

  var ICONS = {
    back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    share: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    type: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
    printer: '<path d="M6 9V4h12v5"/><rect x="4" y="9" width="16" height="7"/><path d="M8 16h8v4H8z"/>'
  };

  var BRAND_MARK = '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true">' +
    '<path class="mark-frame" d="M3 3h26v26H3z"/><path class="mark-hi" d="M7 14h18v5H7z"/>' +
    '<path class="mark-line" d="M8 10h11M8 16.500h15M8 23h8"/></svg>';

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* Escape text, wrapping case-insensitive matches of `query` in <mark>. */
  function marked(value, query) {
    var text = String(value == null ? '' : value);
    var needle = String(query || '').toLowerCase();
    var hay = text.toLowerCase();
    // Lower-casing a few characters changes the length; offsets would drift.
    if (!needle || hay.length !== text.length) return esc(text);
    var out = '';
    var from = 0;
    var at;
    while ((at = hay.indexOf(needle, from)) !== -1) {
      out += esc(text.slice(from, at)) + '<mark>' + esc(text.slice(at, at + needle.length)) + '</mark>';
      from = at + needle.length;
    }
    return out + esc(text.slice(from));
  }

  function icon(name, size) {
    var s = size || 16;
    return '<svg class="icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' + (ICONS[name] || ICONS.alert) + '</svg>';
  }

  function n(value) {
    return new Intl.NumberFormat('en-US').format(value || 0);
  }

  function plural(count, one, many) {
    return n(count) + ' ' + (count === 1 ? one : many || one + 's');
  }

  function capitalize(value) {
    var s = String(value || '');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function initialsFor(name) {
    var clean = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
    if (!clean) return '?';
    var parts = clean.split(/\s+/);
    return parts.slice(0, 2).map(function (part) { return Array.from(part)[0]; }).join('').toUpperCase();
  }

  function buildContext(data, view) {
    var participants = data.participants || [];
    var byKey = new Map();
    participants.forEach(function (participant, index) {
      byKey.set(participant.key, { participant: participant, color: 'var(--s' + (index % SPEAKERS) + ')' });
    });
    var meKey = view.meKey && byKey.has(view.meKey) ? view.meKey : '';
    function isMe(key) {
      if (meKey) return key === meKey;
      var entry = byKey.get(key);
      return !!(entry && entry.participant.isMe);
    }
    return {
      participants: participants,
      isMe: isMe,
      colorFor: function (key) {
        var entry = byKey.get(key);
        return entry ? entry.color : 'var(--faint)';
      },
      nameFor: function (key) {
        var entry = byKey.get(key);
        if (!entry) return 'Unknown';
        if (isMe(key) && key === 'me') return view.meName || 'You';
        return capitalize(entry.participant.name);
      }
    };
  }

  /* Consecutive messages from one person at one time read as a single turn. */
  function groupTurns(messages) {
    var turns = [];
    var last = null;
    (messages || []).forEach(function (message) {
      var turn = turns[turns.length - 1];
      var joins = turn && (
        (message.type === 'context' && turn.type === 'context') ||
        (message.type === 'message' && turn.type === 'message' &&
          last.senderKey === message.senderKey &&
          last.timeShort === message.timeShort &&
          (last.dayLabel || '') === (message.dayLabel || ''))
      );
      if (joins) turn.messages.push(message);
      else turns.push({ type: message.type, messages: [message] });
      last = message;
    });
    return turns;
  }

  function matches(message, query) {
    var needle = query.toLowerCase();
    var haystack = [message.text, message.actionText, message.actorRaw, message.preview && message.preview.title]
      .concat((message.quotes || []).map(function (quote) { return quote.text; }))
      .join('\n');
    return haystack.toLowerCase().indexOf(needle) !== -1;
  }

  /* Apply the person filter and the search box to a list of turns. */
  function visibleTurns(data, view) {
    var query = String(view.query || '').trim();
    return groupTurns(data.messages).map(function (turn) {
      if (view.filter) {
        var first = turn.messages[0];
        if (turn.type !== 'message' || first.senderKey !== view.filter) return null;
      }
      if (!query) return turn;
      var found = turn.messages.filter(function (message) { return matches(message, query); });
      return found.length ? { type: turn.type, messages: found } : null;
    }).filter(Boolean);
  }

  function lineNumber(message) {
    var id = String(message.id || '');
    var number = id.replace(/^m/, '');
    return id
      ? '<a class="num" href="#' + esc(id) + '" aria-label="Link to line ' + esc(number) + '">' + esc(number) + '</a>'
      : '<span class="num"></span>';
  }

  function renderLine(message, ctx, query) {
    var html = '<div class="line">';
    (message.quotes || []).forEach(function (quote) {
      html += '<blockquote class="reply" style="--q:' + ctx.colorFor(quote.senderKey) + '">' +
        '<cite>' + esc(ctx.nameFor(quote.senderKey) === 'Unknown' ? quote.sender : ctx.nameFor(quote.senderKey)) + '</cite>' +
        '<p>' + marked(quote.text, query) + '</p></blockquote>';
    });
    if (message.preview) {
      html += '<div class="link-card"><b>' + marked(message.preview.title, query) + '</b><span>' + esc(message.preview.domain) + '</span></div>';
    }
    if (message.text) html += '<p class="text">' + marked(message.text, query) + '</p>';
    if (message.attachment) html += '<p class="attachment">Attachment, not included in the copy</p>';
    return html + '</div>';
  }

  function renderTurn(turn, ctx, view) {
    var first = turn.messages[0];
    var id = first.id ? ' id="' + esc(first.id) + '"' : '';
    var query = String(view.query || '').trim();

    if (turn.type === 'system') {
      var actorKey = first.actorRaw ? ChatParser.nameKey(first.actorRaw) : '';
      var actor = actorKey && first.actionType !== 'info' ? ctx.nameFor(actorKey) : '';
      if (actor === 'Unknown') actor = capitalize(first.actorRaw);
      return '<li class="turn event"' + id + '>' + lineNumber(first) +
        '<p>' + (actor ? '<b>' + esc(actor) + '</b> ' : '') + marked(first.actionText || 'updated the chat', query) + '</p></li>';
    }

    if (turn.type === 'context') {
      var picker = '';
      if (view.interactive && ctx.participants.length) {
        var ids = turn.messages.map(function (message) { return message.id; }).join(',');
        picker = '<label class="assign">Who said this? <select class="input input-small" data-assign="' + esc(ids) + '">' +
          '<option value="">Leave unlabelled</option>' +
          ctx.participants.map(function (participant) {
            return '<option value="' + esc(participant.key) + '">' + esc(ctx.nameFor(participant.key)) + '</option>';
          }).join('') + '</select></label>';
      }
      return '<li class="turn unlabelled"' + id + '>' + lineNumber(first) +
        '<div class="said"><p class="who"><b>No name in the copy</b></p>' +
        turn.messages.map(function (message) { return '<div class="line"><p class="text">' + marked(message.text, query) + '</p></div>'; }).join('') +
        picker + '</div></li>';
    }

    var name = ctx.nameFor(first.senderKey);
    var me = ctx.isMe(first.senderKey);
    return '<li class="turn' + (me ? ' me' : '') + '"' + id + ' style="--p:' + ctx.colorFor(first.senderKey) + '">' +
      lineNumber(first) +
      '<div class="said">' +
        '<p class="who"><span class="initials" aria-hidden="true">' + esc(initialsFor(name)) + '</span>' +
          '<b>' + esc(name) + '</b>' +
          (me && name !== 'You' ? '<span class="you">you</span>' : '') +
          (first.time ? '<time>' + esc(first.time) + '</time>' : '') +
        '</p>' +
        turn.messages.map(function (message) { return renderLine(message, ctx, query); }).join('') +
      '</div></li>';
  }

  function renderTurns(data, view) {
    var ctx = buildContext(data, view);
    var turns = visibleTurns(data, view);
    if (!turns.length) {
      var filtered = view.filter || String(view.query || '').trim();
      return '<li class="empty"><p>' + (filtered ? 'Nothing matches.' : 'There are no messages in this conversation.') + '</p>' +
        (filtered && view.interactive ? '<button class="btn" type="button" data-clear-filters>Show everything</button>' : '') + '</li>';
    }
    var showDays = data.stats.dayLabels && data.stats.dayLabels.length > 1;
    var day = '';
    return turns.map(function (turn) {
      var label = turn.messages[0].dayLabel || '';
      var divider = '';
      if (showDays && label && label !== day) {
        day = label;
        divider = '<li class="day"><span>' + esc(label) + '</span></li>';
      }
      return divider + renderTurn(turn, ctx, view);
    }).join('');
  }

  function countVisible(data, view) {
    return visibleTurns(data, view).reduce(function (sum, turn) {
      return sum + (turn.type === 'system' ? 0 : turn.messages.length);
    }, 0);
  }

  /* One bar per turn, in order: who spoke, and roughly how much. */
  function renderMap(data, ctx) {
    var turns = groupTurns(data.messages).filter(function (turn) { return turn.type !== 'system'; });
    if (turns.length < 4) return '';
    var step = Math.max(1, Math.ceil(turns.length / MAP_TICKS));
    var bars = turns.filter(function (turn, index) { return index % step === 0; }).map(function (turn) {
      var first = turn.messages[0];
      var length = turn.messages.reduce(function (sum, message) { return sum + (message.text || '').length; }, 0);
      var height = Math.round(20 + 80 * Math.min(1, Math.sqrt(length) / 18));
      var who = turn.type === 'context' ? 'Unlabelled' : ctx.nameFor(first.senderKey);
      return '<a href="#' + esc(first.id) + '" tabindex="-1" title="' + esc(who + (first.time ? ', ' + first.time : '')) + '" style="--p:' +
        (turn.type === 'context' ? 'var(--faint)' : ctx.colorFor(first.senderKey)) + ';--h:' + height + '%"></a>';
    }).join('');
    return '<figure class="map"><div class="map-bars" aria-hidden="true">' + bars + '</div>' +
      '<figcaption>Who spoke, from first line to last. Taller bars are longer turns.</figcaption></figure>';
  }

  function renderPeople(data, ctx, view) {
    var total = data.stats.messageCount || 0;
    return ctx.participants.map(function (participant) {
      var name = ctx.nameFor(participant.key);
      var share = total ? Math.round((participant.count / total) * 100) : 0;
      return '<li style="--p:' + ctx.colorFor(participant.key) + ';--w:' + share + '%">' +
        '<span class="person-name">' + esc(name) + (ctx.isMe(participant.key) && name !== 'You' ? ' <span class="you">you</span>' : '') + '</span>' +
        '<span class="person-count">' + plural(participant.count, 'message') + ', ' + share + '%</span>' +
        '<span class="bar" aria-hidden="true"></span></li>';
    }).join('');
  }

  function renderToolbar(data, ctx, view) {
    var chips = [{ key: '', name: 'Everyone' }].concat(ctx.participants.map(function (participant) {
      return { key: participant.key, name: ctx.nameFor(participant.key) };
    }));
    return '<div class="toolbar">' +
      (ctx.participants.length > 1
        ? '<div class="chips" role="group" aria-label="Show messages from">' + chips.map(function (chip) {
          var active = (view.filter || '') === chip.key;
          return '<button type="button" class="chip" data-filter="' + esc(chip.key) + '" aria-pressed="' + active + '"' +
            (chip.key ? ' style="--p:' + ctx.colorFor(chip.key) + '"' : '') + '>' + esc(chip.name) + '</button>';
        }).join('') + '</div>'
        : '') +
      '<input class="input input-small search" id="search" type="search" placeholder="Search this chat" aria-label="Search this chat" value="' + esc(view.query || '') + '">' +
      '<p class="result-count" id="result-count" role="status"></p>' +
    '</div>';
  }

  function renderSummary(view) {
    var text = String(view.summary || '');
    if (!view.interactive) return text ? '<p class="summary">' + esc(text) + '</p>' : '';
    return '<div class="summary-block">' +
      '<div class="summary" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Summary" data-edit="summary" data-placeholder="Add a note or summary (optional)">' + esc(text) + '</div>' +
      (view.aiAvailable ? '<button class="btn-link" id="ai-summary-btn" type="button">' + (text ? 'Rewrite with AI' : 'Summarise with AI') + '</button>' : '') +
    '</div>';
  }

  function formatDate(iso) {
    var date = new Date(iso);
    return isNaN(date) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
  }

  function renderSheet(data, view) {
    view = view || {};
    var ctx = buildContext(data, view);
    var stats = data.stats || {};
    var title = view.title || 'Conversation';
    var days = stats.dayLabels || [];

    var facts = [data.sourceLabel || 'Copied chat', plural(stats.totalMessageCount || 0, 'message'),
      plural(ctx.participants.length, 'person', 'people')];
    if (days.length === 1) facts.push(days[0]);
    if (days.length > 1) facts.push(n(days.length) + ' days');
    if (stats.rangeLabel && days.length < 2) facts.push(stats.rangeLabel);

    var details = [];
    if (stats.wordCount) details.push(['Words', n(stats.wordCount)]);
    if (stats.durationLabel) details.push(['Length', stats.durationLabel]);
    if (stats.quoteCount) details.push(['Replies', n(stats.quoteCount)]);
    if (stats.attachmentCount) details.push(['Attachments', n(stats.attachmentCount)]);
    if (stats.screenshotCount) details.push(['Screenshots', n(stats.screenshotCount)]);

    var classes = 'sheet style-' + (view.style === 'bubbles' ? 'thread' : 'script') + (view.avatars ? '' : ' no-initials');
    var heading = view.interactive
      ? '<span contenteditable="true" spellcheck="false" role="textbox" aria-label="Title, editable" data-edit="title">' + esc(title) + '</span>'
      : esc(title);
    var warnings = view.interactive && data.warnings && data.warnings.length
      ? '<ul class="warnings">' + data.warnings.map(function (warning) { return '<li>' + esc(warning) + '</li>'; }).join('') + '</ul>'
      : '';
    var expires = view.expiresAt ? formatDate(view.expiresAt) : '';

    return '<article class="' + classes + '" id="sheet">' +
      '<header class="sheet-head">' +
        '<p class="facts">' + facts.map(function (fact) { return '<span>' + esc(fact) + '</span>'; }).join('') + '</p>' +
        '<h1 class="sheet-title">' + heading + '</h1>' +
        renderSummary(view) +
        renderMap(data, ctx) +
      '</header>' +
      '<div class="sheet-grid">' +
        '<section class="record" aria-label="Transcript">' +
          (view.interactive ? renderToolbar(data, ctx, view) : '') +
          warnings +
          '<ol class="turns" id="turns">' + renderTurns(data, view) + '</ol>' +
        '</section>' +
        '<div class="sheet-aside">' +
          (ctx.participants.length
            ? '<section><h2>People</h2><ul class="people">' + renderPeople(data, ctx, view) + '</ul>' +
              (view.interactive && ctx.participants.length > 1
                ? '<label class="field reading-as">Which one is you?<select class="input input-small" id="you-select"><option value="">Not in this chat</option>' +
                  ctx.participants.map(function (participant) {
                    return '<option value="' + esc(participant.key) + '"' + (ctx.isMe(participant.key) ? ' selected' : '') + '>' + esc(ctx.nameFor(participant.key)) + '</option>';
                  }).join('') + '</select></label>'
                : '') +
              '</section>'
            : '') +
          (details.length
            ? '<section><h2>Details</h2><dl class="details">' + details.map(function (row) {
              return '<div><dt>' + esc(row[0]) + '</dt><dd>' + esc(row[1]) + '</dd></div>';
            }).join('') + '</dl></section>'
            : '') +
        '</div>' +
      '</div>' +
      '<footer class="sheet-foot">' +
        '<p>Rebuilt from a pasted copy, so it can contain mistakes or edits. It is not proof of what was sent.</p>' +
        '<p>' + (view.links ? 'Made with <a href="/">Chatframe</a> · <a href="/privacy">Privacy</a>' : 'Made with Chatframe') +
          (expires ? ' · This link expires ' + esc(expires) : '') + '</p>' +
      '</footer>' +
    '</article>';
  }

  global.ChatRenderer = {
    renderSheet: renderSheet,
    renderTurns: renderTurns,
    countVisible: countVisible,
    icon: icon,
    brandMark: BRAND_MARK,
    escape: esc,
    marked: marked,
    initialsFor: initialsFor
  };
})(typeof window !== 'undefined' ? window : globalThis);
