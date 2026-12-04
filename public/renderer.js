/* Chatframe renderer — a quiet, readable chat document. */
(function (global) {
  'use strict';

  var PALETTE = ['#3157d5', '#b3542c', '#9b3d6c', '#2f7d6a', '#6a4fb3', '#8a6a1f', '#3d6c8f'];

  var ICONS = {
    'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
    'arrow-left': '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    loader: '<path d="M21 12a9 9 0 1 1-3.5-7.1"/>',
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

  function effectiveMeKey(data, view) {
    if (typeof view.meKey === 'string' && view.meKey) return view.meKey;
    var me = (data.participants || []).filter(function (p) { return p.isMe; })[0];
    return me ? me.key : '';
  }

  function displayName(participant, view, meKey) {
    if (!participant) return 'Unknown';
    var isMe = meKey ? participant.key === meKey : participant.isMe;
    if (isMe) {
      if (participant.key === 'me') return view.meName || 'You';
      return capitalize(participant.name);
    }
    return capitalize(participant.name);
  }

  function buildContext(data, view) {
    var byKey = new Map();
    var meKey = effectiveMeKey(data, view);
    (data.participants || []).forEach(function (p, index) {
      p.color = PALETTE[index % PALETTE.length];
      byKey.set(p.key, p);
    });
    if (meKey && !byKey.has(meKey)) meKey = '';
    return {
      byKey: byKey,
      participants: data.participants || [],
      meKey: meKey,
      colorFor: function (key) {
        var p = byKey.get(key);
        return p ? p.color : '#8b8578';
      },
      nameFor: function (key) {
        var p = byKey.get(key);
        return p ? displayName(p, view, meKey) : 'Unknown';
      },
      isMe: function (key) {
        if (meKey) return key === meKey;
        var p = byKey.get(key);
        return !!(p && p.isMe);
      }
    };
  }

  function avatar(name, color, extraClass) {
    return '<span class="avatar ' + (extraClass || '') + '" style="--p:' + color + '" aria-hidden="true">' +
      esc(initialsFor(name)) + '</span>';
  }

  function messageWord(count) {
    return n(count) + (count === 1 ? ' message' : ' messages');
  }

  function renderPeople(data, ctx, view) {
    var total = (data.stats && data.stats.messageCount) || 0;
    return ctx.participants.map(function (participant) {
      var name = ctx.nameFor(participant.key);
      var isMe = ctx.isMe(participant.key);
      var count = participant.count || 0;
      var pct = total ? Math.round((count / total) * 100) : 0;
      var active = view.filter === participant.key;
      var tag = view.interactive ? 'button' : 'div';
      var attrs = view.interactive
        ? ' type="button" data-filter="' + esc(participant.key) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="Show ' + esc(name) + ' only"'
        : '';
      return '<' + tag + ' class="person' + (active ? ' is-active' : '') + '" style="--p:' + participant.color + '"' + attrs + '>' +
          avatar(name, participant.color) +
          '<span class="person-main">' +
            '<span class="person-name">' + esc(name) + (isMe ? ' <span class="you">(you)</span>' : '') + '</span>' +
            '<span class="person-sub">' + messageWord(count) + '</span>' +
          '</span>' +
          '<span class="person-count">' + pct + '%</span>' +
        '</' + tag + '>';
    }).join('');
  }

  function renderSummary(summary, view) {
    var text = String(summary || '');
    if (!view.interactive && !text) return '';
    var canUseAi = view.aiAvailable !== false;
    var action = view.interactive && canUseAi
      ? '<button class="btn-link" id="ai-summary-btn" type="button">' + (text ? 'Rewrite' : 'Write with AI') + '</button>'
      : '';
    var placeholder = canUseAi ? 'Add a short overview, or write one with AI.' : 'Add a short overview.';
    return '<section class="panel panel-summary">' +
      '<div class="panel-head"><h2>Overview</h2>' + action + '</div>' +
      '<div class="summary-text' + (text ? '' : ' is-empty') + '"' +
        (view.interactive ? ' contenteditable="true" spellcheck="true" role="textbox" aria-label="Chat overview" data-edit="summary"' : '') +
        ' data-placeholder="' + esc(placeholder) + '">' + esc(text) + '</div>' +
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

  function renderContextGroup(messages, ctx, view) {
    var bubbles = messages.map(function (message) {
      if (!message.text) return '';
      return '<div class="bubble context-bubble">' + esc(message.text) + '</div>';
    }).join('');
    var picker = '';
    if (view.interactive && ctx.participants.length) {
      var ids = messages.map(function (message) { return message.id; }).filter(Boolean).join(',');
      var options = '<option value="">Who said this?</option>' + ctx.participants.map(function (participant) {
        return '<option value="' + esc(participant.key) + '">' + esc(ctx.nameFor(participant.key)) + '</option>';
      }).join('');
      picker = '<div class="context-assign"><label>Attribute to</label>' +
        '<select class="you-select context-select" data-assign="' + esc(ids) + '" aria-label="Attribute these messages to a participant">' +
          options +
        '</select></div>';
    }
    return '<div class="group context-group' + (view.filter ? ' is-dimmed' : '') + '">' +
      '<span class="avatar context-avatar" aria-hidden="true">?</span>' +
      '<div class="col">' +
        '<div class="meta"><b>Earlier messages</b><span class="you">no speaker labels</span></div>' +
        bubbles +
        picker +
      '</div>' +
    '</div>';
  }

  function renderTranscript(data, ctx, view) {
    var groups = [];
    var last = null;
    var lastGroup = null;
    (data.messages || []).forEach(function (message) {
      if (message.type === 'context') {
        if (lastGroup && lastGroup.kind === 'context') lastGroup.messages.push(message);
        else {
          lastGroup = { kind: 'context', messages: [message] };
          groups.push(lastGroup);
        }
        last = null;
        return;
      }
      lastGroup = null;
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
      else if (group.kind === 'context') html += renderContextGroup(group.messages, ctx, view);
      else html += renderSystem(group.message, ctx, view);
    });
    return html;
  }

  function renderDetails(data) {
    var stats = data.stats || {};
    var messages = stats.totalMessageCount || stats.messageCount || 0;
    var people = (data.participants || []).length;
    var facts = [];
    facts.push(['Messages', n(messages)]);
    facts.push(['People', n(people)]);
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

    var filterText = view.filter ? ctx.nameFor(view.filter) : '';
    var filterNote = view.filter && view.interactive
      ? '<div class="filter-note"><span>Showing <b>' + esc(filterText) + '</b> only.</span><button class="btn-link" id="clear-filter" type="button">Show everyone</button></div>'
      : '';
    var transcriptNote = view.filter
      ? 'Filtered'
      : messageWord(messages);

    var youPicker = '';
    if (view.interactive && participants.length > 1) {
      var options = '<option value="">Choose…</option>' + participants.map(function (participant) {
        return '<option value="' + esc(participant.key) + '"' + (ctx.isMe(participant.key) ? ' selected' : '') + '>' +
          esc(ctx.nameFor(participant.key)) + '</option>';
      }).join('');
      youPicker = '<div class="you-picker"><label for="you-select">Reading as</label>' +
        '<select id="you-select" class="you-select">' + options + '</select></div>';
    }

    var transcript = renderTranscript(data, ctx, view);
    if (!transcript) {
      transcript = '<div class="chat-empty">No messages in this conversation.</div>';
    }

    var styleClass = (view.style === 'feed' ? ' feed' : '') + (view.avatars === false ? ' no-avatars' : '');
    var people = renderPeople(data, ctx, view);
    var breadcrumb = view.breadcrumb
      ? '<nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Chatframe</a><span aria-hidden="true">/</span><span aria-current="page">Shared conversation</span></nav>'
      : '';
    var footer = view.links
      ? 'Made with <a href="/">Chatframe</a> · <a href="/privacy">Privacy</a>'
      : 'Made with Chatframe';

    return '<div class="overview' + styleClass + '" id="sheet">' +
      breadcrumb +
      '<header class="sheet-head">' +
        '<p class="source-badge"><span class="source-dot"></span>' + esc(data.sourceLabel || 'Copied chat') + '</p>' +
        '<div class="sheet-title-row">' +
          '<h1 class="sheet-title"' +
            (view.interactive ? ' contenteditable="true" spellcheck="false" role="textbox" aria-label="Conversation title" data-edit="title"' : '') +
            '>' + esc(title) + '</h1>' +
          (view.interactive ? '<span class="title-hint" aria-hidden="true">Click to edit</span>' : '') +
        '</div>' +
        '<p class="sheet-meta">' + esc(meta.join(' · ')) + '</p>' +
      '</header>' +
      '<div class="sheet-grid">' +
        '<main class="transcript-card">' +
          '<div class="transcript-head"><h2>Conversation</h2><span class="transcript-note">' + esc(transcriptNote) + '</span></div>' +
          filterNote +
          '<section class="chat-body" aria-label="Conversation">' + transcript + '</section>' +
        '</main>' +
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
      '<footer class="sheet-foot">' + footer + '</footer>' +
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
