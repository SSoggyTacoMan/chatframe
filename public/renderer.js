/* Chatframe renderer — a plain, readable chat export. */
(function (global) {
  'use strict';

  var PALETTE = ['#4f5ff0', '#d96522', '#c73d76', '#1f8a63', '#7c5cd6', '#0f7a8a', '#8a6d1f'];

  var ICONS = {
    'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
    loader: '<path d="M21 12a9 9 0 1 1-3.5-7.1"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1-1"/>'
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
    if (parts.length > 1) return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    return clean.charAt(0).toUpperCase();
  }

  function displayName(participant, view) {
    if (!participant) return 'Unknown';
    if (participant.isMe) return view.meName || 'You';
    return capitalize(participant.name);
  }

  function buildContext(data, view) {
    var byKey = new Map();
    data.participants.forEach(function (p, index) {
      p.color = PALETTE[index % PALETTE.length];
      byKey.set(p.key, p);
    });
    return {
      byKey: byKey,
      colorFor: function (key) {
        var p = byKey.get(key);
        return p ? p.color : '#9a9385';
      },
      nameFor: function (key) {
        var p = byKey.get(key);
        return p ? displayName(p, view) : 'Unknown';
      },
      isMe: function (key) {
        var p = byKey.get(key);
        return !!(p && p.isMe);
      }
    };
  }

  function avatar(name, color, extraClass) {
    return '<span class="avatar ' + (extraClass || '') + '" style="--p:' + color + '" aria-hidden="true">' +
      esc(initialsFor(name)) + '</span>';
  }

  function renderStats(data, ctx, view) {
    var total = data.stats.messageCount || 1;
    return data.participants.map(function (participant) {
      var name = displayName(participant, view);
      var count = participant.count || 0;
      var percent = Math.round((count / total) * 100);
      var active = view.filter === participant.key;
      var tag = view.interactive ? 'button' : 'div';
      var attrs = view.interactive
        ? ' type="button" data-filter="' + esc(participant.key) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="Show ' + esc(name) + '"'
        : '';
      return '<' + tag + ' class="stat' + (active ? ' is-active' : '') + '" style="--p:' + participant.color + '"' + attrs + '>' +
          '<div class="stat-top">' + avatar(name, participant.color) +
            '<span class="stat-name">' + esc(name) + '</span>' +
            (participant.isMe ? '<span class="you">(you)</span>' : '') +
          '</div>' +
          '<div class="stat-num">' + n(count) + '</div>' +
          '<div class="stat-label">messages (' + percent + '%)</div>' +
          '<div class="stat-bar"><i style="width:' + percent + '%"></i></div>' +
        '</' + tag + '>';
    }).join('');
  }

  function renderSummary(summary, view) {
    var text = String(summary || '');
    if (!view.interactive && !text) return '';
    var button = view.interactive
      ? '<button class="btn-link" id="ai-summary-btn" type="button">' + (text ? 'Rewrite with AI' : 'Write with AI') + '</button>'
      : '';
    return '<section class="card summary">' +
      '<div class="summary-head"><h2>Overview</h2>' + button + '</div>' +
      '<div class="summary-text' + (text ? '' : ' is-empty') + '"' +
        (view.interactive ? ' contenteditable="true" spellcheck="true" role="textbox" aria-label="Chat overview" data-edit="summary"' : '') +
        ' data-placeholder="' + esc('No overview yet. Click to write one, or use AI.') + '">' + esc(text) + '</div>' +
    '</section>';
  }

  function renderQuote(quote, ctx) {
    var color = ctx.colorFor(quote.senderKey);
    var name = ctx.nameFor(quote.senderKey);
    return '<div class="reply" style="--q:' + color + '" title="' + esc(quote.text) + '">' +
      '<b>' + esc(name) + '</b>' + esc(quote.text) +
    '</div>';
  }

  function renderBubble(message, ctx) {
    var html = '<div class="bubble">';
    (message.quotes || []).forEach(function (quote) {
      html += renderQuote(quote, ctx);
    });
    if (message.preview) {
      html += '<div class="link-card"><b>' + esc(message.preview.title) + '</b><small>' + esc(message.preview.domain) + '</small></div>';
    }
    if (message.text) html += '<div class="bubble-text">' + esc(message.text) + '</div>';
    if (message.attachment) html += '<div class="attachment">Photo or attachment not included in the copy</div>';
    html += '</div>';
    return html;
  }

  function renderGroup(group, ctx, view) {
    var first = group.messages[0];
    var name = ctx.nameFor(group.senderKey);
    var isMe = ctx.isMe(group.senderKey);
    var color = ctx.colorFor(group.senderKey);
    var dim = view.filter && view.filter !== group.senderKey;
    var bubbles = group.messages.map(function (message) { return renderBubble(message, ctx); }).join('');
    return '<div class="group' + (isMe ? ' me' : '') + (dim ? ' is-dimmed' : '') + '" style="--p:' + color + '">' +
      avatar(name, color) +
      '<div class="col">' +
        '<div class="meta"><b>' + esc(name) + '</b>' +
          (isMe ? '<span class="you">(you)</span>' : '') +
          (first.time ? '<time>' + esc(first.time) + '</time>' : '') +
        '</div>' +
        bubbles +
      '</div>' +
    '</div>';
  }

  function renderSystem(message, ctx, view) {
    var actorKey = message.actorRaw ? ChatParser.nameKey(message.actorRaw) : '';
    var actor = actorKey ? ctx.nameFor(actorKey) : '';
    var filtered = !!(view.filter && actorKey && view.filter !== actorKey);
    var text;
    if (message.actionType === 'info' || !actor) {
      text = esc(message.actionText || 'updated the chat');
    } else {
      text = '<strong>' + esc(actor) + '</strong> ' + esc(message.actionText || '');
    }
    return '<div class="system' + (filtered ? ' is-dimmed' : '') + '"><span>' + text + '</span></div>';
  }

  function renderContext(message, view) {
    return '<div class="context-note' + (view.filter ? ' is-dimmed' : '') + '">' +
      '<div class="context-label">Earlier in the chat · no speaker labels in the copy</div>' +
      '<div class="context-text">' + esc(message.text) + '</div>' +
    '</div>';
  }

  function renderTranscript(data, ctx, view) {
    var groups = [];
    var last = null;
    data.messages.forEach(function (message) {
      if (message.type === 'context') return;
      if (message.type === 'system') {
        groups.push({ kind: 'system', message: message });
        last = null;
        return;
      }
      var canGroup = last && last.type === 'message' &&
        last.senderKey === message.senderKey &&
        last.timeShort === message.timeShort &&
        (last.dayLabel || '') === (message.dayLabel || '');
      if (canGroup) {
        groups[groups.length - 1].messages.push(message);
      } else {
        groups.push({ kind: 'group', senderKey: message.senderKey, messages: [message] });
      }
      last = message;
    });

    var showDays = data.stats.dayLabels && data.stats.dayLabels.length > 1;
    var currentDay = null;
    var html = '';
    groups.forEach(function (group) {
      var message = group.kind === 'group' ? group.messages[0] : group.message;
      var day = message && message.dayLabel ? message.dayLabel : '';
      if (showDays && day && day !== currentDay) {
        html += '<div class="chat-date">' + esc(day) + '</div>';
        currentDay = day;
      }
      if (group.kind === 'group') html += renderGroup(group, ctx, view);
      else html += renderSystem(group.message, ctx, view);
    });
    return html;
  }

  function renderSheet(data, view) {
    view = view || {};
    var ctx = buildContext(data, view);
    var participants = data.participants || [];
    var stats = data.stats;
    var title = view.title || 'Conversation';
    var messages = stats.messageCount;
    var dayLabel = '';
    if (stats.dayLabels && stats.dayLabels.length === 1) dayLabel = stats.dayLabels[0];
    else if (stats.dayLabels && stats.dayLabels.length > 1) dayLabel = stats.dayLabels.length + ' days';
    else dayLabel = stats.partOfDay || '';

    var meta = [n(messages) + ' messages', participants.length + ' participants'];
    if (dayLabel) meta.push(dayLabel);
    if (stats.rangeLabel) meta.push(stats.rangeLabel);

    var filterText = '';
    if (view.filter) {
      var active = ctx.byKey.get(view.filter);
      filterText = active ? displayName(active, view) : '';
    }

    var contextItems = data.messages.filter(function (m) { return m.type === 'context'; });
    var contextHtml = contextItems.map(function (m) { return renderContext(m, view); }).join('');
    var transcript = renderTranscript(data, ctx, view);
    if (!transcript && !contextHtml) {
      transcript = '<div class="chat-empty">No messages in this conversation.</div>';
    }

    var footerDate = dayLabel && stats.dayLabels && stats.dayLabels.length === 1 ? ' · ' + dayLabel : '';
    var styleClass = view.style === 'feed' ? ' feed' : '';

    return '<div class="overview' + styleClass + '" id="sheet">' +
      '<header class="overview-head">' +
        '<div class="kicker">' + esc(data.sourceLabel) + '</div>' +
        '<h1 class="overview-title"' +
          (view.interactive ? ' contenteditable="true" spellcheck="false" role="textbox" aria-label="Conversation title" data-edit="title"' : '') +
          '>' + esc(title) + '</h1>' +
        '<p class="overview-sub">' + esc(meta.join(' · ')) + '</p>' +
        (view.filter && view.interactive
          ? '<div class="filter-note">Showing <b>' + esc(filterText) + '</b> only. <button class="btn-link" id="clear-filter" type="button">Show everyone</button></div>'
          : '') +
      '</header>' +
      renderSummary(view.summary, view) +
      '<section class="stats" aria-label="Participants">' + renderStats(data, ctx, view) + '</section>' +
      '<section class="card chat-card">' +
        '<div class="chat-top"><span>' + esc(data.sourceLabel) + ' conversation</span><span>Read-only · ' + n(messages) + ' messages</span></div>' +
        '<div class="chat-body">' + contextHtml + transcript + '</div>' +
      '</section>' +
      '<footer class="overview-foot">' + esc(data.sourceLabel) + ' conversation' + esc(footerDate) + ' · Made with Chatframe</footer>' +
    '</div>';
  }

  global.ChatRenderer = {
    renderSheet: renderSheet,
    icon: icon,
    escape: esc,
    initialsFor: initialsFor,
    palette: PALETTE
  };
})(typeof window !== 'undefined' ? window : globalThis);
