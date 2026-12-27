/* Chatframe parser
   Turns a copied chat into a small, structured transcript.
   Pure browser/Node JS, no dependencies. */
(function (global) {
  'use strict';

  var ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
  var EMOJI_END = /\s*(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\p{Emoji_Modifier})+\s*$/u;

  var CLOCK_RE = /^\s*(?:(today|yesterday)\s+(?:at\s+)?)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?\s*$/i;
  var DATE_CLOCK_RE = /^\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*([ap]\.?m\.?)?\s*$/i;
  var WA_BRACKET_RE = /^\s*\[(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*([ap]\.?m\.?)?\]\s*([^:]{1,60}):\s?(.*)$/i;
  var WA_BRACKET_ALT_RE = /^\s*\[(\d{1,2}:\d{2}(?::\d{2})?)\s*([ap]\.?m\.?)?,?\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4})\]\s*([^:]{1,60}):\s?(.*)$/i;
  var WA_DASH_RE = /^\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*([ap]\.?m\.?)?\s*[-–—]\s*([^:]{1,60}):\s?(.*)$/i;
  var DISCORD_RE = /^\s*(.{1,60}?)\s+—\s+(?:(today|yesterday)\s+at\s+)?(?:([^—]{1,50}?)\s+at\s+)?(\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?)\s*$/i;
  var DISCORD_DATE_RE = /^\s*(.{1,60}?)\s+—\s+(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*([ap]\.?m\.?)?\s*$/i;
  var GENERIC_TIME_RE = /^\s*\[?(\d{1,2}:\d{2}(?::\d{2})?)\s*([ap]\.?m\.?)?\]?\s*[-–—]?\s*([^:\n]{1,50}?):\s?(.*)$/i;
  var GENERIC_RE = /^\s*([^:\n\[\]]{1,50}?):\s?(.*)$/;

  // A stamp with no "Name:" after it is how WhatsApp writes its own notices.
  var WA_STAMP_RE = /^\s*(?:\[\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\]|\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\s*[-–—])\s*(.+)$/i;
  // Header patterns backtrack across runs of whitespace; very long runs are
  // never meaningful in a chat copy, so cap them before any of them run.
  var LONG_SPACE_RE = /[^\S\n]{33,}/g;
  var LONG_SPACE = '                                ';

  var NOISE_LINES = [
    /^you are using snapchat for web\.?$/i,
    /^thumbnailfavicon$/i,
    /^snapchat$/i
  ];

  var MEDIA_RE = /^(?:<)?(?:media|image|video|audio|sticker|gif|document|contact card|location) omitted(?:>)?$|^<media omitted>$/i;

  var SYSTEM_PATTERNS = [
    { re: /^(.{1,60}?)\s+took a screenshot of (?:the )?chat!?$/i, type: 'screenshot', text: 'took a screenshot of the chat' },
    { re: /^(.{1,60}?)\s+took a screenshot!?$/i, type: 'screenshot', text: 'took a screenshot' },
    { re: /^(.{1,60}?)\s+deleted a chat!?$/i, type: 'delete', text: 'deleted a chat' },
    { re: /^(.{1,60}?)\s+left the chat!?$/i, type: 'leave', text: 'left the chat' },
    { re: /^(.{1,60}?)\s+joined the chat!?$/i, type: 'join', text: 'joined the chat' },
    { re: /^(.{1,60}?)\s+created the group!?$/i, type: 'create', text: 'created the group' },
    { re: /^(.{1,60}?)\s+was added to the group!?$/i, type: 'join', text: 'was added to the group' },
    { re: /^(.{1,60}?)\s+added (.{1,200}?) to the group!?$/i, type: 'add', text: 'added someone to the group' }
  ];

  function normalizeText(value) {
    return String(value || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\t/g, '    ')
      .replace(ZERO_WIDTH, '')
      .replace(LONG_SPACE_RE, LONG_SPACE)
      .replace(/[ \u00A0]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function preprocess(input) {
    var raw = String(input || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(ZERO_WIDTH, '').replace(LONG_SPACE_RE, LONG_SPACE);
    var lines = raw.split('\n').map(function (line) {
      return line.replace(/\s+$/, '');
    });
    return lines.filter(function (line) {
      var trimmed = line.trim();
      if (!trimmed) return true;
      return !NOISE_LINES.some(function (re) { return re.test(trimmed); });
    });
  }

  function indentOf(line) {
    var match = /^ */.exec(line);
    return match ? match[0].length : 0;
  }

  function stripIndent(line, amount) {
    var i = 0;
    while (i < amount && line.charAt(i) === ' ') i++;
    return line.slice(i).replace(/\s+$/, '');
  }

  function isBlank(line) {
    return !line || !line.trim();
  }

  function previousNonEmpty(lines, index) {
    for (var i = index - 1; i >= 0; i--) {
      if (!isBlank(lines[i])) return i;
    }
    return -1;
  }

  function clockInfo(hour, minute, second, suffix) {
    var h = parseInt(hour, 10);
    var m = parseInt(minute, 10);
    var s = second ? parseInt(second, 10) : 0;
    var hasMeridiem = !!suffix;
    var upper = suffix ? suffix.replace(/\./g, '').toUpperCase() : '';
    if (hasMeridiem) {
      var normalized = upper.indexOf('A') === 0 ? 'AM' : 'PM';
      var displayHour = h % 12;
      if (displayHour === 0) displayHour = 12;
      if (normalized === 'AM' && h === 12) h = 0;
      if (normalized === 'PM' && h !== 12) h += 12;
      return {
        hour24: h,
        minute: m,
        second: s,
        meridiem: normalized,
        label: displayHour + ':' + String(m).padStart(2, '0') + ' ' + normalized,
        short: displayHour + ':' + String(m).padStart(2, '0'),
        minutes: h * 60 + m,
        hasMeridiem: true
      };
    }
    return {
      hour24: h,
      minute: m,
      second: s,
      meridiem: '',
      label: String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'),
      short: String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'),
      minutes: h * 60 + m,
      hasMeridiem: false
    };
  }

  function parseClockLine(line) {
    var m = CLOCK_RE.exec(line);
    if (!m) return null;
    var info = clockInfo(m[2], m[3], m[4], m[5]);
    info.dayWord = m[1] ? m[1].toLowerCase() : '';
    return info;
  }

  function parseDateClock(date, time, suffix) {
    var tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
    if (!tm) return null;
    var info = clockInfo(tm[1], tm[2], tm[3], suffix);
    info.date = date;
    info.dayLabel = date;
    return info;
  }

  function cleanName(value) {
    var name = String(value || '').replace(ZERO_WIDTH, '').replace(/^[~‎‏]+/, '').trim();
    var cleaned = name.replace(EMOJI_END, '').trim();
    return cleaned || name;
  }

  function nameKey(value) {
    return cleanName(value)
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[.,!?;:'"()\[\]{}]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isSystemEvent(text) {
    for (var i = 0; i < SYSTEM_PATTERNS.length; i++) {
      var m = SYSTEM_PATTERNS[i].re.exec(text);
      if (m) return { actor: cleanName(m[1]), actionType: SYSTEM_PATTERNS[i].type, actionText: SYSTEM_PATTERNS[i].text };
    }
    return null;
  }

  function isPlausibleName(text, knownNames) {
    var trimmed = String(text || '').trim();
    if (!trimmed || trimmed.length > 60) return false;
    if (parseClockLine(trimmed)) return false;
    if (isSystemEvent(trimmed)) return false;
    if (/^https?:\/\//i.test(trimmed)) return false;
    if (/^[\[\(\{]/.test(trimmed)) return false;
    if (knownNames && knownNames.has(nameKey(trimmed))) return true;
    if (trimmed.split(/\s+/).length > 7) return false;
    if (/[.!?]$/.test(trimmed) && !knownNames) return false;
    return true;
  }

  function extractQuotesAndText(lines, baseIndent, knownNames) {
    var textLines = [];
    var quotes = [];
    var events = [];
    var i = 0;

    while (i < lines.length) {
      var line = lines[i];
      var trimmed = line.trim();
      if (!trimmed) {
        if (textLines.length && textLines[textLines.length - 1] !== '') textLines.push('');
        i++;
        continue;
      }

      var event = isSystemEvent(trimmed);
      if (event) {
        events.push(event);
        i++;
        continue;
      }

      var indent = indentOf(line);
      var relative = indent - baseIndent;
      var nameLine = relative <= 1 && isPlausibleName(trimmed, knownNames);

      if (nameLine) {
        var j = i + 1;
        while (j < lines.length && isBlank(lines[j])) j++;
        if (j < lines.length && indentOf(lines[j]) > indent + 1) {
          var quoteLines = [];
          i++;
          while (i < lines.length) {
            if (isBlank(lines[i])) {
              var k = i + 1;
              while (k < lines.length && isBlank(lines[k])) k++;
              if (k < lines.length && indentOf(lines[k]) > indent + 1) {
                quoteLines.push('');
                i++;
                continue;
              }
              break;
            }
            if (indentOf(lines[i]) > indent + 1) {
              quoteLines.push(lines[i].trim());
              i++;
            } else {
              break;
            }
          }
          var quoteText = normalizeText(quoteLines.join('\n'));
          if (quoteText) {
            quotes.push({
              sender: cleanName(trimmed),
              senderKey: nameKey(trimmed),
              text: quoteText
            });
          }
          continue;
        }
      }

      textLines.push(stripIndent(line, baseIndent));
      i++;
    }

    // Collapse the trailing blank lines left by the copy format.
    while (textLines.length && textLines[0] === '') textLines.shift();
    while (textLines.length && textLines[textLines.length - 1] === '') textLines.pop();

    return {
      text: normalizeText(textLines.join('\n')),
      quotes: quotes,
      events: events
    };
  }

  function extractPreview(text) {
    if (!text) return { text: text, preview: null };
    var lines = text.split('\n');
    var domainRe = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\/\S*)?$/i;
    var domainIndex = -1;
    for (var i = lines.length - 1; i >= 0; i--) {
      if (/^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(lines[i].trim())) {
        domainIndex = i;
        break;
      }
    }
    if (domainIndex < 1) return { text: text, preview: null };
    var titleIndex = domainIndex - 1;
    while (titleIndex >= 0 && !lines[titleIndex].trim()) titleIndex--;
    if (titleIndex < 0) return { text: text, preview: null };
    var title = lines[titleIndex].trim();
    var domainMatch = domainRe.exec(lines[domainIndex].trim());
    if (!domainMatch || title.length > 140 || /[.!?]$/.test(title) === false && title.length < 2) {
      return { text: text, preview: null };
    }
    var domain = domainMatch[1].replace(/^www\./i, '');
    var nextLines = lines.slice();
    nextLines.splice(titleIndex, domainIndex - titleIndex + 1);
    while (nextLines.length && !nextLines[nextLines.length - 1].trim()) nextLines.pop();
    return {
      text: normalizeText(nextLines.join('\n')),
      preview: { title: title.replace(/^thumbnailfavicon\s*/i, ''), domain: domain }
    };
  }

  function parseSnap(lines) {
    var stamps = [];
    var knownNames = new Set(['me']);

    for (var i = 0; i < lines.length; i++) {
      var clock = parseClockLine(lines[i]);
      if (!clock) continue;
      var headerIndex = previousNonEmpty(lines, i);
      if (headerIndex < 0) continue;
      var header = lines[headerIndex].trim();
      if (!isPlausibleName(header, knownNames)) continue;
      if (parseClockLine(header)) continue;
      var headerIndent = indentOf(lines[headerIndex]);
      var stampIndent = indentOf(lines[i]);
      stamps.push({
        headerIndex: headerIndex,
        stampIndex: i,
        header: header,
        clock: clock,
        baseIndent: Math.min(headerIndent, stampIndent)
      });
      knownNames.add(nameKey(header));
    }

    if (!stamps.length) return { messages: [], warnings: ['No timestamped messages were found.'] };

    var blocks = [];
    for (var s = 0; s < stamps.length; s++) {
      var stamp = stamps[s];
      var prevStamp = s > 0 ? stamps[s - 1] : null;
      if (prevStamp && stamp.headerIndex <= prevStamp.stampIndex) continue;
      blocks.push(stamp);
    }
    if (!blocks.length) return { messages: [], warnings: ['No timestamped messages were found.'] };

    var messages = [];
    var warnings = [];

    // Lines before the first speaker label are real messages too, but the copy
    // lost their headers. Keep them, clearly marked, rather than inventing a name.
    var leadingEnd = blocks[0].headerIndex;
    var leadingLines = lines.slice(0, leadingEnd);
    var leadingText = [];
    var leadingEvents = [];
    leadingLines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed) {
        if (leadingText.length) leadingText.push('');
        return;
      }
      var event = isSystemEvent(trimmed);
      if (event) leadingEvents.push(event);
      else leadingText.push(trimmed);
    });
    var contextText = normalizeText(leadingText.join('\n'));
    if (contextText) {
      messages.push({ type: 'context', text: contextText });
      warnings.push('Some lines at the start had no speaker label; they are shown as an earlier, unattributed excerpt.');
    }
    leadingEvents.forEach(function (event) {
      messages.push({ type: 'system', actorRaw: event.actor, actionType: event.actionType, actionText: event.actionText });
    });

    for (var b = 0; b < blocks.length; b++) {
      var block = blocks[b];
      var end = b + 1 < blocks.length ? blocks[b + 1].headerIndex : lines.length;
      var body = lines.slice(block.stampIndex + 1, end);

      // A final speaker name with no timestamp is an incomplete header in the copy.
      if (b === blocks.length - 1) {
        var last = body.length - 1;
        while (last >= 0 && isBlank(body[last])) last--;
        if (last > 0 && knownNames.has(nameKey(body[last].trim()))) {
          body = body.slice(0, last);
          warnings.push('The last line was an incomplete message header and was left out.');
        }
      }

      var parsed = extractQuotesAndText(body, block.baseIndent, knownNames);
      var previewResult = extractPreview(parsed.text);

      // A timestamped block with no text is usually a photo, sticker or other
      // attachment that the copy didn't include. Keep the gap visible.
      messages.push({
        type: 'message',
        senderRaw: block.header,
        senderKey: nameKey(block.header),
        time: block.clock.label,
        timeShort: block.clock.short,
        minutes: block.clock.minutes,
        hasMeridiem: block.clock.hasMeridiem,
        date: block.clock.dayWord || '',
        dayLabel: splitDateLabel(block.clock.dayWord || ''),
        text: previewResult.text,
        quotes: parsed.quotes,
        preview: previewResult.preview,
        attachment: !previewResult.text && !parsed.quotes.length && !previewResult.preview
      });

      parsed.events.forEach(function (event) {
        messages.push({ type: 'system', actorRaw: event.actor, actionType: event.actionType, actionText: event.actionText });
      });
    }

    return { messages: messages, warnings: warnings, source: 'snapchat' };
  }

  function parseWhatsAppMessage(line) {
    var m = WA_BRACKET_RE.exec(line);
    if (m) return { date: m[1], time: m[2], suffix: m[3], sender: m[4], text: m[5] };
    m = WA_BRACKET_ALT_RE.exec(line);
    if (m) return { date: m[3], time: m[1], suffix: m[2], sender: m[4], text: m[5] };
    m = WA_DASH_RE.exec(line);
    if (m) return { date: m[1], time: m[2], suffix: m[3], sender: m[4], text: m[5] };
    return null;
  }

  function whatsAppSystem(line) {
    if (/^\s*messages and calls are end-to-end encrypted/i.test(line)) return 'Messages and calls are end-to-end encrypted.';
    var m = WA_STAMP_RE.exec(line);
    return m ? m[1].trim() : '';
  }

  // Collect continuation lines and join once, so long messages stay linear.
  function joinBodies(messages) {
    messages.forEach(function (message) {
      if (!message.lines) return;
      message.text = normalizeText(message.lines.join('\n'));
      delete message.lines;
    });
    return messages;
  }

  function parseWhatsApp(lines) {
    var messages = [];
    var warnings = [];
    var current = null;

    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed) {
        if (current) current.lines.push('');
        return;
      }
      var parsed = parseWhatsAppMessage(line);
      if (parsed) {
        var clock = parseDateClock(parsed.date, parsed.time, parsed.suffix);
        if (!clock) return;
        var text = (parsed.text || '').trim();
        var attachment = MEDIA_RE.test(text);
        if (attachment) text = '';
        current = {
          type: 'message',
          senderRaw: decodedSender(parsed.sender),
          senderKey: nameKey(decodedSender(parsed.sender)),
          time: clock.label,
          timeShort: clock.short,
          minutes: clock.minutes,
          hasMeridiem: clock.hasMeridiem,
          date: parsed.date,
          dayLabel: parsed.date,
          lines: [text],
          quotes: [],
          preview: null,
          attachment: attachment
        };
        messages.push(current);
        return;
      }
      var system = whatsAppSystem(line);
      if (system) {
        messages.push({ type: 'system', actorRaw: '', actionType: 'info', actionText: system });
        current = null;
        return;
      }
      if (current) {
        if (MEDIA_RE.test(trimmed)) current.attachment = true;
        else current.lines.push(trimmed);
      }
    });

    return { messages: joinBodies(messages), warnings: warnings, source: 'whatsapp' };
  }

  function decodedSender(value) {
    return cleanName(String(value || '').replace(/^~+/, '').trim());
  }

  function parseDiscord(lines) {
    var messages = [];
    var current = null;
    var warnings = [];

    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed) return;
      var m = DISCORD_RE.exec(line);
      var clock = null;
      var sender = null;
      var dayLabel = '';
      if (m) {
        sender = cleanName(m[1]);
        clock = parseClockLine((m[2] ? m[2] + ' ' : '') + m[4]);
        if (clock) dayLabel = m[2] ? (m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase()) : '';
      } else {
        m = DISCORD_DATE_RE.exec(line);
        if (m) {
          sender = cleanName(m[1]);
          clock = parseDateClock(m[2], m[3], m[4]);
          dayLabel = m[2];
        }
      }
      if (m && clock) {
        current = {
          type: 'message',
          senderRaw: sender,
          senderKey: nameKey(sender),
          time: clock.label,
          timeShort: clock.short,
          minutes: clock.minutes,
          hasMeridiem: clock.hasMeridiem,
          date: dayLabel,
          dayLabel: dayLabel,
          lines: [],
          quotes: [],
          preview: null,
          attachment: false
        };
        messages.push(current);
        return;
      }
      if (current) {
        current.lines.push(line.indexOf('> ') === 0 ? line.slice(2) : line);
      } else if (!warnings.length) {
        warnings.push('Some text before the first Discord message header was skipped.');
      }
    });

    return { messages: joinBodies(messages), warnings: warnings, source: 'discord' };
  }

  function parseGeneric(lines) {
    var messages = [];
    var current = null;
    var warnings = [];

    lines.forEach(function (line) {
      var trimmed = line.trim();
      if (!trimmed) return;
      var m = GENERIC_TIME_RE.exec(trimmed);
      var sender = '';
      var text = '';
      var clock = null;
      if (m) {
        sender = cleanName(m[3]);
        text = m[4] || '';
        clock = clockInfo(m[1].split(':')[0], m[1].split(':')[1], m[1].split(':')[2], m[2]);
      } else {
        m = GENERIC_RE.exec(trimmed);
        if (m) {
          sender = cleanName(m[1]);
          text = m[2] || '';
        }
      }
      if (m && sender && !/^https?$/i.test(sender) && sender.length < 45) {
        current = {
          type: 'message',
          senderRaw: sender,
          senderKey: nameKey(sender),
          time: clock ? clock.label : '',
          timeShort: clock ? clock.short : '',
          minutes: clock ? clock.minutes : null,
          hasMeridiem: clock ? clock.hasMeridiem : false,
          date: '',
          dayLabel: '',
          lines: [text.trim()],
          quotes: [],
          preview: null,
          attachment: false
        };
        messages.push(current);
      } else if (current) {
        current.lines.push(trimmed);
      }
    });

    return { messages: joinBodies(messages), warnings: warnings, source: 'generic' };
  }

  function detectFormat(input) {
    var lines = preprocess(input);
    var wa = 0;
    var discord = 0;
    var snap = 0;
    var generic = 0;
    var names = new Set(['me']);

    for (var i = 0; i < lines.length; i++) {
      var trimmed = lines[i].trim();
      if (!trimmed) continue;
      if (parseWhatsAppMessage(lines[i])) {
        wa++;
        continue;
      }
      if (DISCORD_RE.test(lines[i]) || DISCORD_DATE_RE.test(lines[i])) {
        discord++;
        continue;
      }
      if (parseClockLine(lines[i])) {
        var prev = previousNonEmpty(lines, i);
        if (prev >= 0 && isPlausibleName(lines[prev].trim(), names)) {
          snap++;
          names.add(nameKey(lines[prev].trim()));
        }
        continue;
      }
      if (GENERIC_TIME_RE.test(trimmed) || GENERIC_RE.test(trimmed)) generic++;
    }

    var format = 'snapchat';
    var label = 'Snapchat';
    if (wa >= 2 && wa >= discord && wa >= snap) {
      format = 'whatsapp';
      label = 'WhatsApp';
    } else if (discord >= 2 && discord > wa && discord > snap) {
      format = 'discord';
      label = 'Discord';
    } else if (snap >= 2) {
      format = 'snapchat';
      label = 'Snapchat';
    } else if (generic >= 3) {
      format = 'generic';
      label = 'Name: message';
    } else {
      format = 'snapchat';
      label = 'Unknown';
    }

    var score = Math.max(wa, discord, snap, generic);
    return {
      format: format,
      label: label,
      score: score,
      counts: { whatsapp: wa, discord: discord, snapchat: snap, generic: generic }
    };
  }

  function splitDateLabel(value) {
    if (!value) return '';
    if (/^(today|yesterday)$/i.test(value)) return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
    return value;
  }

  function partOfDay(hour) {
    if (hour == null) return '';
    if (hour >= 5 && hour < 12) return 'Morning';
    if (hour >= 12 && hour < 17) return 'Afternoon';
    if (hour >= 17 && hour < 23) return 'Evening';
    return 'Night';
  }

  function formatRange(start, end) {
    if (!start || !end) return '';
    if (start.hasMeridiem && end.hasMeridiem && start.meridiem === end.meridiem) {
      return start.short + '–' + end.short + ' ' + end.meridiem;
    }
    return start.label + '–' + end.label;
  }

  function isAliasVariant(a, b) {
    var x = nameKey(a);
    var y = nameKey(b);
    if (!x || !y || x === y) return false;
    if (x.length < 3 || y.length < 3) return false;
    var short = x.length <= y.length ? x : y;
    var long = x.length <= y.length ? y : x;
    var longRaw = x.length <= y.length ? b : a;
    var extra = '';
    if (long.indexOf(short + ' ') === 0) extra = long.slice(short.length + 1);
    else if (long.slice(-(short.length + 1)) === ' ' + short) extra = long.slice(0, long.length - short.length - 1);
    else return false;
    if (extra.length > 3 || !/^[a-z0-9.]+$/i.test(extra)) return false;
    // The extra token must look like a status/workspace marker ("W", "WS",
    // "HQ."), not an ordinary word such as "The" in "The Alex".
    var marker = String(longRaw || '').split(/\s+/).filter(function (token) {
      return nameKey(token) === extra;
    })[0];
    return !!marker && /^[A-Z0-9.]{1,3}$/.test(marker);
  }

  function mergeAliasSenders(messages) {
    var counts = new Map();
    var raws = new Map();
    var collect = function (raw) {
      var key = nameKey(raw);
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!raws.has(key)) raws.set(key, cleanName(raw));
    };

    messages.forEach(function (message) {
      if (message.type === 'message' && message.senderRaw) collect(message.senderRaw);
      (message.quotes || []).forEach(function (quote) {
        if (quote.sender) collect(quote.sender);
      });
      if (message.type === 'system' && message.actorRaw) collect(message.actorRaw);
    });

    var keys = Array.from(counts.keys());
    // Alias matching compares every pair of names; a real chat never has this many.
    if (keys.length > 200) return;
    var groups = [];
    keys.forEach(function (key) {
      var group = groups.find(function (candidate) {
        return candidate.keys.some(function (existing) { return isAliasVariant(raws.get(existing), raws.get(key)); });
      });
      if (group) group.keys.push(key);
      else groups.push({ keys: [key] });
    });

    var remap = new Map();
    groups.forEach(function (group) {
      if (group.keys.length < 2) return;
      group.keys.sort(function (a, b) {
        var lenA = raws.get(a).length;
        var lenB = raws.get(b).length;
        if (lenA !== lenB) return lenA - lenB;
        var countA = counts.get(a) || 0;
        var countB = counts.get(b) || 0;
        if (countA !== countB) return countB - countA;
        return a.localeCompare(b);
      });
      var canonical = group.keys[0];
      group.keys.forEach(function (key) {
        remap.set(key, { key: canonical, raw: raws.get(canonical) });
      });
    });

    if (!remap.size) return;

    var apply = function (target, rawField, keyField) {
      var replacement = remap.get(nameKey(target[rawField] || ''));
      if (!replacement) return;
      target[rawField] = replacement.raw;
      target[keyField] = replacement.key;
    };

    messages.forEach(function (message) {
      if (message.type === 'message') apply(message, 'senderRaw', 'senderKey');
      (message.quotes || []).forEach(function (quote) {
        apply(quote, 'sender', 'senderKey');
      });
      if (message.type === 'system' && message.actorRaw) {
        var replacement = remap.get(nameKey(message.actorRaw));
        if (replacement) message.actorRaw = replacement.raw;
      }
    });
  }

  function finalize(result, options) {
    var messages = result.messages || [];
    mergeAliasSenders(messages);
    messages.forEach(function (message, index) {
      message.id = 'm' + (index + 1);
    });

    var participantMap = new Map();
    messages.forEach(function (message) {
      if (message.type !== 'message') return;
      var key = message.senderKey || nameKey(message.senderRaw);
      if (!key) return;
      if (!participantMap.has(key)) {
        participantMap.set(key, {
          key: key,
          raw: message.senderRaw,
          name: cleanName(message.senderRaw),
          count: 0,
          isMe: key === 'me'
        });
      }
      participantMap.get(key).count++;
    });

    var participants = Array.from(participantMap.values());
    participants.forEach(function (participant, index) {
      participant.colorIndex = index;
    });

    var timed = messages.filter(function (message) {
      return message.type === 'message' && typeof message.minutes === 'number';
    });
    var startClock = null;
    var endClock = null;
    if (timed.length) {
      var first = timed[0];
      var last = timed[timed.length - 1];
      startClock = {
        short: first.timeShort,
        label: first.time,
        meridiem: first.hasMeridiem ? (first.time.split(' ').pop() || '') : '',
        hasMeridiem: !!first.hasMeridiem
      };
      endClock = {
        short: last.timeShort,
        label: last.time,
        meridiem: last.hasMeridiem ? (last.time.split(' ').pop() || '') : '',
        hasMeridiem: !!last.hasMeridiem
      };
    }

    var durationMinutes = null;
    if (timed.length >= 2) {
      durationMinutes = timed[timed.length - 1].minutes - timed[0].minutes;
      if (durationMinutes < 0) durationMinutes += 24 * 60;
    }

    var messageCount = messages.filter(function (message) { return message.type === 'message'; }).length;
    var contextCount = messages.filter(function (message) { return message.type === 'context'; }).length;
    var totalMessageCount = messageCount + contextCount;
    var wordCount = 0;
    var quoteCount = 0;
    var attachmentCount = 0;
    var dayLabels = new Set();
    messages.forEach(function (message) {
      if (message.type !== 'message' && message.type !== 'context') return;
      if (message.text) {
        wordCount += message.text.split(/\s+/).filter(Boolean).length;
      }
      if (message.type !== 'message') return;
      quoteCount += (message.quotes || []).length;
      if (message.attachment) attachmentCount++;
      if (message.dayLabel) dayLabels.add(splitDateLabel(message.dayLabel));
    });

    // A conversation that spans more than one day cannot be measured with
    // clock-only timestamps; showing 30+ hours would be wrong.
    if (dayLabels.size > 1) durationMinutes = null;

    var firstHour = timed.length ? Math.floor(timed[0].minutes / 60) : null;
    var startLabel = startClock ? startClock.label : '';
    var endLabel = endClock ? endClock.label : '';
    var rangeLabel = formatRange(startClock, endClock);

    var durationLabel = '';
    if (durationMinutes != null) {
      if (durationMinutes <= 0) durationLabel = '< 1 min';
      else if (durationMinutes < 60) durationLabel = durationMinutes + ' min';
      else {
        var hours = Math.floor(durationMinutes / 60);
        var mins = durationMinutes % 60;
        durationLabel = hours + ' hr' + (mins ? ' ' + mins + ' min' : '');
      }
    }

    var screenshotCount = messages.filter(function (message) {
      return message.type === 'system' && message.actionType === 'screenshot';
    }).length;

    var source = result.source || 'snapchat';
    var sourceLabels = {
      snapchat: 'Snapchat',
      whatsapp: 'WhatsApp',
      discord: 'Discord',
      slack: 'Slack',
      imessage: 'iMessage',
      telegram: 'Telegram',
      instagram: 'Instagram',
      generic: 'Copied chat',
      other: 'Copied chat'
    };

    return {
      source: source,
      sourceLabel: sourceLabels[source] || 'Copied chat',
      detected: result.detected,
      messages: messages,
      participants: participants,
      warnings: result.warnings || [],
      stats: {
        participantCount: participants.length,
        messageCount: messageCount,
        contextCount: contextCount,
        totalMessageCount: totalMessageCount,
        wordCount: wordCount,
        quoteCount: quoteCount,
        attachmentCount: attachmentCount,
        screenshotCount: screenshotCount,
        durationMinutes: durationMinutes,
        durationLabel: durationLabel,
        startLabel: startLabel,
        endLabel: endLabel,
        rangeLabel: rangeLabel,
        partOfDay: partOfDay(firstHour),
        dayLabels: Array.from(dayLabels),
        readMinutes: Math.max(1, Math.round(wordCount / 220))
      }
    };
  }

  function parse(input, options) {
    options = options || {};
    var lines = preprocess(input);
    var detected = detectFormat(input);
    var format = options.format && options.format !== 'auto' ? options.format : detected.format;

    var result;
    if (format === 'whatsapp') result = parseWhatsApp(lines);
    else if (format === 'discord') result = parseDiscord(lines);
    else if (format === 'generic') result = parseGeneric(lines);
    else result = parseSnap(lines);

    if ((!result.messages || !result.messages.filter(function (m) { return m.type === 'message'; }).length) && detected.format !== format) {
      if (detected.format === 'whatsapp') result = parseWhatsApp(lines);
      else if (detected.format === 'discord') result = parseDiscord(lines);
      else if (detected.format === 'generic') result = parseGeneric(lines);
      else result = parseSnap(lines);
    }

    result.detected = detected;
    result.format = result.source || format;
    var finalized = finalize(result, options);

    if (!finalized.stats.totalMessageCount) {
      finalized.error = 'No messages could be read. Check the format, or paste a little more of the conversation.';
    }
    return finalized;
  }

  function parseFlexibleClock(value) {
    if (value == null) return null;
    var text = String(value).trim();
    if (!text) return null;
    var match = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?/i.exec(text);
    if (!match) return null;
    return clockInfo(match[1], match[2], match[3], match[4]);
  }

  function normalizeDateLabel(value) {
    var text = String(value || '').trim();
    if (!text) return '';
    var iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (iso) {
      var year = parseInt(iso[1], 10);
      var month = parseInt(iso[2], 10) - 1;
      var day = parseInt(iso[3], 10);
      var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      if (month >= 0 && month < 12) return day + ' ' + months[month] + ' ' + year;
    }
    return text;
  }

  function normalizeStructured(payload, options) {
    options = options || {};
    var source = String((payload && payload.source) || 'other').toLowerCase();
    var allowedSources = ['snapchat', 'whatsapp', 'discord', 'slack', 'imessage', 'telegram', 'instagram', 'other', 'generic'];
    if (allowedSources.indexOf(source) === -1) source = 'other';

    var result = { source: source, messages: [], warnings: [] };
    var list = payload && Array.isArray(payload.messages) ? payload.messages : [];

    list.slice(0, 2500).forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var type = String(item.type || 'message').toLowerCase();
      var text = normalizeText(item.text || item.message || '');

      if (type === 'system') {
        if (!text) return;
        var actor = cleanName(String(item.sender || item.actor || '').trim());
        var actorRaw = actor && text.toLowerCase().indexOf(actor.toLowerCase()) !== 0 ? actor : '';
        result.messages.push({
          type: 'system',
          actorRaw: actorRaw,
          actionType: String(item.actionType || 'info'),
          actionText: text
        });
        return;
      }

      if (type === 'context') {
        if (text) result.messages.push({ type: 'context', text: text });
        return;
      }

      var sender = cleanName(String(item.sender || item.author || item.name || '').trim());
      if (!sender) {
        if (text) result.messages.push({ type: 'context', text: text });
        return;
      }

      var clock = parseFlexibleClock(item.time || item.timestamp || '');
      var date = normalizeDateLabel(item.date || item.day || '');
      var quotes = [];
      var reply = item.reply || item.replyTo || null;

      if (reply) {
        if (typeof reply === 'string') {
          quotes.push({ sender: 'Unknown', senderKey: 'unknown', text: normalizeText(reply) });
        } else if (typeof reply === 'object' && (reply.text || reply.message)) {
          var replyName = cleanName(String(reply.sender || reply.author || '').trim()) || 'Unknown';
          quotes.push({
            sender: replyName,
            senderKey: nameKey(replyName),
            text: normalizeText(reply.text || reply.message)
          });
        }
      }

      if (Array.isArray(item.quotes)) {
        item.quotes.slice(0, 5).forEach(function (quote) {
          if (!quote) return;
          if (typeof quote === 'string') {
            quotes.push({ sender: 'Unknown', senderKey: 'unknown', text: normalizeText(quote) });
          } else if (quote.text || quote.message) {
            var quoteName = cleanName(String(quote.sender || quote.author || '').trim()) || 'Unknown';
            quotes.push({
              sender: quoteName,
              senderKey: nameKey(quoteName),
              text: normalizeText(quote.text || quote.message)
            });
          }
        });
      }

      var attachment = !!(item.attachment || type === 'attachment' || type === 'media');
      if (!text && !quotes.length && !attachment) return;

      result.messages.push({
        type: 'message',
        senderRaw: sender,
        senderKey: nameKey(sender),
        time: clock ? clock.label : String(item.time || item.timestamp || '').trim(),
        timeShort: clock ? clock.short : '',
        minutes: clock ? clock.minutes : null,
        hasMeridiem: clock ? clock.hasMeridiem : false,
        date: date,
        dayLabel: date,
        text: text,
        quotes: quotes,
        preview: null,
        attachment: attachment
      });
    });

    if (!result.messages.length) {
      result.error = 'No readable messages were returned.';
    }
    result.detected = { format: source, label: source, score: list.length };
    return finalize(result, options);
  }

  function rebuild(data, options) {
    return finalize({
      source: data.source,
      messages: data.messages,
      warnings: data.warnings || [],
      detected: data.detected
    }, options || {});
  }

  global.ChatParser = {
    parse: parse,
    normalizeStructured: normalizeStructured,
    rebuild: rebuild,
    detect: detectFormat,
    cleanName: cleanName,
    nameKey: nameKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
