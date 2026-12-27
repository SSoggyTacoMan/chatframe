/* Chatframe app: paste, read, share. */
(function () {
  'use strict';

  var $ = function (selector) { return document.querySelector(selector); };
  var $$ = function (selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); };

  var SETTINGS_KEY = 'chatframe.settings.v1';
  var SESSION_KEY = 'chatframe.session.v3';
  var PBKDF2_ITERATIONS = 600000;
  var AI_TIMEOUT_MS = 65000;
  var AI_MAX_CHARS = 60000;
  var MAX_RAW_CHARS = 200000;
  var FONT_FILES = [
    ['/fonts/atkinson-latin.woff2', false], ['/fonts/archivo-latin.woff2', false],
    ['/fonts/atkinson-latin-ext.woff2', true], ['/fonts/archivo-latin-ext.woff2', true]
  ];

  var state = {
    view: 'import',
    data: null,
    title: '',
    summary: '',
    meName: 'You',
    meKey: '',
    theme: 'light',
    style: 'feed',
    showAvatars: false,
    useAI: false,
    filter: '',
    query: '',
    server: { ai: null, shares: null },
    abort: null,
    summarising: false,
    shareMode: 'link',
    lastShare: null,
    manage: null
  };

  var els = {};
  var sessionTimer, toastTimer, previewTimer;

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
    } catch (error) { /* private mode or quota: the app still works */ }
  }

  function loadSettings() {
    var s = readJSON('localStorage', SETTINGS_KEY) || {};
    state.theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    state.style = s.style === 'bubbles' && s.v === 2 ? 'bubbles' : 'feed';
    state.showAvatars = s.v === 2 && s.avatars === true;
    state.useAI = s.useAI === true;
    state.meName = typeof s.meName === 'string' && s.meName.trim() ? s.meName.trim() : 'You';
  }

  function saveSettings() {
    writeStored('localStorage', SETTINGS_KEY, {
      v: 2,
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
     Small UI helpers
     ------------------------------------------------------------ */

  function setIcon(el, name) {
    el.setAttribute('data-icon', name);
    el.innerHTML = ChatRenderer.icon(name, 18);
  }

  function toast(message, isError) {
    clearTimeout(toastTimer);
    els.toast.textContent = message;
    els.toast.classList.toggle('is-error', !!isError);
    els.toast.classList.add('is-visible');
    toastTimer = setTimeout(function () { els.toast.classList.remove('is-visible'); }, Math.max(3000, message.length * 65));
  }

  function count(value, word) {
    return new Intl.NumberFormat('en-US').format(value) + ' ' + word + (value === 1 ? '' : 's');
  }

  function copyText(text, done, field) {
    var fail = function () {
      if (field) { field.focus(); field.select(); }
      toast('Copying is blocked here. Select the text and copy it.', true);
    };
    if (!navigator.clipboard) return fail();
    navigator.clipboard.writeText(text).then(function () { toast(done); }, fail);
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
    try { data = await response.json(); } catch (error) { /* not JSON */ }
    if (!response.ok || !data) {
      throw Object.assign(new Error((data && data.error) || failure), { status: response.status });
    }
    return data;
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#0e1311' : '#f1f3ee');
    setIcon(els.themeBtn.firstElementChild, state.theme === 'dark' ? 'sun' : 'moon');
    els.themeBtn.setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  /* ------------------------------------------------------------
     Transcript view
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
    els.docView.hidden = false;
    els.docActions.hidden = false;
    els.docView.innerHTML = ChatRenderer.renderSheet(state.data, viewOptions());
    els.docView.classList.toggle('is-fresh', !!(options && options.fresh));
    syncResultCount();
    document.title = (state.title || 'Conversation') + ' · Chatframe';
    if (options && options.fresh) window.scrollTo(0, 0);
  }

  /* Filtering only replaces the list, so the search box keeps focus. */
  function renderTurns() {
    els.docView.classList.remove('is-fresh');
    $('#turns').innerHTML = ChatRenderer.renderTurns(state.data, viewOptions());
    $$('[data-filter]').forEach(function (chip) {
      chip.setAttribute('aria-pressed', String(chip.getAttribute('data-filter') === state.filter));
    });
    syncResultCount();
  }

  function syncResultCount() {
    var target = $('#result-count');
    if (!target) return;
    target.textContent = state.filter || state.query.trim()
      ? 'Showing ' + ChatRenderer.countVisible(state.data, viewOptions()) + ' of ' + count(state.data.stats.totalMessageCount, 'message')
      : '';
  }

  function clearFilters() {
    state.filter = '';
    state.query = '';
    var search = $('#search');
    if (search) search.value = '';
    renderTurns();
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
      var chip = event.target.closest('[data-filter]');
      if (chip) {
        state.filter = chip.getAttribute('data-filter');
        renderTurns();
      } else if (event.target.closest('[data-clear-filters]')) {
        clearFilters();
      } else if (event.target.closest('#ai-summary-btn')) {
        summarise();
      } else if (event.target.closest('.map a') && (state.filter || state.query)) {
        clearFilters();
      }
    });

    els.docView.addEventListener('change', function (event) {
      if (event.target.id === 'you-select') {
        state.meKey = event.target.value;
        saveSession();
        renderDoc();
      } else if (event.target.hasAttribute('data-assign')) {
        assignContext(event.target.getAttribute('data-assign'), event.target.value);
      }
    });

    els.docView.addEventListener('input', function (event) {
      if (event.target.id === 'search') {
        state.query = event.target.value;
        renderTurns();
        return;
      }
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (editable.getAttribute('data-edit') === 'title') {
        state.title = editable.textContent.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Conversation';
        document.title = state.title + ' · Chatframe';
      } else {
        state.summary = editable.innerText.trim().slice(0, 2000);
      }
      saveSession();
    });

    els.docView.addEventListener('focusout', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (editable.getAttribute('data-edit') === 'title') editable.textContent = state.title;
      else if (!state.summary) editable.textContent = '';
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
     Paste screen
     ------------------------------------------------------------ */

  function showImport(options) {
    state.view = 'import';
    els.docView.hidden = true;
    els.importView.hidden = false;
    els.docActions.hidden = true;
    els.importBack.hidden = !state.data;
    els.draftNote.hidden = !state.data;
    els.importMe.value = state.meName !== 'You' ? state.meName : '';
    els.importError.textContent = '';
    document.title = 'Chatframe: turn a pasted chat into a readable transcript';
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
    els.useAI.disabled = state.server.ai !== true || busy;
    els.useAI.checked = state.server.ai === true && state.useAI;
    var description;
    if (state.server.ai === null) description = 'Checking whether this server has AI…';
    else if (!state.server.ai) description = 'Not available on this server. Your chat is read in this browser.';
    else if (!state.useAI) description = 'Off. Your chat is read in this browser and not sent anywhere.';
    else if (tooLong) description = 'This chat is over the 60,000 character AI limit, so it will be read in this browser.';
    else description = 'On. When you open the transcript, the text is sent to this server’s AI provider.';
    els.aiDesc.textContent = description;
    els.charCount.textContent = count(raw.length, 'character');
    els.clearRaw.hidden = !raw || busy;
    els.createBtn.disabled = busy || !raw.trim();
    els.createBtn.textContent = busy ? 'Working…' : willUseAI() ? 'Send to AI and open' : 'Open transcript';
    els.busy.hidden = !busy;
    [els.rawInput, els.uploadBtn, els.importMe].forEach(function (el) { el.disabled = busy; });
    els.formatSelect.disabled = busy || willUseAI();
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

  function updatePreview() {
    var raw = els.rawInput.value.slice(0, MAX_RAW_CHARS).trim();
    if (!raw) {
      els.detect.textContent = '';
      els.proof.innerHTML = '<div class="proof-empty"><p>As you paste, the first lines show up here, so you can check the names are right before going on.</p>' +
        '<i style="width:28%"></i><i style="width:82%"></i><i style="width:64%"></i><i style="width:22%"></i><i style="width:71%"></i></div>';
      return;
    }
    var parsed = parseLocally(raw);
    if (!parsed || parsed.error) {
      els.detect.textContent = 'Format not recognised';
      els.proof.innerHTML = '<div class="proof-empty"><p>No messages found yet. Paste a bit more, choose the format by hand' +
        (state.server.ai ? ', or turn on AI clean-up for messy copies.' : '. Lines like “Sam: hello” always work.') + '</p></div>';
      return;
    }
    var total = parsed.stats.totalMessageCount;
    var source = parsed.detected.label === 'Unknown' ? 'Unsure of format' : parsed.detected.label;
    els.detect.textContent = source + ' · ' + count(total, 'message') + ' · ' + count(parsed.participants.length, 'name');
    var shown = parsed.messages.slice(0, 8);
    els.proof.innerHTML = '<div class="proof sheet-preview style-script no-initials" inert><ol class="turns">' +
      ChatRenderer.renderTurns(Object.assign({}, parsed, { messages: shown }), { meName: els.importMe.value.trim() || 'You' }) +
      '</ol></div>' +
      (parsed.messages.length > shown.length ? '<p class="proof-more">and ' + (parsed.messages.length - shown.length) + ' more lines</p>' : '');
  }

  function onRawChanged() {
    els.importError.textContent = '';
    syncImport();
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, els.rawInput.value.length > 20000 ? 500 : 150);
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
      // A NUL byte means this is not text (a zip or photo, say).
      if (text.indexOf('\u0000') !== -1) return toast('That is not a text file. Unzip the export and pick the .txt inside.', true);
      setRawText(text);
    }, function () { toast('Could not read that file.', true); });
  }

  function inferMeKey(data, meName) {
    var marked = data.participants.filter(function (p) { return p.isMe; })[0];
    if (marked) return marked.key;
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

  async function createTranscript() {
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
        els.busyText.textContent = 'The AI is reading the chat… ' + Math.round((Date.now() - started) / 1000) + 's (usually under a minute)';
      };
      var ticker = setInterval(tick, 1000);
      var timeout = setTimeout(function () { controller.abort(); }, AI_TIMEOUT_MS);
      state.abort = controller;
      tick();
      syncImport();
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
        aiProblem = error.name === 'AbortError' ? 'AI stopped.' : error.message;
      }
      clearInterval(ticker);
      clearTimeout(timeout);
      state.abort = null;
      syncImport();
    }

    var data = result ? result.overview : parseLocally(raw);
    if (!data || data.error || !data.stats.totalMessageCount) {
      els.importError.textContent = (aiProblem ? aiProblem + ' ' : '') +
        'No messages could be read. Choose the format by hand, or check that you copied the conversation itself.';
      return;
    }
    if (aiProblem) data.warnings = [aiProblem + ' This was read on your device instead, so check the names.'].concat(data.warnings || []);

    state.data = data;
    state.meName = meName;
    state.meKey = inferMeKey(data, meName);
    state.title = (result && result.title) || defaultTitle(data, state.meKey);
    state.summary = (result && result.summary) || '';
    state.filter = '';
    state.query = '';
    state.lastShare = null;
    saveSettings();
    saveSession();
    els.rawInput.value = '';
    renderDoc({ fresh: true });
    els.main.focus({ preventScroll: true });
  }

  function newChat() {
    showImport({ focus: true });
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

  async function summarise() {
    if (state.summarising) return;
    var data = state.data;
    var button = $('#ai-summary-btn');
    state.summarising = true;
    button.disabled = true;
    button.textContent = 'Sending to AI…';
    try {
      var result = await requestJSON('/api/ai/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: transcriptForAI(data) })
      }, 'The summary could not be written.');
      if (state.data !== data) return;
      state.summary = String(result.summary || '').trim();
      saveSession();
      if (state.view === 'doc') renderDoc();
    } catch (error) {
      toast(error.message, true);
      button.disabled = false;
      button.textContent = 'Summarise with AI';
    } finally {
      state.summarising = false;
    }
  }

  /* ------------------------------------------------------------
     Display settings
     ------------------------------------------------------------ */

  function syncDesign() {
    var current = { 'style-choices': state.style, 'theme-choices': state.theme, 'avatar-choices': state.showAvatars ? 'show' : 'hide' };
    Object.keys(current).forEach(function (id) {
      $$('#' + id + ' button').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-value') === current[id]));
      });
    });
  }

  function commitSettings() {
    saveSettings();
    saveSession();
    applyTheme();
    syncDesign();
    if (state.view === 'doc') renderDoc();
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
        setters[id](button.getAttribute('data-value'));
        commitSettings();
      });
    });
    els.meNameInput.addEventListener('input', function () {
      state.meName = els.meNameInput.value.trim() || 'You';
      commitSettings();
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

  function openShare() {
    els.lockToggle.checked = false;
    els.password.value = els.confirm.value = els.hint.value = '';
    els.expiry.value = '30d';
    setShareMode(state.server.shares === false ? 'file' : 'link');
    els.exportDialog.showModal();
  }

  function setShareMode(mode) {
    state.shareMode = mode;
    $$('[data-mode]').forEach(function (tab) {
      var active = tab.getAttribute('data-mode') === mode;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) $('#share-panel').setAttribute('aria-labelledby', tab.id);
    });
    syncShare();
  }

  function syncShare() {
    var mode = state.shareMode;
    var unavailable = mode === 'link' && state.server.shares === false;
    var locked = els.lockToggle.checked && mode !== 'print';
    var total = count(state.data.stats.totalMessageCount, 'message');
    var filtered = !!(state.filter || state.query.trim());
    els.shareIntro.textContent = {
      link: unavailable ? 'Links are not set up on this server. Use a file instead.' : 'Upload a read-only copy and get a link to it.',
      file: 'Download one HTML file that opens offline. Nothing is uploaded.',
      print: 'Opens your browser’s print window. Choose “Save as PDF” there for a PDF.'
    }[mode];
    els.shareScope.textContent = mode === 'print' && filtered
      ? 'Prints only what is showing now: ' + ChatRenderer.countVisible(state.data, viewOptions()) + ' of ' + total + '.'
      : 'Includes the whole chat (' + total + ') and your summary' + (filtered ? ', not just what your filter shows.' : '.');
    els.expiryField.hidden = mode !== 'link' || unavailable;
    els.lockRow.hidden = mode === 'print' || unavailable;
    els.lockFields.hidden = !locked || unavailable;
    els.exportError.textContent = '';
    var share = mode === 'link' ? state.lastShare : null;
    els.shareResult.hidden = !share;
    if (share) {
      els.shareUrl.value = share.url;
      els.openLink.href = share.url;
      els.shareNote.textContent = (share.protected ? 'Password required. ' : 'Anyone with this link can read it. ') +
        (share.expiresAt ? 'Expires ' + new Date(share.expiresAt).toLocaleDateString(undefined, { dateStyle: 'long' }) + '.' : 'Stays until you delete it.') +
        ' Keep the delete link if you may want to remove it later: closing this tab forgets it.';
      els.nativeShare.hidden = !navigator.share;
    }
    els.shareGo.disabled = unavailable;
    els.shareGo.textContent = mode === 'link' ? (share ? 'Create another link' : 'Create link') : mode === 'file' ? 'Download file' : 'Print';
  }

  /* Returns '' when no password was asked for, null when the fields are wrong. */
  function readPassword() {
    if (!els.lockToggle.checked) return '';
    var password = els.password.value;
    var hint = els.hint.value.trim().toLowerCase();
    var problem = !password ? 'Enter a password, or untick the box.'
      : password !== els.confirm.value ? 'The two passwords are different.'
        : password.length > 3 && hint.indexOf(password.toLowerCase()) !== -1 ? 'The hint gives away the password.'
          : '';
    els.exportError.textContent = problem;
    return problem ? null : password;
  }

  async function runShare() {
    if (state.shareMode === 'print') {
      els.exportDialog.close();
      window.print();
      return;
    }
    els.exportError.textContent = '';
    var password = readPassword();
    if (password === null) return;
    var mode = state.shareMode;
    els.shareGo.disabled = true;
    els.shareGo.textContent = mode === 'link' ? 'Uploading…' : 'Preparing…';
    try {
      if (mode === 'link') await createLink(password);
      else await downloadFile(password);
      syncShare();
    } catch (error) {
      syncShare();
      els.exportError.textContent = error.message;
    }
  }

  async function createLink(password) {
    var data = state.data;
    var result = await requestJSON('/api/shares', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: state.title,
        summary: state.summary,
        data: data,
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
    if (state.data !== data) return;
    state.lastShare = {
      id: result.id, token: result.manageToken, url: result.url,
      protected: result.protected, expiresAt: result.expiresAt
    };
    saveSessionNow();
    els.password.value = els.confirm.value = '';
    els.shareResult.hidden = false;
    els.shareResult.scrollIntoView({ block: 'nearest' });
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

  /* #delete=<id>.<token> lets the owner revoke from any device. The fragment
     is never sent to the server, and is removed from the address bar at once. */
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

  async function downloadFile(password) {
    var sheet = ChatRenderer.renderSheet(state.data, viewOptions({ filter: '', query: '', interactive: false, links: false }));
    var css = await inlineCss(sheet);
    var name = 'protected-transcript.html';
    var html;
    if (password) {
      html = await protectedDocument(await encryptPayload({ title: state.title, html: sheet }, password), els.hint.value.trim(), css);
    } else {
      name = (state.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'transcript') + '.html';
      html = exportDocument(state.title + ' — Chatframe', css, sheet, "'none'");
    }
    var url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    els.exportDialog.close();
    toast('Downloaded ' + name);
  }

  function bytesToBase64(bytes) {
    var binary = '';
    for (var i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  /* The stylesheet with its fonts embedded, so the file needs no network. */
  async function inlineCss(content) {
    var load = async function (url) {
      var response = await fetch(url);
      if (!response.ok) throw new Error('Could not load the page styles. Reload and try again.');
      return response;
    };
    var css = await (await load('/app.css')).text();
    var needsExtended = /[\u0100-\u024f\u1e00-\u1eff]/.test(content);
    for (var i = 0; i < FONT_FILES.length; i++) {
      var file = FONT_FILES[i][0];
      if (FONT_FILES[i][1] && !needsExtended) continue;
      var bytes = new Uint8Array(await (await load(file)).arrayBuffer());
      // The minifier may drop the quotes around the URL.
      css = css.replace(new RegExp('url\\(["\']?' + file.replace(/\./g, '\\.') + '["\']?\\)'), 'url(data:font/woff2;base64,' + bytesToBase64(bytes) + ')');
    }
    // Drop faces that were not embedded; the file may not reach for them.
    return css.replace(/@font-face\s*\{[^}]*url\(["']?\/fonts\/[^}]*\}/g, '');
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
    // Runs inside the downloaded file. The payload is base64 only.
    var script = '(' + unlockFile.toString() + ')(' + JSON.stringify(payload) + ',' + PBKDF2_ITERATIONS + ');';
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
    var body = '<div id="content" hidden></div>' +
      '<main class="gate" id="gate"><div class="gate-card">' +
      '<div class="brand">' + ChatRenderer.brandMark + '<span>Chatframe</span></div>' +
      '<h1>This conversation is locked</h1>' +
      '<form id="unlock-form"><label for="gate-password">Password</label>' +
      '<input class="input" id="gate-password" type="password" maxlength="200" autocomplete="current-password" required autofocus>' +
      '<button class="btn btn-primary">Open conversation</button></form>' +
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
    els.lockFields.addEventListener('submit', function (event) {
      event.preventDefault();
      runShare();
    });
    els.lockFields.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        runShare();
      }
    });
    els.shareGo.addEventListener('click', runShare);
    $('#copy-link').addEventListener('click', function () { copyText(els.shareUrl.value, 'Link copied.', els.shareUrl); });
    $('#copy-manage').addEventListener('click', function () {
      var share = state.lastShare;
      copyText(location.origin + '/#delete=' + share.id + '.' + share.token, 'Delete link copied. Keep it private.');
    });
    els.nativeShare.addEventListener('click', function () {
      navigator.share({ url: state.lastShare.url }).catch(function () { /* closed by the user */ });
    });
    $('#delete-link').addEventListener('click', async function (event) {
      var button = event.currentTarget;
      if (button.textContent !== 'Really delete?') {
        button.textContent = 'Really delete?';
        setTimeout(function () { button.textContent = 'Delete now'; }, 4000);
        return;
      }
      button.textContent = 'Delete now';
      if (await deleteLink(state.lastShare)) syncShare();
    });
  }

  /* ------------------------------------------------------------
     Boot
     ------------------------------------------------------------ */

  function bindEvents() {
    els.themeBtn.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveSettings();
      applyTheme();
    });
    els.brandLink.addEventListener('click', function (event) {
      event.preventDefault();
      if (state.data && state.view === 'import' && !state.abort) renderDoc({ fresh: true });
      else window.scrollTo({ top: 0 });
    });
    els.newBtn.addEventListener('click', newChat);
    els.importBack.addEventListener('click', function () { renderDoc({ fresh: true }); });
    els.createBtn.addEventListener('click', createTranscript);
    $('#cancel-ai').addEventListener('click', function () { if (state.abort) state.abort.abort(); });
    els.uploadBtn.addEventListener('click', function () { els.fileInput.click(); });
    els.fileInput.addEventListener('change', function () {
      readTextFile(els.fileInput.files[0]);
      els.fileInput.value = '';
    });
    els.rawInput.addEventListener('input', onRawChanged);
    els.rawInput.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        createTranscript();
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
    els.pasteWell.addEventListener('dragleave', function () { els.pasteWell.classList.remove('is-dragging'); });
    els.pasteWell.addEventListener('drop', function (event) {
      event.preventDefault();
      els.pasteWell.classList.remove('is-dragging');
      if (state.abort) return;
      var file = event.dataTransfer.files[0];
      if (file) readTextFile(file);
      else setRawText(event.dataTransfer.getData('text/plain'));
    });
    // A file dropped beside the box must not navigate away from the app.
    ['dragover', 'drop'].forEach(function (name) {
      window.addEventListener(name, function (event) { event.preventDefault(); });
    });

    els.manageDelete.addEventListener('click', async function () {
      if (await deleteLink(state.manage)) els.managePanel.hidden = true;
    });
    $('#manage-cancel').addEventListener('click', function () { els.managePanel.hidden = true; });

    $$('dialog').forEach(function (dialog) {
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) dialog.close();
      });
    });
    $$('[data-close]').forEach(function (button) {
      button.addEventListener('click', function () { document.getElementById(button.getAttribute('data-close')).close(); });
    });

    bindDocEvents();
    bindDesign();
    bindShare();
    window.addEventListener('hashchange', readManageLink);
    window.addEventListener('pagehide', saveSessionNow);
    // Unfiltered print output is easy to get wrong silently, so say what is hidden.
    window.addEventListener('beforeprint', function () {
      if (state.filter || state.query) toast('Printing only the filtered lines.');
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
    } else if (state.server.ai && !document.activeElement.closest('[contenteditable], #search')) {
      renderDoc();
    }
  }

  function init() {
    var ids = {
      main: 'main', docView: 'doc-view', importView: 'import-view', docActions: 'doc-actions', themeBtn: 'theme-btn',
      brandLink: 'brand-link', designBtn: 'design-btn', newBtn: 'new-btn', exportBtn: 'export-btn', importBack: 'import-back',
      rawInput: 'raw-input', pasteWell: 'paste-well', detect: 'detect-label', charCount: 'char-count', clearRaw: 'clear-raw',
      uploadBtn: 'upload-btn', fileInput: 'file-input', importMe: 'import-me', formatSelect: 'format-select', useAI: 'use-ai-toggle',
      aiDesc: 'ai-desc', busy: 'busy', busyText: 'busy-text', importError: 'import-error', createBtn: 'create-btn',
      draftNote: 'draft-note', proof: 'proof', managePanel: 'manage-panel', manageDelete: 'manage-delete',
      designDialog: 'design-dialog', meNameInput: 'me-name-input', exportDialog: 'export-dialog', shareIntro: 'share-intro',
      shareScope: 'share-scope', expiryField: 'expiry-field', expiry: 'expiry-select', lockRow: 'lock-row',
      lockToggle: 'lock-toggle', lockFields: 'lock-fields', password: 'export-password', confirm: 'export-confirm',
      hint: 'export-hint', exportError: 'export-error', shareResult: 'share-result', shareUrl: 'share-url',
      shareNote: 'share-result-note', openLink: 'open-link', nativeShare: 'native-share', shareGo: 'share-go', toast: 'toast'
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
    // An earlier build kept these; neither is used any more.
    writeStored('localStorage', 'chatframe.ai.v1', null);
    writeStored('sessionStorage', 'chatframe.session.v2', null);
    checkServer();
  }

  init();
})();
