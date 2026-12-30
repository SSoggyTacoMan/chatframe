/* Chatframe renderer — clean chat-bubble and feed views.
   Shared by the app, server-rendered share pages and offline HTML files.
   Every value from chat data passes through esc() before entering markup. */
(function (global) {
  'use strict';

  var PALETTE = ['#2c50c6', '#a84a2a', '#8c355d', '#246b5c', '#5b459e', '#7d5e19', '#2e5d7d'];

  var ICONS = {
    'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
    'arrow-left': '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1-1"/>',
    share: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>',
    printer: '<path d="M6 9V4h12v5"/><rect x="4" y="9" width="16" height="7" rx="2"/><path d="M8 16h8v4H8z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'
  };

  /* ChatCenteredTextFill from Phosphor Icons (MIT). */
  var BRAND_MARK = '<span class="brand-icon" aria-hidden="true">' +
    '<svg viewBox="0 0 256 256" fill="currentColor">' +
    '<path d="M216,40H40A16,16,0,0,0,24,56V184a16,16,0,0,0,16,16h60.43l13.68,23.94a16,16,0,0,0,27.78,0L155.57,200H216a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40ZM160,144H96a8,8,0,0,1,0-16h64a8,8,0,0,1,0,16Zm0-32H96a8,8,0,0,1,0-16h64a8,8,0,0,1,0,16Z"/>' +
    '</svg></span>';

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
    // Lower-casing some characters changes length; avoid drifted offsets.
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
    var body = ICONS[name] || ICONS.alert;
    var s = size || 16;
    return '<svg class="icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }

  function n(value) {
    return new Intl.NumberFormat('en-US').format(value || 0);
  }

  function capitalize(value) {
    var s = String(value || '');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function initialsFor(name) {
    var clean = String(name || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
    if (!clean) return '?';
    var parts = clean.split(/\s+/).filter(Boolean);
    return parts.slice(0, 2).map(function (part) { return Array.from(part)[0]; }).join('').toUpperCase();
  }

  function messageWord(count) {
    return n(count) + (count === 1 ? ' message' : ' messages');
  }

  function formatDate(iso) {
    var date = new Date(iso);
    return isNaN(date) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
  }

  function buildContext(data, view) {
    var participants = data.participants || [];
    var byKey = new Map();
    participants.forEach(function (participant, index) {
      byKey.set(participant.key, {
        participant: participant,
        color: PALETTE[index % PALETTE.length]
      });
    });
    var meKey = typeof view.meKey === 'string' && view.meKey && byKey.has(view.meKey) ? view.meKey : '';
    if (!meKey) {
      var markedMe = participants.filter(function (p) { return p.isMe; })[0];
      meKey = markedMe ? markedMe.key : '';
    }
    function isMe(key) {
      if (meKey) return key === meKey;
      var entry = byKey.get(key);
      return !!(entry && entry.participant.isMe);
    }
    return {
      byKey: byKey,
      participants: participants,
      meKey: meKey,
      colorFor: function (key) {
        var entry = byKey.get(key);
        return entry ? entry.color : '#676e78';
      },
      nameFor: function (key) {
        var entry = byKey.get(key);
        if (!entry) return 'Unknown';
        if (isMe(key) && key === 'me') return view.meName || 'You';
        return capitalize(entry.participant.name);
      },
      isMe: isMe
    };
  }

  function avatar(name, color, extraClass) {
    return '<span class="avatar' + (extraClass ? ' ' + extraClass : '') + '" style="--p:' + color + '" aria-hidden="true">' +
      esc(initialsFor(name)) + '</span>';
  }

  function matches(message, query) {
    var needle = query.toLowerCase();
    var haystack = [message.text, message.actionText, message.actorRaw, message.preview && message.preview.title]
      .concat((message.quotes || []).map(function (quote) { return quote.text; }))
      .join('\n');
    return haystack.toLowerCase().indexOf(needle) !== -1;
  }

  function groupMessages(messages) {
    var groups = [];
    var last = null;
    (messages || []).forEach(function (message) {
      var prev = groups[groups.length - 1];
      if (message.type === 'context') {
        if (prev && prev.kind === 'context') prev.messages.push(message);
        else groups.push({ kind: 'context', messages: [message] });
        last = null;
        return;
      }
      if (message.type === 'system') {
        groups.push({ kind: 'system', message: message });
        last = null;
        return;
      }
      var canGroup = prev && prev.kind === 'group' && last && last.type === 'message' &&
        last.senderKey === message.senderKey &&
        last.timeShort === message.timeShort &&
        (last.dayLabel || '') === (message.dayLabel || '');
      if (canGroup) prev.messages.push(message);
      else groups.push({ kind: 'group', senderKey: message.senderKey, messages: [message] });
      last = message;
    });
    return groups;
  }

  function visibleGroups(data, view) {
    var query = String(view.query || '').trim();
    return groupMessages(data.messages).map(function (group) {
      if (view.filter && group.kind === 'group' && group.senderKey !== view.filter) {
        if (!query) return Object.assign({}, group, { dimmed: true });
        return null;
      }
      if (view.filter && group.kind === 'context') {
        if (!query) return Object.assign({}, group, { dimmed: true });
        return null;
      }
      if (!query) return group;
      if (group.kind === 'system') {
        return matches(group.message, query) ? group : null;
      }
      var found = group.messages.filter(function (message) { return matches(message, query); });
      return found.length ? Object.assign({}, group, { messages: found }) : null;
    }).filter(Boolean);
  }

  function countVisible(data, view) {
    var query = String(view.query || '').trim();
    return (data.messages || []).reduce(function (sum, message) {
      if (message.type === 'system') return sum;
      if (view.filter && (message.type !== 'message' || message.senderKey !== view.filter)) return sum;
      if (query && !matches(message, query)) return sum;
      return sum + 1;
    }, 0);
  }

  function renderQuote(quote, ctx, query) {
    var color = ctx.colorFor(quote.senderKey);
    var resolved = ctx.nameFor(quote.senderKey);
    var name = resolved === 'Unknown' && quote.sender ? quote.sender : resolved;
    return '<div class="reply" style="--q:' + color + '" title="' + esc(quote.text) + '">' +
      '<b>' + esc(name) + '</b>' + marked(quote.text, query) +
    '</div>';
  }

  function renderBubble(message, ctx, query, posClass) {
    var html = '<div class="bubble' + (posClass ? ' ' + posClass : '') + '">';
    (message.quotes || []).forEach(function (quote) {
      html += renderQuote(quote, ctx, query);
    });
    if (message.preview) {
      html += '<div class="link-card"><b>' + marked(message.preview.title, query) + '</b><span>' + esc(message.preview.domain) + '</span></div>';
    }
    if (message.text) html += '<div class="bubble-text">' + marked(message.text, query) + '</div>';
    if (message.attachment) html += '<div class="attachment">Attachment not included in the copy</div>';
    html += '</div>';
    return html;
  }

  function bubblePos(index, total) {
    if (total <= 1) return '';
    if (index === 0) return 'b-first';
    if (index === total - 1) return 'b-last';
    return 'b-mid';
  }

  function renderGroup(group, ctx, view, query) {
    var first = group.messages[0];
    var name = ctx.nameFor(group.senderKey);
    var isMe = ctx.isMe(group.senderKey);
    var color = ctx.colorFor(group.senderKey);
    var dim = !!group.dimmed;
    var total = group.messages.length;
    var bubbles = group.messages.map(function (message, index) {
      return renderBubble(message, ctx, query, bubblePos(index, total));
    }).join('');
    var showYou = isMe && name !== 'You';
    return '<div class="group' + (isMe ? ' me' : '') + (dim ? ' is-dimmed' : '') + '" style="--p:' + color + '">' +
      avatar(name, color) +
      '<div class="col">' +
        '<div class="meta"><b>' + esc(name) + '</b>' +
          (showYou ? '<span class="you">(you)</span>' : '') +
          (first.time ? '<time>' + esc(first.time) + '</time>' : '') +
        '</div>' +
        bubbles +
      '</div>' +
    '</div>';
  }

  function renderSystem(message, ctx, view, query) {
    var actorKey = message.actorRaw ? ChatParser.nameKey(message.actorRaw) : '';
    var resolved = actorKey ? ctx.nameFor(actorKey) : '';
    var actor = resolved && resolved !== 'Unknown' ? resolved : capitalize(message.actorRaw);
    var filtered = !!(view.filter && actorKey && view.filter !== actorKey && !query);
    var text;
    if (message.actionType === 'info' || !actor) {
      text = marked(message.actionText || 'updated the chat', query);
    } else {
      text = '<strong>' + esc(actor) + '</strong> ' + marked(message.actionText || '', query);
    }
    return '<div class="system' + (filtered ? ' is-dimmed' : '') + '"><span>' + text + '</span></div>';
  }

  function renderContextGroup(group, ctx, view, query) {
    var bubbles = group.messages.map(function (message, index) {
      if (!message.text) return '';
      var pos = bubblePos(index, group.messages.length);
      return '<div class="bubble context-bubble' + (pos ? ' ' + pos : '') + '">' + marked(message.text, query) + '</div>';
    }).join('');
    var picker = '';
    if (view.interactive && ctx.participants.length) {
      var ids = group.messages.map(function (message) { return message.id; }).filter(Boolean).join(',');
      var options = '<option value="">Who said this?</option>' + ctx.participants.map(function (participant) {
        return '<option value="' + esc(participant.key) + '">' + esc(ctx.nameFor(participant.key)) + '</option>';
      }).join('');
      picker = '<div class="context-assign"><label>Attribute to</label>' +
        '<select class="you-select context-select" data-assign="' + esc(ids) + '" aria-label="Attribute these messages to a participant">' +
          options +
        '</select></div>';
    }
    return '<div class="group context-group' + (group.dimmed ? ' is-dimmed' : '') + '">' +
      '<span class="avatar context-avatar" aria-hidden="true">?</span>' +
      '<div class="col">' +
        '<div class="meta"><b>Earlier messages</b><span class="you">no speaker label</span></div>' +
        bubbles +
        picker +
      '</div>' +
    '</div>';
  }

  function renderTurns(data, view) {
    view = view || {};
    var ctx = buildContext(data, view);
    var query = String(view.query || '').trim();
    var groups = visibleGroups(data, view);
    if (!groups.length) {
      var filtered = !!(view.filter || query);
      return '<div class="chat-empty">' +
        '<p>' + (filtered ? 'No messages match your search.' : 'No messages in this conversation.') + '</p>' +
        (filtered && view.interactive ? '<button class="btn-link" type="button" data-clear-filters>Clear filters</button>' : '') +
      '</div>';
    }

    var showDays = data.stats && data.stats.dayLabels && data.stats.dayLabels.length > 1;
    var currentDay = '';
    var html = '';
    groups.forEach(function (group) {
      var message = group.kind === 'system' ? group.message : group.messages[0];
      var day = message && message.dayLabel ? message.dayLabel : '';
      if (showDays && day && day !== currentDay) {
        html += '<div class="chat-date"><span>' + esc(day) + '</span></div>';
        currentDay = day;
      }
      if (group.kind === 'group') html += renderGroup(group, ctx, view, query);
      else if (group.kind === 'context') html += renderContextGroup(group, ctx, view, query);
      else html += renderSystem(group.message, ctx, view, query);
    });
    return html;
  }

  function renderPeople(data, ctx, view) {
    var total = (data.stats && data.stats.messageCount) || 0;
    return ctx.participants.map(function (participant) {
      var name = ctx.nameFor(participant.key);
      var color = ctx.colorFor(participant.key);
      var isMe = ctx.isMe(participant.key);
      var count = participant.count || 0;
      var pct = total ? Math.round((count / total) * 100) : 0;
      var active = view.filter === participant.key;
      var tag = view.interactive ? 'button' : 'div';
      var attrs = view.interactive
        ? ' type="button" data-filter="' + esc(participant.key) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="Show ' + esc(name) + ' only"'
        : '';
      return '<' + tag + ' class="person' + (active ? ' is-active' : '') + '" style="--p:' + color + '"' + attrs + '>' +
          avatar(name, color) +
          '<span class="person-main">' +
            '<span class="person-name">' + esc(name) + (isMe && name !== 'You' ? ' <span class="you">(you)</span>' : '') + '</span>' +
            '<span class="person-sub">' + messageWord(count) + '</span>' +
          '</span>' +
          '<span class="person-count">' + pct + '%</span>' +
        '</' + tag + '>';
    }).join('');
  }

  function renderSummary(summary, view) {
    var text = String(summary || '');
    if (!view.interactive && !text) return '';
    var canUseAi = view.aiAvailable === true;
    var action = view.interactive && canUseAi
      ? '<button class="btn-link" id="ai-summary-btn" type="button">' + (text ? 'Rewrite' : 'Write with AI') + '</button>'
      : '';
    var placeholder = canUseAi ? 'Add a short overview, or write one with AI.' : 'Add a short overview.';
    return '<section class="panel panel-summary">' +
      '<div class="panel-head"><h2>Overview</h2>' + action + '</div>' +
      '<div class="summary-text' + (text ? '' : ' is-empty') + '"' +
        (view.interactive ? ' contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Chat overview" data-edit="summary"' : '') +
        ' data-placeholder="' + esc(placeholder) + '">' + esc(text) + '</div>' +
    '</section>';
  }

  function renderDetails(data) {
    var stats = data.stats || {};
    var messages = stats.totalMessageCount || stats.messageCount || 0;
    var people = (data.participants || []).length;
    var facts = [
      ['Messages', n(messages)],
      ['People', n(people)]
    ];
    if (stats.wordCount) facts.push(['Words', n(stats.wordCount)]);
    if (stats.rangeLabel) facts.push(['Time', stats.rangeLabel]);
    if (stats.durationLabel) facts.push(['Length', stats.durationLabel]);
    if (stats.attachmentCount) facts.push(['Attachments', n(stats.attachmentCount)]);
    if (stats.screenshotCount) facts.push(['Screenshots', n(stats.screenshotCount)]);
    return '<section class="panel panel-details">' +
      '<div class="panel-head"><h2>Details</h2></div>' +
      '<dl class="facts">' + facts.map(function (fact) {
        return '<div><dt>' + esc(fact[0]) + '</dt><dd>' + esc(fact[1]) + '</dd></div>';
      }).join('') + '</dl>' +
    '</section>';
  }

  function renderFilterNote(data, ctx, view) {
    if (!view.interactive) return '';
    var query = String(view.query || '').trim();
    if (!view.filter && !query) return '<div class="filter-note" id="filter-note" hidden></div>';
    var parts = [];
    if (view.filter) parts.push('<b>' + esc(ctx.nameFor(view.filter)) + '</b>');
    if (query) parts.push('“' + esc(query) + '”');
    var shown = countVisible(data, view);
    var total = (data.stats && (data.stats.totalMessageCount || data.stats.messageCount)) || 0;
    return '<div class="filter-note" id="filter-note">' +
      '<span>Showing ' + n(shown) + ' of ' + messageWord(total) + ' for ' + parts.join(' matching ') + '.</span>' +
      '<button class="btn-link" type="button" data-clear-filters>Show all</button>' +
    '</div>';
  }

  function renderSheet(data, view) {
    view = view || {};
    var ctx = buildContext(data, view);
    var participants = data.participants || [];
    var stats = data.stats || {};
    var title = view.title || 'Conversation';
    var messages = stats.totalMessageCount || stats.messageCount || 0;

    var dayLabel = '';
    if (stats.dayLabels && stats.dayLabels.length === 1) dayLabel = stats.dayLabels[0];
    else if (stats.dayLabels && stats.dayLabels.length > 1) dayLabel = stats.dayLabels.length + ' days';

    var meta = [messageWord(messages), participants.length + (participants.length === 1 ? ' person' : ' people')];
    if (dayLabel) meta.push(dayLabel);
    if (stats.rangeLabel) meta.push(stats.rangeLabel);

    var youPicker = '';
    if (view.interactive && participants.length > 1) {
      var options = '<option value="">Not in this chat</option>' + participants.map(function (participant) {
        return '<option value="' + esc(participant.key) + '"' + (ctx.isMe(participant.key) ? ' selected' : '') + '>' +
          esc(ctx.nameFor(participant.key)) + '</option>';
      }).join('');
      youPicker = '<div class="you-picker"><label for="you-select">Reading as</label>' +
        '<select id="you-select" class="you-select">' + options + '</select></div>';
    }

    var warnings = view.interactive && data.warnings && data.warnings.length
      ? '<div class="chat-warnings" role="status">' + data.warnings.map(function (warning) {
        return '<p>' + esc(warning) + '</p>';
      }).join('') + '</div>'
      : '';

    var searchBox = view.interactive
      ? '<div class="head-search">' + icon('search', 14) +
          '<input id="search" type="search" placeholder="Search" aria-label="Search messages" value="' + esc(view.query || '') + '">' +
        '</div>'
      : '<span class="transcript-note">' + esc(messageWord(messages)) + '</span>';

    var styleClass = (view.style === 'feed' ? ' feed' : '') + (view.avatars === false ? ' no-avatars' : '');
    var people = renderPeople(data, ctx, view);
    var expires = view.expiresAt ? formatDate(view.expiresAt) : '';
    var footerRight = view.links
      ? 'Made with <a href="/">Chatframe</a> · <a href="/privacy">Privacy</a>'
      : 'Made with Chatframe';
    if (expires) footerRight += ' · Expires ' + esc(expires);

    return '<div class="overview' + styleClass + '" id="sheet">' +
      '<header class="sheet-head">' +
        '<p class="source-label">' + esc(data.sourceLabel || 'Copied chat') + '</p>' +
        '<div class="sheet-title-row">' +
          '<h1 class="sheet-title">' +
            (view.interactive
              ? '<span contenteditable="true" spellcheck="false" role="textbox" aria-label="Conversation title" data-edit="title">' + esc(title) + '</span>'
              : esc(title)) +
          '</h1>' +
          (view.interactive ? '<span class="title-hint" aria-hidden="true">Click to edit</span>' : '') +
        '</div>' +
        '<p class="sheet-meta">' + esc(meta.join(' · ')) + '</p>' +
      '</header>' +
      '<div class="sheet-grid">' +
        '<div class="transcript-card">' +
          '<div class="transcript-head"><h2>Conversation</h2>' + searchBox + '</div>' +
          warnings +
          renderFilterNote(data, ctx, view) +
          '<section class="chat-body" id="turns" aria-label="Conversation">' + renderTurns(data, view) + '</section>' +
        '</div>' +
        '<aside class="sheet-aside">' +
          renderSummary(view.summary, view) +
          (participants.length
            ? '<section class="panel panel-people">' +
                '<div class="panel-head"><h2>People</h2><span>' + participants.length + (participants.length === 1 ? ' person' : ' people') + '</span></div>' +
                '<div class="people">' + people + '</div>' +
                youPicker +
              '</section>'
            : '') +
          renderDetails(data) +
        '</aside>' +
      '</div>' +
      '<footer class="sheet-foot">' +
        '<span>Rebuilt from pasted text, so it may contain errors.</span>' +
        '<span>' + footerRight + '</span>' +
      '</footer>' +
    '</div>';
  }

  global.ChatRenderer = {
    renderSheet: renderSheet,
    renderTurns: renderTurns,
    renderFilterNote: renderFilterNote,
    buildContext: buildContext,
    countVisible: countVisible,
    icon: icon,
    brandMark: BRAND_MARK,
    escape: esc,
    marked: marked,
    initialsFor: initialsFor,
    palette: PALETTE
  };
})(typeof window !== 'undefined' ? window : globalThis);
