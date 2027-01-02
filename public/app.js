/* Chatframe app: paste, read, filter, share. */
(function () {
  'use strict';

  var $ = function (selector) { return document.querySelector(selector); };
  var $$ = function (selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); };

  var SETTINGS_KEY = 'chatframe.settings.v1';
  var LEFTOVERS_KEY = 'chatframe.leftovers.v1';
  var SESSION_KEY = 'chatframe.session.v3';
  var PBKDF2_ITERATIONS = 600000;
  var AI_TIMEOUT_MS = 65000;
  var AI_MAX_CHARS = 60000;
  var MAX_RAW_CHARS = 200000;
  var PREVIEW_MESSAGES = 60;
  var EXAMPLE = [
    '[14/03/2026, 18:02] Sam: who has the tent',
    '[14/03/2026, 18:03] Priya: I thought you had it??',
    '[14/03/2026, 18:03] Priya: you took it home after the lake',
    '[14/03/2026, 18:05] Sam: oh no',
    '[14/03/2026, 18:05] Jonas: it\'s in my garage. it has been in my garage since August',
    '[14/03/2026, 18:06] Sam: Jonas you legend',
    '[14/03/2026, 18:07] Jonas: the poles are NOT in my garage',
    '[14/03/2026, 18:09] Priya: found some under my bed, are these poles',
    '[14/03/2026, 18:12] Sam: those are curtain rails',
    '[14/03/2026, 18:12] Jonas: bring them anyway'
  ].join('\n');

  var state = {
    view: 'import',
    data: null,
    title: '',
    summary: '',
    meName: 'You',
    meKey: '',
    theme: 'light',
    style: 'bubbles',
    showAvatars: true,
    useAI: false,
    filter: '',
    query: '',
    server: { ai: null, shares: null },
    abort: null,
    chat: 0,
    summarising: false,
    sharing: '',
    shareMode: 'link',
    lastShare: null,
    manage: null
  };

  var els = {};
  var sessionTimer, toastTimer, detectTimer, renderTimer, searchTimer;
  var previewed = '';

  /* ------------------------------------------------------------
     Storage
     ------------------------------------------------------------ */

  function readJSON(store, key) {
    try {
      return JSON.parse(window[store].getItem(key));
    } catch (error) {
      return null;
    }
  }

  function writeStored(store, key, value) {
    try {
      if (value === null) window[store].removeItem(key);
      else window[store].setItem(key, JSON.stringify(value));
    } catch (error) { /* private mode or quota */ }
  }

  function loadSettings() {
    var s = readJSON('localStorage', SETTINGS_KEY) || {};
    state.theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    // Reset v2 transcript-reader defaults back to bubbles + avatars.
    state.style = s.v === 3 && s.style === 'feed' ? 'feed' : 'bubbles';
    state.showAvatars = s.v === 3 ? s.avatars !== false : true;
    state.useAI = s.useAI === true;
    state.meName = typeof s.meName === 'string' && s.meName.trim() ? s.meName.trim() : 'You';
  }

  function saveSettings() {
    writeStored('localStorage', SETTINGS_KEY, {
      v: 3,
      theme: state.theme,
      style: state.style,
      avatars: state.showAvatars,
      useAI: state.useAI,
      meName: state.meName
    });
  }

  function saveSession() {
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(saveSessionNow, 300);
  }

  function saveSessionNow() {
    clearTimeout(sessionTimer);
    if (!state.data) return;
    writeStored('sessionStorage', SESSION_KEY, {
      version: 1,
      data: state.data,
      title: state.title,
      summary: state.summary,
      meName: state.meName,
      meKey: state.meKey,
      lastShare: state.lastShare
    });
  }

  function restoreSession() {
    var s = readJSON('sessionStorage', SESSION_KEY);
    if (!s || s.version !== 1 || !s.data || !Array.isArray(s.data.messages) || !s.data.messages.length) return false;
    try {
      state.data = ChatParser.rebuild(s.data, { meName: s.meName || state.meName });
    } catch (error) {
      return false;
    }
    state.title = String(s.title || '').trim() || 'Conversation';
    state.summary = String(s.summary || '');
    state.meName = String(s.meName || state.meName);
    state.meKey = String(s.meKey || '');
    state.lastShare = s.lastShare && s.lastShare.id && s.lastShare.token && /^https?:\/\//i.test(s.lastShare.url) ? s.lastShare : null;
    return true;
  }

  /* ------------------------------------------------------------
     UI helpers
     ------------------------------------------------------------ */

  function setIcon(el, name) {
    var size = Number(el.getAttribute('data-icon-size')) || 16;
    el.setAttribute('data-icon', name);
    el.innerHTML = ChatRenderer.icon(name, size);
  }

  function toast(message, isError) {
    clearTimeout(toastTimer);
    els.toast.textContent = message;
    els.toast.classList.toggle('is-error', !!isError);
    els.toast.classList.add('is-visible');
    toastTimer = setTimeout(function () { els.toast.classList.remove('is-visible'); }, Math.max(2800, message.length * 60));
  }

  function count(value, word) {
    return new Intl.NumberFormat('en-US').format(value) + ' ' + word + (value === 1 ? '' : 's');
  }

  /* The button itself confirms the copy. The toast is for screen readers and for eyes elsewhere. */
  function copyText(text, done, field, button) {
    var fail = function () {
      if (field) { field.focus(); field.select(); }
      toast('Copying is blocked here. Select the text and copy it.', true);
    };
    if (!navigator.clipboard) return fail();
    navigator.clipboard.writeText(text).then(function () {
      toast(done);
      if (!button || button.classList.contains('is-done')) return;
      var label = button.textContent;
      button.classList.add('is-done');
      button.textContent = 'Copied';
      setTimeout(function () {
        button.classList.remove('is-done');
        button.textContent = label;
      }, 1600);
    }, fail);
  }

  async function requestJSON(url, options, failure) {
    var response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    var data = null;
    try { data = await response.json(); } catch (error) { /* non-JSON */ }
    if (!response.ok || !data) {
      throw Object.assign(new Error((data && data.error) || failure), { status: response.status });
    }
    return data;
  }

  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* Animate from the current page to whatever update() leaves behind. Browsers
     without view transitions, and people who prefer less motion, just get the update. */
  function transition(kind, update) {
    if (!document.startViewTransition || calm.matches || document.hidden) {
      update();
      return null;
    }
    var root = document.documentElement;
    root.setAttribute('data-vt', kind);
    var running = document.startViewTransition(update);
    transition.latest = running;
    running.ready.catch(function () { /* skipped: the update still ran */ });
    running.finished.finally(function () {
      if (transition.latest === running) root.removeAttribute('data-vt');
    });
    return running;
  }

  /* The new theme spreads out from the button that asked for it. */
  function switchTheme(button, update) {
    var box = button.getBoundingClientRect();
    var x = box.left + box.width / 2;
    var y = box.top + box.height / 2;
    var radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    var running = transition('theme', update);
    if (running) running.ready.then(function () {
      document.documentElement.animate(
        { clipPath: ['circle(0 at ' + x + 'px ' + y + 'px)', 'circle(' + radius + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 550, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' }
      );
    }, function () { /* skipped */ });
  }

  /* Let the first screenful of messages arrive one by one. The rest are just there,
     because animating thousands of messages nobody can see makes long chats stutter. */
  function enter(container) {
    var items = Array.prototype.slice.call(container.children, 0, 14);
    items.forEach(function (item, index) {
      item.style.setProperty('--i', index);
      item.classList.add('is-entering');
    });
    setTimeout(function () {
      items.forEach(function (item) { item.classList.remove('is-entering'); });
    }, 1700);
  }

  /* A dialog glides to its new height instead of jumping when its contents change. */
  function resize(card, update) {
    if (calm.matches || !card.offsetHeight) return update();
    var from = card.offsetHeight;
    card.classList.add('is-resizing');
    update();
    var to = card.offsetHeight;
    var done = function () { card.classList.remove('is-resizing'); };
    if (from === to) return done();
    card.animate({ height: [from + 'px', to + 'px'] }, { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' }).finished.then(done, done);
  }

  /* Placeholder bars, one line of text tall. */
  function bones(widths) {
    return widths.map(function (width) { return '<span class="bone-line"><i class="bone" style="width:' + width + '"></i></span>'; }).join('');
  }

  /* Empty bubbles: shimmering while the AI reads, still when there is nothing to show. */
  function ghostChat() {
    return '<div aria-hidden="true">' + [[1, 190], [0, 170, 230], [1, 110], [0, 290], [1, 220, 150], [0, 200]].map(function (row, index) {
      return '<div class="group is-entering' + (row[0] ? ' me' : '') + '" style="--i:' + index + '"><span class="avatar"></span><div class="col">' +
        row.slice(1).map(function (width) { return '<div class="bubble ghost" style="width:' + width + 'px"></div>'; }).join('') + '</div></div>';
    }).join('') + '</div>';
  }

  function openDoc() {
    holdStory();
    transition('open', function () {
      renderDoc({ fresh: true });
      els.main.focus({ preventScroll: true });
    });
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0d0f15' : '#f6f7fb');
    setIcon(els.themeBtn.firstElementChild, state.theme === 'dark' ? 'sun' : 'moon');
    els.themeBtn.setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  /* ------------------------------------------------------------
     Chat view
     ------------------------------------------------------------ */

  function viewOptions(extra) {
    return Object.assign({
      title: state.title,
      summary: state.summary,
      meName: state.meName,
      meKey: state.meKey,
      style: state.style,
      avatars: state.showAvatars,
      filter: state.filter,
      query: state.query,
      interactive: true,
      aiAvailable: state.server.ai === true,
      links: true
    }, extra);
  }

  function renderDoc(options) {
    state.view = 'doc';
    els.importView.hidden = true;
    els.importView.classList.remove('is-first');
    els.docView.hidden = false;
    els.docActions.hidden = false;
    var fresh = options && options.fresh;
    var scroller = $('#chat-scroll');
    var top = scroller && !fresh ? scroller.scrollTop : 0;
    els.docView.innerHTML = ChatRenderer.renderSheet(state.data, viewOptions());
    /* Long chats skip drawing what is off screen. Short ones get messages that rise in as you scroll. */
    $('#turns').classList.add(state.data.messages.length > 300 ? 'is-long' : 'is-live');
    $('#turns').toggleAttribute('data-searched', !!state.query.trim());
    $('#chat-scroll').scrollTop = top;
    syncSummary();
    document.title = (state.title || 'Conversation') + ' — Chatframe';
    if (fresh) {
      enter($('#turns'));
      window.scrollTo(0, 0);
    }
  }

  /* Update only the chat body and filter notice so #search keeps focus. */
  function updateChatFilter() {
    var options = viewOptions();
    var turns = $('#turns');
    if (turns) {
      var next = document.createElement('template');
      next.innerHTML = ChatRenderer.renderTurns(state.data, options);
      var now = turns.children;
      var later = next.content.children;
      /* Picking a person only dims the others, so keep the same messages and let them fade. */
      if (!state.query.trim() && !turns.hasAttribute('data-searched') && now.length === later.length) {
        for (var i = 0; i < now.length; i++) now[i].className = later[i].className;
      } else {
        turns.replaceChildren(next.content);
        $('#chat-scroll').scrollTop = 0;
      }
      turns.toggleAttribute('data-searched', !!state.query.trim());
    }
    var ctx = ChatRenderer.buildContext(state.data, options);
    var note = $('#filter-note');
    if (note) {
      var wasHidden = note.hidden;
      note.outerHTML = ChatRenderer.renderFilterNote(state.data, ctx, options);
      $('#filter-note').classList.toggle('is-new', wasHidden);
    }
    $$('.person[data-filter]').forEach(function (button) {
      var active = button.getAttribute('data-filter') === state.filter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function clearFilters() {
    clearTimeout(searchTimer);
    state.filter = '';
    state.query = '';
    var search = $('#search');
    if (search) search.value = '';
    updateChatFilter();
  }

  function rebuild() {
    state.data = ChatParser.rebuild(state.data, { meName: state.meName });
    if (!state.data.participants.some(function (p) { return p.key === state.meKey; })) state.meKey = inferMeKey(state.data, state.meName);
  }

  function assignContext(idList, key) {
    var participant = state.data.participants.filter(function (p) { return p.key === key; })[0];
    if (!participant) return;
    var wanted = idList.split(',');
    state.data.messages.forEach(function (message) {
      if (message.type !== 'context' || wanted.indexOf(message.id) === -1) return;
      Object.assign(message, {
        type: 'message', senderRaw: participant.raw || participant.name, senderKey: participant.key,
        time: '', timeShort: '', minutes: null, hasMeridiem: false, date: '', dayLabel: '',
        quotes: [], preview: null, attachment: false
      });
    });
    rebuild();
    saveSession();
    renderDoc();
  }

  function bindDocEvents() {
    els.docView.addEventListener('click', function (event) {
      var person = event.target.closest('.person[data-filter]');
      if (person) {
        var key = person.getAttribute('data-filter');
        state.filter = state.filter === key ? '' : key;
        updateChatFilter();
      } else if (event.target.closest('[data-clear-filters]')) {
        clearFilters();
      } else if (event.target.closest('#ai-summary-btn')) {
        summarise();
      }
    });

    els.docView.addEventListener('change', function (event) {
      if (event.target.id === 'you-select') {
        state.meKey = event.target.value;
        saveSession();
        transition('style', renderDoc);
      } else if (event.target.hasAttribute('data-assign')) {
        assignContext(event.target.getAttribute('data-assign'), event.target.value);
      }
    });

    els.docView.addEventListener('input', function (event) {
      if (event.target.id === 'search') {
        state.query = event.target.value;
        clearTimeout(searchTimer);
        if (state.data.messages.length > 800) searchTimer = setTimeout(updateChatFilter, 140);
        else updateChatFilter();
        return;
      }
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (editable.getAttribute('data-edit') === 'title') {
        state.title = editable.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Conversation';
        document.title = state.title + ' — Chatframe';
      } else {
        state.summary = editable.innerText.trim().slice(0, 2000);
        editable.classList.toggle('is-empty', !state.summary);
      }
      saveSession();
    });

    els.docView.addEventListener('focusout', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (editable.getAttribute('data-edit') === 'title') editable.textContent = state.title;
      else if (!state.summary) {
        editable.textContent = '';
        editable.classList.add('is-empty');
      }
    });

    els.docView.addEventListener('keydown', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (event.key === 'Escape' || (event.key === 'Enter' && editable.getAttribute('data-edit') === 'title')) {
        event.preventDefault();
        editable.blur();
      }
    });

    els.docView.addEventListener('paste', function (event) {
      if (!event.target.closest('[data-edit]')) return;
      event.preventDefault();
      document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    });
  }

  /* ------------------------------------------------------------
     Import screen
     ------------------------------------------------------------ */

  function showImport(options) {
    state.view = 'import';
    els.docView.hidden = true;
    els.importView.hidden = false;
    els.docActions.hidden = true;
    els.importBack.hidden = !state.data;
    els.importMe.value = els.importMe.value.trim() || (state.meName !== 'You' ? state.meName : '');
    els.importError.textContent = '';
    document.title = 'Chatframe: copied chats, readable again';
    syncImport();
    updatePreview();
    window.scrollTo(0, 0);
    if (options && options.focus) els.rawInput.focus({ preventScroll: true });
  }

  function willUseAI() {
    return state.server.ai === true && state.useAI && els.rawInput.value.length <= AI_MAX_CHARS;
  }

  function syncImport() {
    var raw = els.rawInput.value;
    var busy = !!state.abort;
    var tooLong = state.useAI && raw.length > AI_MAX_CHARS;
    var aiReady = state.server.ai === true;
    els.useAI.disabled = busy;
    els.useAI.checked = aiReady && state.useAI;
    els.useAIRow.hidden = !aiReady;
    els.aiDesc.textContent = tooLong
      ? 'Too long for AI (60,000 characters max), so it will be read without it.'
      : 'Sends the text to an AI provider when you open the chat.';
    els.importNote.textContent = willUseAI()
      ? 'Nothing leaves your browser until you open the chat.'
      : 'Stays in your browser until you share it.';
    els.pasteMeta.hidden = !raw || busy;
    els.charCount.textContent = raw.length > MAX_RAW_CHARS * 0.75 ? count(raw.length, 'character') + ' of 200,000' : '';
    els.createBtn.disabled = busy || !raw.trim();
    els.createBtn.setAttribute('aria-busy', String(busy));
    els.createLabel.textContent = busy ? 'Working…' : willUseAI() ? 'Open with AI' : 'Open chat';
    els.busy.hidden = !busy;
    [els.rawInput, els.uploadBtn, els.importMe].forEach(function (el) { el.disabled = busy; });
    els.formatSelect.disabled = busy || willUseAI();
  }

  function parseExample() {
    return ChatParser.parse(EXAMPLE, { format: 'whatsapp', meName: 'Sam' });
  }

  function parseLocally(raw) {
    try {
      return ChatParser.parse(raw, {
        format: willUseAI() ? 'auto' : els.formatSelect.value,
        meName: els.importMe.value.trim() || 'You'
      });
    } catch (error) {
      return null;
    }
  }

  /* Show what the paste will look like. With nothing pasted, show the example. */
  function updatePreview() {
    var raw = els.rawInput.value.slice(0, MAX_RAW_CHARS).trim();
    var parsed = raw ? parseLocally(raw) : parseExample();
    var total = parsed && !parsed.error && parsed.stats ? parsed.stats.totalMessageCount : 0;
    els.tryExample.hidden = !!raw;
    /* Animate when the preview changes between empty, example and pasted, not on every keystroke. */
    var showing = !total ? 'empty' : raw ? 'pasted' : 'example';
    var changed = showing !== previewed;
    previewed = showing;
    stopStory();
    els.beforeAfter.hidden = !total || !!state.abort;
    els.preview.classList.toggle('is-waiting', !!state.abort);
    if (state.abort) {
      previewed = 'empty';
      els.previewStack.innerHTML = '<span class="avatar"></span><span class="avatar"></span>';
      els.previewNames.textContent = 'Reading with AI';
      els.detect.textContent = 'Working out who said what';
      els.preview.innerHTML = ghostChat();
      els.previewScroll.scrollTop = 0;
      return;
    }
    if (!total) {
      els.previewStack.innerHTML = '';
      els.previewNames.textContent = willUseAI() ? 'Ready for AI' : 'No messages found yet';
      els.detect.textContent = willUseAI() ? 'There is no preview for this one. Open it to let AI sort it out.' : 'Try choosing the app it came from.';
      els.preview.innerHTML = ghostChat();
      return;
    }
    var meName = raw ? els.importMe.value.trim() || 'You' : 'Sam';
    var view = { meName: meName, meKey: inferMeKey(parsed, meName) };
    var ctx = ChatRenderer.buildContext(parsed, view);
    var label = parsed.detected.label === 'Unknown' ? 'Chat' : parsed.detected.label;
    els.previewStack.innerHTML = ChatRenderer.renderStack(parsed, ctx);
    els.previewNames.textContent = ChatRenderer.namesLabel(ctx);
    els.detect.textContent = raw ? label + ', ' + count(total, 'message') : 'Example chat';
    els.preview.innerHTML = ChatRenderer.renderTurns(
      Object.assign({}, parsed, { messages: parsed.messages.slice(0, PREVIEW_MESSAGES) }), view
    ) + (parsed.messages.length > PREVIEW_MESSAGES ? '<p class="preview-more">Open the chat to see the rest</p>' : '');
    story.raw = raw || EXAMPLE;
    if (changed && !calm.matches && !document.hidden) {
      showBefore();
      playWhenSeen(raw ? 500 : 2000);
    }
  }

  /* ------------------------------------------------------------
     Before and after: the copied text turns into the chat
     ------------------------------------------------------------ */

  var story = { raw: '', lines: [], moves: [], timer: 0, watcher: null };

  function holdStory() {
    clearTimeout(story.timer);
    if (story.watcher) story.watcher.disconnect();
    story.watcher = null;
  }

  /* On a phone the preview starts below the fold, so wait until it has been scrolled into view. */
  function playWhenSeen(delay) {
    story.watcher = new IntersectionObserver(function (entries) {
      if (!entries.some(function (entry) { return entry.isIntersecting; })) return;
      holdStory();
      story.timer = setTimeout(playAfter, delay);
    }, { threshold: .35 });
    story.watcher.observe(els.previewWindow);
  }

  function setBefore(on) {
    els.previewWindow.classList.toggle('is-before', on);
    $$('#before-after button').forEach(function (button) {
      button.setAttribute('aria-pressed', String((button.getAttribute('data-value') === 'before') === on));
    });
  }

  /* Drop any animation and show the finished chat. */
  function stopStory() {
    holdStory();
    story.moves.forEach(function (move) { move.cancel(); });
    story.moves = [];
    story.lines = [];
    els.rawLines.textContent = '';
    els.preview.classList.remove('is-forming');
    setBefore(false);
  }

  /* Show the text as it was copied. Each bubble is matched to the line its words came from. */
  function showBefore() {
    stopStory();
    els.previewScroll.scrollTop = 0;
    var bubbles = $$('#preview .bubble').slice(0, 16);
    var next = 0;
    story.raw.split('\n').slice(0, 40).forEach(function (text) {
      var line = document.createElement('div');
      var bubble = bubbles[next];
      var body = bubble && bubble.querySelector('.bubble-text');
      var words = (body || bubble || line).textContent.split('\n')[0].trim();
      var at = words ? text.lastIndexOf(words) : -1;
      if (at === -1) {
        line.append(rawPart('raw-junk', text || ' '));
      } else {
        var kept = rawPart('raw-words', words);
        line.append(rawPart('raw-junk', text.slice(0, at)), kept, rawPart('raw-junk', text.slice(at + words.length)));
        story.lines.push({ words: kept, target: body || bubble });
        next += 1;
      }
      els.rawLines.append(line);
    });
    setBefore(true);
  }

  function rawPart(className, text) {
    var part = document.createElement('span');
    part.className = className;
    part.textContent = text;
    return part;
  }

  /* First the dates and names dissolve, then empty bubbles take shape and the words that are left fly into them. */
  function playAfter() {
    holdStory();
    if (calm.matches || !els.rawLines.firstChild) return stopStory();
    var move = function (el, frames, options) {
      story.moves.push(el.animate(frames, Object.assign({ fill: 'both' }, options)));
    };
    var fly = 650;
    var floor = els.previewWindow.getBoundingClientRect().bottom;
    var flights = story.lines.map(function (line) {
      var from = line.words.getBoundingClientRect();
      var to = line.target.getBoundingClientRect();
      return { el: line.words, x: to.left - from.left, y: to.top - from.top, seen: to.top < floor };
    });
    setBefore(false);
    els.preview.classList.add('is-forming');

    $$('#raw-lines .raw-junk').forEach(function (junk, index) {
      var options = { duration: 420, delay: Math.min(index, 24) * 22, easing: 'ease-out' };
      move(junk, [{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(5px)' }], options);
    });
    flights.forEach(function (flight, index) {
      var start = fly + (flights.length - index) * 18;
      move(flight.el, flight.seen ? [
        { transform: 'none', opacity: 1 },
        { opacity: 1, offset: .5 },
        { transform: 'translate(' + flight.x + 'px,' + flight.y + 'px) scale(1.16)', opacity: 0 }
      ] : [{ opacity: 1 }, { opacity: 0 }], { duration: 620, delay: start, easing: 'cubic-bezier(.3, .7, .2, 1)' });
    });
    move(els.rawPaper, [{ opacity: 1 }, { opacity: 0 }], { duration: 600, delay: fly, easing: 'ease-in-out' });

    var arrive = { duration: 520, easing: getComputedStyle(document.documentElement).getPropertyValue('--spring') || 'ease-out' };
    $$('#preview > *').slice(0, 16).forEach(function (item, index) {
      var delay = fly - 160 + index * 34;
      var mine = item.classList.contains('me');
      (item.classList.contains('group') ? item.querySelectorAll('.bubble') : [item]).forEach(function (bubble) {
        bubble.style.transformOrigin = mine ? '100% 50%' : '0 50%';
        move(bubble, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none' }], Object.assign({ delay: delay }, arrive));
        move(bubble, [{ opacity: 1 }, { opacity: 0 }], { duration: 360, delay: delay + 620, easing: 'ease-out', pseudoElement: '::after' });
      });
      item.querySelectorAll('.avatar, .meta').forEach(function (extra) {
        move(extra, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }], Object.assign({ delay: delay + 420 }, arrive));
      });
    });
    story.timer = setTimeout(stopStory, fly + 1700);
  }

  /* The preview leans a little towards the pointer, with a soft light under it. */
  function bindTilt() {
    var card = els.previewWindow;
    if (!window.matchMedia('(hover: hover) and (min-width: 1001px)').matches) return;
    var frame = 0;
    card.addEventListener('pointermove', function (event) {
      if (calm.matches || frame) return;
      frame = requestAnimationFrame(function () {
        frame = 0;
        /* offset* ignores the tilt itself, so the card does not chase its own movement. */
        var x = (event.pageX - card.offsetLeft) / card.offsetWidth;
        var y = (event.pageY - card.offsetTop) / card.offsetHeight;
        card.style.setProperty('--tilt-x', ((.5 - y) * 3).toFixed(2) + 'deg');
        card.style.setProperty('--tilt-y', ((x - .5) * 4).toFixed(2) + 'deg');
        card.style.setProperty('--light', (x * 100).toFixed(1) + '% ' + (y * 100).toFixed(1) + '%');
      });
    });
    card.addEventListener('pointerleave', function () {
      cancelAnimationFrame(frame);
      frame = 0;
      card.style.removeProperty('--tilt-x');
      card.style.removeProperty('--tilt-y');
    });
  }

  function onRawChanged() {
    els.importError.textContent = '';
    syncImport();
    clearTimeout(detectTimer);
    detectTimer = setTimeout(function () {
      /* Typing a name must not restart the example. */
      if (els.rawInput.value.trim() || previewed !== 'example') updatePreview();
    }, els.rawInput.value.length > 20000 ? 400 : 120);
  }

  function setRawText(text) {
    if (text.length > MAX_RAW_CHARS) toast('Only the first 200,000 characters were kept.', true);
    els.rawInput.value = text.slice(0, MAX_RAW_CHARS);
    onRawChanged();
  }

  function readTextFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('That file is over 5 MB. Split it into smaller parts.', true);
    file.text().then(function (text) {
      if (text.indexOf('\u0000') !== -1) return toast('That is not a text file. Unzip the export and pick the .txt inside.', true);
      setRawText(text);
    }, function () { toast('Could not read that file.', true); });
  }

  function inferMeKey(data, meName) {
    var markedMe = data.participants.filter(function (p) { return p.isMe; })[0];
    if (markedMe) return markedMe.key;
    var key = ChatParser.nameKey(meName);
    return key !== 'you' && data.participants.some(function (p) { return p.key === key; }) ? key : '';
  }

  function defaultTitle(data, meKey) {
    var others = data.participants.filter(function (p) { return meKey ? p.key !== meKey : !p.isMe; });
    var names = others.slice(0, 3).map(function (p) { return p.name.charAt(0).toUpperCase() + p.name.slice(1); });
    if (!names.length) return 'Conversation';
    if (others.length > 3) return 'Chat with ' + names.join(', ') + ' and others';
    return (others.length < data.participants.length ? 'Chat with ' : 'Chat between ') + names.join(others.length === 2 ? ' and ' : ', ');
  }

  /* The example passes its own data, so its name never replaces the one saved for the user. */
  function openExample() {
    var data = parseExample();
    showChat(data, { meKey: inferMeKey(data, 'Sam') });
  }

  async function createChat() {
    if (state.abort) return;
    var raw = els.rawInput.value.slice(0, MAX_RAW_CHARS).trim();
    if (!raw) return els.rawInput.focus();
    var meName = els.importMe.value.trim() || 'You';
    var result = null;
    var aiProblem = '';
    els.importError.textContent = '';

    if (willUseAI()) {
      var controller = new AbortController();
      var started = Date.now();
      var tick = function () {
        els.busyText.textContent = 'Reading with AI… ' + Math.round((Date.now() - started) / 1000) + 's';
      };
      var ticker = setInterval(tick, 1000);
      var timeout = setTimeout(function () { controller.abort(); }, AI_TIMEOUT_MS);
      state.abort = controller;
      tick();
      syncImport();
      updatePreview();
      try {
        result = await requestJSON('/api/ai/parse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: raw, meName: meName }),
          signal: controller.signal
        }, 'The AI could not read this chat.');
        if (!result.overview) throw new Error('The AI returned nothing usable.');
      } catch (error) {
        result = null;
        aiProblem = error.name === 'AbortError' ? 'AI cancelled.' : error.message;
      }
      clearInterval(ticker);
      clearTimeout(timeout);
      state.abort = null;
      syncImport();
      if (!result) updatePreview();
    }

    var data = result ? result.overview : parseLocally(raw);
    if (!data || data.error || !data.stats.totalMessageCount) {
      els.importError.textContent = (aiProblem ? aiProblem + ' ' : '') +
        'No messages could be read. Choose a format manually or check that you copied the conversation itself.';
      return;
    }
    if (aiProblem) data.warnings = [aiProblem + ' Read without AI instead, so check the names and times.'].concat(data.warnings || []);

    state.meName = meName;
    saveSettings();
    showChat(data, { meKey: inferMeKey(data, meName), title: result && result.title, summary: result && result.summary });
  }

  function showChat(data, details) {
    state.chat += 1;
    state.data = data;
    state.meKey = details.meKey;
    state.title = details.title || defaultTitle(data, state.meKey);
    state.summary = details.summary || '';
    state.filter = '';
    state.query = '';
    state.lastShare = null;
    saveSession();
    els.rawInput.value = '';
    openDoc();
  }

  /* ------------------------------------------------------------
     AI summary
     ------------------------------------------------------------ */

  function transcriptForAI(data) {
    var names = {};
    data.participants.forEach(function (p) { names[p.key] = p.isMe ? state.meName : p.name; });
    var text = data.messages.map(function (message) {
      if (message.type === 'context') return message.text;
      if (message.type === 'system') return '[Event] ' + [message.actorRaw, message.actionText].filter(Boolean).join(' ');
      var body = message.text || (message.attachment ? '[attachment]' : '');
      return body ? (message.time ? '[' + message.time + '] ' : '') + names[message.senderKey] + ': ' + body : '';
    }).filter(Boolean).join('\n');
    return text.length > 20000 ? text.slice(0, 10000) + '\n\n[Middle omitted]\n\n' + text.slice(-10000) : text;
  }

  /* While the AI writes, bars stand where the note will be. Runs after every render, so changing the theme keeps them. */
  function syncSummary() {
    var box = $('.summary-text');
    var button = $('#ai-summary-btn');
    if (!box || !button) return;
    var writing = state.summarising;
    if (writing || box.classList.contains('is-writing')) {
      box.innerHTML = writing ? bones(['100%', '92%', '60%']) : '';
      if (!writing) box.textContent = state.summary;
    }
    box.classList.toggle('is-writing', writing);
    box.classList.toggle('is-empty', !writing && !state.summary);
    box.setAttribute('contenteditable', String(!writing));
    box.setAttribute('aria-busy', String(writing));
    button.disabled = writing;
    button.textContent = writing ? 'Writing…' : state.summary ? 'Rewrite with AI' : 'Write it with AI';
  }

  async function summarise() {
    if (state.summarising) return;
    var chat = state.chat;
    state.summarising = true;
    syncSummary();
    var written = false;
    try {
      var result = await requestJSON('/api/ai/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: transcriptForAI(state.data) })
      }, 'The summary could not be written.');
      if (state.chat === chat && result.summary) {
        state.summary = String(result.summary).trim();
        written = true;
        saveSession();
      }
    } catch (error) {
      if (state.chat === chat) toast(error.message, true);
    } finally {
      state.summarising = false;
      syncSummary();
      if (written && $('.summary-text')) $('.summary-text').classList.add('is-fresh');
    }
  }

  /* ------------------------------------------------------------
     Display settings
     ------------------------------------------------------------ */

  function syncDesign() {
    var current = {
      'style-choices': state.style,
      'theme-choices': state.theme,
      'avatar-choices': state.showAvatars ? 'show' : 'hide'
    };
    Object.keys(current).forEach(function (id) {
      $$('#' + id + ' button').forEach(function (button) {
        var active = button.getAttribute('data-value') === current[id];
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('is-active', active);
      });
    });
  }

  function showSettings() {
    applyTheme();
    if (state.view === 'doc') renderDoc();
  }

  function commitSettings() {
    saveSettings();
    saveSession();
    syncDesign();
  }

  function bindDesign() {
    var setters = {
      'style-choices': function (value) { state.style = value; },
      'theme-choices': function (value) { state.theme = value; },
      'avatar-choices': function (value) { state.showAvatars = value === 'show'; }
    };
    Object.keys(setters).forEach(function (id) {
      $('#' + id).addEventListener('click', function (event) {
        var button = event.target.closest('[data-value]');
        if (!button) return;
        if (button.getAttribute('aria-pressed') === 'true') return;
        setters[id](button.getAttribute('data-value'));
        commitSettings();
        if (id === 'theme-choices') switchTheme(button, showSettings);
        else transition('style', showSettings);
      });
    });
    els.meNameInput.addEventListener('input', function () {
      state.meName = els.meNameInput.value.trim() || 'You';
      commitSettings();
      clearTimeout(renderTimer);
      renderTimer = setTimeout(showSettings, 150);
    });
    els.designBtn.addEventListener('click', function () {
      syncDesign();
      els.meNameInput.value = state.meName;
      els.designDialog.showModal();
    });
  }

  /* ------------------------------------------------------------
     Share: link, file, print
     ------------------------------------------------------------ */

  function fileSlug() {
    return (state.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'chat') + '.html';
  }

  function openShare() {
    els.lockToggle.checked = false;
    els.password.value = els.confirm.value = els.hint.value = '';
    els.expiry.value = '30d';
    els.deleteConfirm.hidden = true;
    els.deleteLink.hidden = false;
    els.exportFileLabel.textContent = fileSlug();
    setShareMode(state.server.shares === false ? 'file' : 'link');
    els.exportDialog.showModal();
  }

  function setShareMode(mode) {
    resize($('#export-dialog .modal-card'), function () { applyShareMode(mode); });
  }

  function applyShareMode(mode) {
    state.shareMode = mode;
    $$('[data-mode]').forEach(function (tab) {
      var active = tab.getAttribute('data-mode') === mode;
      tab.setAttribute('aria-selected', String(active));
      tab.classList.toggle('is-active', active);
      tab.tabIndex = active ? 0 : -1;
    });
    els.shareLinkPanel.hidden = mode !== 'link';
    els.shareFilePanel.hidden = mode !== 'file';
    syncShare();
  }

  function syncShare() {
    var mode = state.shareMode;
    var unavailable = mode === 'link' && state.server.shares === false;
    var locked = els.lockToggle.checked && !unavailable;
    var total = count(state.data.stats.totalMessageCount, 'message');
    var filtered = !!(state.filter || state.query.trim());

    els.shareServerNote.hidden = !unavailable;
    els.expiryField.hidden = mode !== 'link' || unavailable;
    els.lockRow.hidden = unavailable;
    els.lockFields.hidden = !locked;
    els.lockSub.textContent = mode === 'link'
      ? 'The link asks for a password before it opens.'
      : 'The file asks for a password before it opens.';
    els.shareIntro.textContent = locked
      ? 'Only people with the link and the password can open it.'
      : 'Anyone with the link can open it.';
    els.shareScope.textContent = filtered
      ? 'Includes all ' + total + ', not only the ones you are showing now.'
      : 'Includes all ' + total + (state.summary ? ' and your note.' : '.');
    els.exportFileLabel.textContent = locked ? 'protected-chat.html' : fileSlug();
    els.exportError.textContent = '';

    var share = mode === 'link' ? state.lastShare : null;
    var making = mode === 'link' && state.sharing === 'link';
    els.shareResult.hidden = !share && !making;
    els.shareResult.classList.toggle('is-making', making);
    [els.shareLinkRow, els.shareFoot, els.shareManage].forEach(function (part) { part.inert = making; });
    els.shareTitle.textContent = making ? 'Making your link' : 'Your link is ready';
    if (making) {
      els.shareUrl.value = '';
      els.shareNote.innerHTML = bones(['96%', '70%']);
    } else if (share) {
      els.shareUrl.value = share.url;
      els.openLink.href = share.url;
      els.shareNote.textContent = (share.protected ? 'Password required. ' : 'Anyone with this link can read it. ') +
        (share.expiresAt ? 'Expires ' + new Date(share.expiresAt).toLocaleDateString(undefined, { dateStyle: 'long' }) + '.' : 'Stays until you delete it.') +
        ' Keep the delete link if you may want to remove it after closing this tab.';
      els.nativeShare.hidden = !navigator.share;
      els.deleteConfirm.hidden = true;
      els.deleteLink.hidden = false;
    }

    els.exportNote.textContent = mode === 'link'
      ? 'You can delete the link at any time.'
      : '';
    els.shareGo.disabled = unavailable || !!state.sharing;
    els.shareGo.setAttribute('aria-busy', String(!!state.sharing));
    els.shareGo.textContent = state.sharing ? (state.sharing === 'link' ? 'Uploading…' : 'Preparing…') : mode === 'link' ? (share ? 'Create new link' : 'Create link') : 'Save file';
  }

  function readPassword() {
    if (!els.lockToggle.checked) return '';
    var password = els.password.value;
    var hint = els.hint.value.trim().toLowerCase();
    var problem = !password ? 'Enter a password, or uncheck password protection.'
      : password !== els.confirm.value ? 'The two passwords do not match.'
        : password.length > 3 && hint.indexOf(password.toLowerCase()) !== -1 ? 'The hint must not contain the password.'
          : '';
    els.exportError.textContent = problem;
    return problem ? null : password;
  }

  async function runShare() {
    if (state.sharing) return;
    els.exportError.textContent = '';
    var password = readPassword();
    if (password === null) return;
    var work = state.shareMode === 'link' ? createLink : downloadFile;
    state.sharing = state.shareMode;
    var problem = '';
    try {
      var job = work(password);
      syncShare();
      await job;
    } catch (error) {
      problem = error.message;
    }
    state.sharing = '';
    syncShare();
    els.exportError.textContent = problem;
  }

  async function createLink(password) {
    var chat = state.chat;
    var result = await requestJSON('/api/shares', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: state.title,
        summary: state.summary,
        data: state.data,
        theme: state.theme,
        style: state.style,
        avatars: state.showAvatars,
        meName: state.meName,
        meKey: state.meKey,
        password: password,
        hint: password ? els.hint.value.trim() : '',
        expiresIn: els.expiry.value
      })
    }, 'The link could not be created.');
    if (state.chat !== chat) {
      /* Another chat was opened meanwhile. Nobody could delete this link later, so take it down now. */
      keepLeftovers(leftovers().concat({ id: result.id, token: result.manageToken }));
      var gone = await removeLeftovers();
      toast(gone ? 'The link for your previous chat was deleted.'
        : 'The link for your previous chat could not be deleted yet. Chatframe will try again.', !gone);
      return;
    }
    state.lastShare = {
      id: result.id, token: result.manageToken, url: result.url,
      protected: result.protected, expiresAt: result.expiresAt
    };
    saveSessionNow();
    els.password.value = els.confirm.value = els.hint.value = '';
    els.lockToggle.checked = false;
  }

  /* Links waiting to be deleted. Saved before each attempt, so a failed request or a
     closed tab never loses the only token that can delete them. */
  var unsaved = [];

  function leftovers() {
    return readJSON('localStorage', LEFTOVERS_KEY) || unsaved;
  }

  function keepLeftovers(links) {
    unsaved = links;
    writeStored('localStorage', LEFTOVERS_KEY, links.length ? links : null);
  }

  async function removeLeftovers() {
    var links = leftovers();
    for (var i = 0; i < links.length; i++) {
      var id = links[i].id;
      try {
        await requestJSON('/api/shares?id=' + encodeURIComponent(id), {
          method: 'DELETE',
          headers: { 'x-share-token': links[i].token }
        }, 'The link could not be deleted.');
      } catch (error) {
        if (error.status !== 404) continue;
      }
      keepLeftovers(leftovers().filter(function (link) { return link.id !== id; }));
    }
    return !leftovers().length;
  }

  async function deleteLink(share) {
    try {
      await requestJSON('/api/shares?id=' + encodeURIComponent(share.id), {
        method: 'DELETE',
        headers: { 'x-share-token': share.token }
      }, 'The link could not be deleted.');
      toast('Link deleted.');
    } catch (error) {
      if (error.status !== 404) {
        toast(error.message, true);
        return false;
      }
      toast('That link was already gone.');
    }
    if (state.lastShare && state.lastShare.id === share.id) {
      state.lastShare = null;
      saveSessionNow();
    }
    return true;
  }

  function readManageLink() {
    var match = /^#delete=([A-Za-z0-9_-]{8,32})\.([A-Za-z0-9_-]{16,200})$/.exec(location.hash);
    if (!match) return false;
    state.manage = { id: match[1], token: match[2] };
    history.replaceState(null, '', location.pathname);
    showImport();
    els.managePanel.hidden = false;
    els.managePanel.scrollIntoView();
    return true;
  }

  async function loadAppCss() {
    var response = await fetch('/app.css');
    if (!response.ok) throw new Error('Could not load the page styles. Reload and try again.');
    var css = await response.text();
    // Offline files cannot reach the server, so carry the fonts inside.
    var urls = css.match(/\/fonts\/[a-z-]+\.woff2/g) || [];
    for (var i = 0; i < urls.length; i++) {
      var font = await fetch(urls[i]);
      if (font.ok) css = css.replace(urls[i], 'data:font/woff2;base64,' + bytesToBase64(new Uint8Array(await font.arrayBuffer())));
    }
    return css;
  }

  async function downloadFile(password) {
    var sheet = ChatRenderer.renderSheet(state.data, viewOptions({ filter: '', query: '', interactive: false, links: false }));
    var css = await loadAppCss();
    var name = 'protected-chat.html';
    var html;
    if (password) {
      html = await protectedDocument(await encryptPayload({ title: state.title, html: sheet }, password), els.hint.value.trim(), css);
    } else {
      name = fileSlug();
      html = exportDocument(state.title + ' — Chatframe', css, sheet, "'none'");
    }
    var url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    els.exportDialog.close();
    toast('Saved ' + name);
  }

  function bytesToBase64(bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  function exportDocument(title, css, body, scriptSrc) {
    return '<!doctype html>\n<html lang="en" data-theme="' + state.theme + '">\n<head>\n' +
      '<meta charset="utf-8">\n' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src ' + scriptSrc + '; style-src \'unsafe-inline\'; font-src data:; base-uri \'none\'; form-action \'none\'">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta name="robots" content="noindex,nofollow,noarchive">\n' +
      '<meta name="referrer" content="no-referrer">\n' +
      '<title>' + ChatRenderer.escape(title) + '</title>\n' +
      '<style>\n' + css + '\n</style>\n' +
      '</head>\n<body class="export-body">\n' + body + '\n</body>\n</html>';
  }

  async function protectedDocument(payload, hint, css) {
    var script = '(' + unlockFile.toString() + ')(' + JSON.stringify(payload) + ',' + PBKDF2_ITERATIONS + ');';
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
    var body = '<div id="content" hidden></div>' +
      '<main class="gate" id="gate"><div class="gate-card">' +
      '<div class="gate-brand">' + ChatRenderer.brandMark + '<span class="brand-word">Chatframe</span></div>' +
      '<h1>This conversation is locked</h1>' +
      '<p class="gate-lede">Enter the password to open this saved chat.</p>' +
      '<form id="unlock-form"><label for="gate-password">Password</label>' +
      '<input class="input" id="gate-password" type="password" maxlength="200" autocomplete="current-password" required autofocus>' +
      '<button class="btn btn-primary" type="submit">Open conversation</button></form>' +
      '<p class="gate-error" id="gate-error" role="alert"></p>' +
      (hint ? '<p class="gate-hint"><strong>Hint:</strong> ' + ChatRenderer.escape(hint) + '</p>' : '') +
      '<noscript><p class="gate-hint">Opening this file needs JavaScript.</p></noscript>' +
      '</div></main>\n<script>' + script + '</scr' + 'ipt>';
    return exportDocument('Protected conversation', css, body, "'sha256-" + bytesToBase64(new Uint8Array(digest)) + "'");
  }

  function unlockFile(payload, iterations) {
    var form = document.getElementById('unlock-form');
    var input = document.getElementById('gate-password');
    var error = document.getElementById('gate-error');
    var button = form.querySelector('button');
    var bytes = function (base64) {
      return Uint8Array.from(atob(base64), function (c) { return c.charCodeAt(0); });
    };
    if (!(window.crypto && window.crypto.subtle)) {
      error.textContent = 'This browser cannot open encrypted files.';
      button.disabled = true;
    }
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      button.disabled = true;
      button.textContent = 'Opening…';
      button.setAttribute('aria-busy', 'true');
      error.textContent = '';
      try {
        var material = await crypto.subtle.importKey('raw', new TextEncoder().encode(input.value), 'PBKDF2', false, ['deriveKey']);
        var key = await crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: bytes(payload.salt), iterations: iterations, hash: 'SHA-256' },
          material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(payload.iv) }, key, bytes(payload.data));
        var object = JSON.parse(new TextDecoder().decode(plain));
        document.title = object.title + ' — Chatframe';
        var content = document.getElementById('content');
        content.innerHTML = object.html;
        content.hidden = false;
        document.getElementById('gate').remove();
      } catch (failure) {
        error.textContent = 'That password is not right. Try again.';
        button.disabled = false;
        button.textContent = 'Open conversation';
        button.removeAttribute('aria-busy');
        input.select();
      }
    });
  }

  async function encryptPayload(object, password) {
    if (!(window.crypto && window.crypto.subtle)) throw new Error('Password protection needs https or localhost.');
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    var key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    var cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(object)));
    return { salt: bytesToBase64(salt), iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(cipher)) };
  }

  function bindShare() {
    els.exportBtn.addEventListener('click', openShare);
    var tabs = $$('[data-mode]');
    tabs.forEach(function (tab, index) {
      tab.addEventListener('click', function () { setShareMode(tab.getAttribute('data-mode')); });
      tab.addEventListener('keydown', function (event) {
        var step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        var next = tabs[(index + step + tabs.length) % tabs.length];
        next.focus();
        next.click();
      });
    });
    els.lockToggle.addEventListener('change', function () {
      syncShare();
      if (els.lockToggle.checked) els.password.focus();
    });
    els.lockFields.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        runShare();
      }
    });
    els.shareGo.addEventListener('click', runShare);
    $('#print-btn').addEventListener('click', function () {
      els.exportDialog.close();
      window.print();
    });
    $('#copy-link').addEventListener('click', function () { copyText(els.shareUrl.value, 'Link copied.', els.shareUrl, this); });
    $('#copy-manage').addEventListener('click', function () {
      var share = state.lastShare;
      if (!share) return;
      copyText(location.origin + '/#delete=' + share.id + '.' + share.token, 'Delete link copied. Keep it private.');
    });
    els.nativeShare.addEventListener('click', function () {
      if (!state.lastShare) return;
      navigator.share({ url: state.lastShare.url }).catch(function () { /* dismissed */ });
    });
    els.deleteLink.addEventListener('click', function () {
      els.deleteLink.hidden = true;
      els.deleteConfirm.hidden = false;
    });
    $('#delete-cancel-btn').addEventListener('click', function () {
      els.deleteConfirm.hidden = true;
      els.deleteLink.hidden = false;
    });
    $('#delete-confirm-btn').addEventListener('click', async function () {
      if (!state.lastShare || this.disabled) return;
      this.disabled = true;
      var gone = await deleteLink(state.lastShare);
      this.disabled = false;
      if (gone) syncShare();
    });
  }

  /* ------------------------------------------------------------
     Boot
     ------------------------------------------------------------ */

  function bindEvents() {
    els.themeBtn.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveSettings();
      switchTheme(els.themeBtn, function () {
        applyTheme();
        els.themeBtn.classList.add('is-swapped');
      });
    });
    els.brandLink.addEventListener('click', function (event) {
      event.preventDefault();
      if (state.data && state.view === 'import' && !state.abort) openDoc();
      else window.scrollTo({ top: 0 });
    });
    els.newBtn.addEventListener('click', function () {
      transition('open', function () { showImport({ focus: true }); });
    });
    els.importBack.addEventListener('click', openDoc);
    els.createBtn.addEventListener('click', createChat);
    $('#cancel-ai').addEventListener('click', function () { if (state.abort) state.abort.abort(); });
    els.tryExample.addEventListener('click', openExample);
    els.beforeAfter.addEventListener('click', function (event) {
      var button = event.target.closest('[data-value]');
      if (!button) return;
      if (button.getAttribute('data-value') === 'before') showBefore();
      else if (els.previewWindow.classList.contains('is-before')) playAfter();
    });
    els.uploadBtn.addEventListener('click', function () { els.fileInput.click(); });
    els.fileInput.addEventListener('change', function () {
      readTextFile(els.fileInput.files[0]);
      els.fileInput.value = '';
    });
    els.rawInput.addEventListener('input', onRawChanged);
    /* Browsers insert a long paste line by line, which can freeze the page. Put big ones in at once. */
    els.rawInput.addEventListener('paste', function (event) {
      var text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
      if (text.length < 20000) return;
      event.preventDefault();
      var box = els.rawInput;
      setRawText(box.value.slice(0, box.selectionStart) + text.replace(/\r\n?/g, '\n') + box.value.slice(box.selectionEnd));
    });
    els.rawInput.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        createChat();
      }
    });
    els.importMe.addEventListener('input', onRawChanged);
    els.formatSelect.addEventListener('change', onRawChanged);
    els.clearRaw.addEventListener('click', function () {
      setRawText('');
      els.rawInput.focus();
    });
    els.useAI.addEventListener('change', function () {
      state.useAI = els.useAI.checked;
      saveSettings();
      onRawChanged();
    });

    els.pasteWell.addEventListener('dragover', function (event) {
      event.preventDefault();
      els.pasteWell.classList.add('is-dragging');
    });
    els.pasteWell.addEventListener('dragleave', function (event) {
      if (!els.pasteWell.contains(event.relatedTarget)) els.pasteWell.classList.remove('is-dragging');
    });
    els.pasteWell.addEventListener('drop', function (event) {
      event.preventDefault();
      els.pasteWell.classList.remove('is-dragging');
      if (state.abort) return;
      var file = event.dataTransfer.files[0];
      if (file) readTextFile(file);
      else if (event.dataTransfer.getData('text/plain')) setRawText(event.dataTransfer.getData('text/plain'));
    });
    ['dragover', 'drop'].forEach(function (name) {
      window.addEventListener(name, function (event) { event.preventDefault(); });
    });

    els.manageDelete.addEventListener('click', async function () {
      if (!state.manage || els.manageDelete.disabled) return;
      els.manageDelete.disabled = true;
      var gone = await deleteLink(state.manage);
      els.manageDelete.disabled = false;
      if (gone) els.managePanel.hidden = true;
    });
    $('#manage-cancel').addEventListener('click', function () { els.managePanel.hidden = true; });

    $$('dialog').forEach(function (dialog) {
      /* Close only when the press also started outside, so selecting text past the edge is safe. */
      var outside = false;
      dialog.addEventListener('pointerdown', function (event) { outside = event.target === dialog; });
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog && outside) dialog.close();
      });
    });
    $$('[data-close]').forEach(function (button) {
      button.addEventListener('click', function () { document.getElementById(button.getAttribute('data-close')).close(); });
    });

    bindTilt();
    bindDocEvents();
    bindDesign();
    bindShare();
    window.addEventListener('hashchange', readManageLink);
    window.addEventListener('pagehide', saveSessionNow);
    window.addEventListener('beforeprint', function () {
      if (state.filter || state.query) toast('Printing only the filtered messages.');
    });
  }

  async function checkServer() {
    try {
      var health = await requestJSON('/api/health', {}, 'offline');
      state.server = { ai: !!health.ai, shares: !!health.shares };
    } catch (error) {
      state.server = { ai: false, shares: false };
    }
    if (state.view === 'import') {
      syncImport();
      if (previewed === 'empty') updatePreview();
    } else if (state.server.ai && $('.summary') && !$('#ai-summary-btn')) {
      /* Add just the button. Drawing the chat again would cut off its entrance and any typing. */
      $('.summary').insertAdjacentHTML('beforeend', '<button class="btn-link" id="ai-summary-btn" type="button"></button>');
      syncSummary();
    }
  }

  function init() {
    var ids = {
      main: 'main', docView: 'doc-view', importView: 'import-view', docActions: 'doc-actions', themeBtn: 'theme-btn',
      brandLink: 'brand-link', designBtn: 'design-btn', newBtn: 'new-btn', exportBtn: 'export-btn', importBack: 'import-back',
      rawInput: 'raw-input', pasteWell: 'paste-well', detect: 'detect-label', preview: 'preview', previewWindow: 'preview-window', previewScroll: 'preview-scroll', rawLines: 'raw-lines', rawPaper: 'raw-paper', beforeAfter: 'before-after', previewStack: 'preview-stack', previewNames: 'preview-names', tryExample: 'try-example', pasteMeta: 'paste-meta',
      charCount: 'char-count', clearRaw: 'clear-raw', uploadBtn: 'upload-btn', fileInput: 'file-input',
      importMe: 'import-me', formatSelect: 'format-select', useAI: 'use-ai-toggle', useAIRow: 'use-ai-row',
      aiDesc: 'ai-desc', importNote: 'import-note', busy: 'busy', busyText: 'busy-text', importError: 'import-error',
      createBtn: 'create-btn', createLabel: 'create-label', managePanel: 'manage-panel', manageDelete: 'manage-delete',
      designDialog: 'design-dialog', meNameInput: 'me-name-input', exportDialog: 'export-dialog',
      shareLinkPanel: 'share-link-panel', shareFilePanel: 'share-file-panel', shareIntro: 'share-intro',
      shareServerNote: 'share-server-note', shareScope: 'share-scope', exportFileLabel: 'export-file-label',
      expiryField: 'expiry-field', expiry: 'expiry-select', lockRow: 'lock-row', lockSub: 'lock-sub',
      lockToggle: 'lock-toggle', lockFields: 'lock-fields', password: 'export-password', confirm: 'export-confirm',
      hint: 'export-hint', exportError: 'export-error', exportNote: 'export-note', shareResult: 'share-result',
      shareUrl: 'share-url', shareNote: 'share-result-note', shareTitle: 'share-title', shareLinkRow: 'share-link-row', shareFoot: 'share-foot', shareManage: 'share-manage', openLink: 'open-link', nativeShare: 'native-share',
      deleteLink: 'delete-link', deleteConfirm: 'delete-confirm', shareGo: 'share-go', toast: 'toast'
    };
    Object.keys(ids).forEach(function (name) { els[name] = document.getElementById(ids[name]); });
    $$('[data-icon]').forEach(function (el) { setIcon(el, el.getAttribute('data-icon')); });
    loadSettings();
    applyTheme();
    bindEvents();
    if (!readManageLink()) {
      if (restoreSession()) renderDoc();
      else showImport();
    }
    document.documentElement.setAttribute('data-boot', 'ready');
    $('#boot-doc').remove();
    writeStored('localStorage', 'chatframe.ai.v1', null);
    writeStored('sessionStorage', 'chatframe.session.v2', null);
    checkServer();
    removeLeftovers();
    window.addEventListener('online', removeLeftovers);
  }

  init();
})();
