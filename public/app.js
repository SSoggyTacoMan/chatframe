/* Chatframe app — local-first chat importer, document view and exporter. */
(function () {
  'use strict';

  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var $$ = function (selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); };

  var SETTINGS_KEY = 'chatframe.settings.v1';
  var OLD_AI_KEY = 'chatframe.ai.v1';
  var SESSION_KEY = 'chatframe.session.v3';
  var LEGACY_SESSION_KEY = 'chatframe.session.v2';
  var OLD_SESSION_KEYS = ['chatframe.session.v1'];
  var PBKDF2_ITERATIONS = 600000;
  var AI_TIMEOUT_MS = 65000;
  var AI_PARSE_TIMEOUT_MS = 95000;
  var AI_MAX_CHARS = 60000;
  var MAX_RAW_CHARS = 200000;
  var appCssPromise = null;

  var state = {
    view: 'doc',
    data: null,
    title: '',
    summary: '',
    meName: 'You',
    theme: 'light',
    style: 'bubbles',
    showAvatars: true,
    meKey: '',
    filter: null,
    raw: '',
    backend: null,
    shares: null,
    ai: { available: null, model: '' },
    shareMode: 'link',
    useAI: true,
    importing: false,
    aiLoading: false,
    lastShare: null
  };

  var els = {};
  var sessionTimer = null;
  var toastTimer = null;
  var detectTimer = null;

  function init() {
    cacheElements();
    hydrateIcons(document);
    loadSettings();
    applyTheme();
    bindEvents();

    var restored = restoreSession();
    if (restored) {
      renderDoc({ scroll: false });
    } else {
      showImport({ focus: false });
    }
    checkHealth();
  }

  function cacheElements() {
    els.docView = $('#doc-view');
    els.docMount = $('#doc-mount');
    els.importView = $('#import-view');
    els.importBack = $('#import-back');
    els.docActions = $('#doc-actions');
    els.themeBtn = $('#theme-btn');
    els.designBtn = $('#design-btn');
    els.exportBtn = $('#export-btn');
    els.newBtn = $('#new-btn');
    els.brandLink = $('#brand-link');
    els.rawInput = $('#raw-input');
    els.pasteWell = $('#paste-well');
    els.detectBadge = $('#detect-badge');
    els.detectLabel = $('#detect-label');
    els.pasteFormat = $('#paste-format');
    els.charCount = $('#char-count');
    els.importMe = $('#import-me');
    els.formatSelect = $('#format-select');
    els.createBtn = $('#create-btn');
    els.uploadBtn = $('#upload-btn');
    els.fileInput = $('#file-input');
    els.importMicroText = $('#import-micro-text');
    els.useAIToggle = $('#use-ai-toggle');
    els.useAITitle = $('#use-ai-title');
    els.aiImportDesc = $('#ai-import-desc');
    els.importStatus = $('#import-status');
    els.importStatusText = $('#import-status-text');
    els.importError = $('#import-error');
    els.clearRaw = $('#clear-raw');
    els.createLabel = $('#create-label');
    els.useAIRow = $('.use-ai-row');
    els.createIcon = els.createBtn ? $('[data-icon]', els.createBtn) : null;
    els.designDialog = $('#design-dialog');
    els.themeChoices = $('#theme-choices');
    els.styleChoices = $('#style-choices');
    els.avatarChoices = $('#avatar-choices');
    els.meNameInput = $('#me-name-input');
    els.exportDialog = $('#export-dialog');
    els.shareTabs = $$('.share-tab');
    els.shareLinkPanel = $('#share-link-panel');
    els.shareFilePanel = $('#share-file-panel');
    els.shareTargetLabel = $('#share-target-label');
    els.shareTargetSub = $('#share-target-sub');
    els.shareProtectedTag = $('#share-protected-tag');
    els.shareServerNote = $('#share-server-note');
    els.shareResult = $('#share-result');
    els.shareResultHead = $('#share-result-head');
    els.shareResultStatus = $('#share-result-status');
    els.shareManage = $('#share-manage');
    els.deleteLink = $('#delete-link');
    els.deleteConfirm = $('#delete-confirm');
    els.deleteConfirmBtn = $('#delete-confirm-btn');
    els.deleteCancelBtn = $('#delete-cancel-btn');
    els.shareUrl = $('#share-url');
    els.copyLinkBtn = $('#copy-link');
    els.openLink = $('#open-link');
    els.shareResultNote = $('#share-result-note');
    els.lockToggle = $('#lock-toggle');
    els.lockSub = $('#lock-sub');
    els.lockFields = $('#lock-fields');
    els.exportPassword = $('#export-password');
    els.exportConfirm = $('#export-confirm');
    els.exportHint = $('#export-hint');
    els.exportError = $('#export-error');
    els.exportFileLabel = $('#export-file-label');
    els.exportNote = $('#export-note');
    els.createLinkBtn = $('#create-link-btn');
    els.downloadBtn = $('#download-btn');
    els.printBtn = $('#print-btn');
    els.toast = $('#toast');
    els.toastIcon = $('#toast-icon');
    els.toastText = $('#toast-text');
  }

  /* ------------------------------------------------------------
     Icons + settings
     ------------------------------------------------------------ */

  function hydrateIcons(root) {
    $$('[data-icon]', root).forEach(function (el) {
      var size = parseInt(el.getAttribute('data-icon-size'), 10) || 15;
      el.innerHTML = ChatRenderer.icon(el.getAttribute('data-icon'), size);
    });
  }

  function setIcon(el, name) {
    if (!el) return;
    el.setAttribute('data-icon', name);
    var size = parseInt(el.getAttribute('data-icon-size'), 10) || 15;
    el.innerHTML = ChatRenderer.icon(name, size);
  }

  function readJSON(store, key, fallback) {
    try {
      var raw = store.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (err) {
      return fallback;
    }
  }

  function writeJSON(store, key, value) {
    try {
      store.setItem(key, JSON.stringify(value));
      return true;
    } catch (err) {
      return false;
    }
  }

  function loadSettings() {
    var s = readJSON(localStorage, SETTINGS_KEY, {}) || {};
    var storedTheme = s.theme === 'dark' || s.theme === 'midnight' ? 'dark' : s.theme === 'light' ? 'light' : '';
    var prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    state.theme = storedTheme || (prefersDark ? 'dark' : 'light');
    state.style = s.style === 'feed' ? 'feed' : 'bubbles';
    state.showAvatars = s.avatars !== false;
    state.meName = typeof s.meName === 'string' && s.meName.trim() ? s.meName.trim() : 'You';
    // An earlier build stored a browser-side AI key and a demo transcript.
    // Remove both now that AI runs on the server and no demo is included.
    try { localStorage.removeItem(OLD_AI_KEY); } catch (err) { /* ignore */ }
    OLD_SESSION_KEYS.forEach(function (key) {
      try { sessionStorage.removeItem(key); } catch (err) { /* ignore */ }
    });
  }

  function saveSettings() {
    writeJSON(localStorage, SETTINGS_KEY, {
      theme: state.theme,
      style: state.style,
      avatars: state.showAvatars,
      meName: state.meName
    });
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var meta = $('meta[name="theme-color"]');
    if (meta) {
      var bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      if (bg) meta.setAttribute('content', bg);
    }
    if (els.themeBtn) {
      setIcon($('[data-icon]', els.themeBtn), state.theme === 'dark' ? 'sun' : 'moon');
      els.themeBtn.setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }
    syncThemeControls();
  }

  /* ------------------------------------------------------------
     Session
     ------------------------------------------------------------ */

  function restoreSession() {
    var s = readJSON(sessionStorage, SESSION_KEY, null);
    if (!s) s = readJSON(sessionStorage, LEGACY_SESSION_KEY, null);
    if (!s || s.version !== 1 || !s.data || !Array.isArray(s.data.messages) || !s.data.messages.length) {
      return false;
    }
    if (!s.data.participants || !s.data.stats) return false;
    state.title = typeof s.title === 'string' && s.title.trim() ? s.title.trim() : 'Conversation';
    state.summary = typeof s.summary === 'string' ? s.summary : '';
    state.meName = typeof s.meName === 'string' && s.meName.trim() ? s.meName.trim() : state.meName;
    state.raw = typeof s.raw === 'string' ? s.raw : '';
    state.meKey = typeof s.meKey === 'string' ? s.meKey : '';
    state.lastShare = normalizeLastShare(s.lastShare);
    state.filter = null;
    try {
      // Rebuild normalizes aliases and stats, including sessions saved
      // before duplicate-name merging existed.
      state.data = ChatParser.rebuild(s.data, { meName: state.meName });
    } catch (err) {
      return false;
    }
    try { sessionStorage.removeItem(LEGACY_SESSION_KEY); } catch (err) { /* ignore */ }
    saveSessionNow();
    return true;
  }

  function scheduleSessionSave() {
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(saveSessionNow, 350);
  }

  function saveSessionNow() {
    clearTimeout(sessionTimer);
    if (!state.data) return;
    writeJSON(sessionStorage, SESSION_KEY, {
      version: 1,
      data: state.data,
      title: state.title,
      summary: state.summary,
      meName: state.meName,
      meKey: state.meKey,
      raw: state.raw,
      lastShare: state.lastShare,
      savedAt: Date.now()
    });
  }

  function normalizeLastShare(value) {
    if (!value || typeof value !== 'object') return null;
    if (typeof value.id !== 'string' || !/^[A-Za-z0-9_-]{8,32}$/.test(value.id)) return null;
    if (typeof value.token !== 'string' || value.token.length < 16 || value.token.length > 200) return null;
    if (typeof value.url !== 'string' || !value.url || value.url.length > 500) return null;
    return {
      id: value.id,
      token: value.token,
      url: value.url,
      protected: !!value.protected,
      createdAt: typeof value.createdAt === 'string' ? value.createdAt : ''
    };
  }

  /* ------------------------------------------------------------
     Rendering
     ------------------------------------------------------------ */

  function viewOptions() {
    return {
      title: state.title,
      summary: state.summary,
      meName: state.meName,
      meKey: state.meKey || '',
      style: state.style,
      avatars: state.showAvatars,
      filter: state.filter,
      interactive: true,
      aiAvailable: state.ai.available === true,
      links: true
    };
  }

  function renderDoc(options) {
    if (!state.data) {
      showImport({ focus: false });
      return;
    }
    state.view = 'doc';
    els.importView.hidden = true;
    els.docView.hidden = false;
    els.docMount.innerHTML = ChatRenderer.renderSheet(state.data, viewOptions());
    els.docActions.hidden = false;
    syncTopbar();
    if (options && options.scroll) window.scrollTo(0, 0);
  }

  function syncTopbar() {
    if (state.view === 'doc') document.title = (state.title || 'Conversation') + ' · Chatframe';
  }

  function showImport(options) {
    state.view = 'import';
    els.docView.hidden = true;
    els.importView.hidden = false;
    els.docActions.hidden = true;
    els.importBack.hidden = !state.data;
    els.importMe.value = state.meName && state.meName !== 'You' ? state.meName : '';
    setImportError('');
    document.title = 'Chatframe — turn chat exports into readable pages';
    updateImportUI();
    window.scrollTo(0, 0);
    var shouldFocus = !options || options.focus !== false;
    if (shouldFocus) {
      setTimeout(function () {
        if (!els.rawInput.value.trim()) {
          els.rawInput.focus({ preventScroll: true });
        } else {
          els.rawInput.focus({ preventScroll: true });
          els.rawInput.select();
        }
      }, 40);
    }
  }

  function syncThemeControls() {
    if (!els.themeChoices) return;
    $$('[data-theme-choice]', els.themeChoices).forEach(function (button) {
      button.classList.toggle('is-active', button.getAttribute('data-theme-choice') === state.theme);
    });
  }

  function syncDesignControls() {
    syncThemeControls();
    if (els.styleChoices) {
      $$('.style-choice', els.styleChoices).forEach(function (button) {
        button.classList.toggle('is-active', button.getAttribute('data-style-choice') === state.style);
      });
    }
    if (els.avatarChoices) {
      $$('[data-avatar-choice]', els.avatarChoices).forEach(function (button) {
        button.classList.toggle('is-active', (button.getAttribute('data-avatar-choice') === 'show') === state.showAvatars);
      });
    }
    if (els.meNameInput) els.meNameInput.value = state.meName;
  }

  /* ------------------------------------------------------------
     Toast + dialogs
     ------------------------------------------------------------ */

  function showToast(message, type) {
    if (!els.toast) return;
    clearTimeout(toastTimer);
    els.toast.classList.remove('is-visible', 'is-error');
    void els.toast.offsetWidth;
    setIcon(els.toastIcon, type === 'error' ? 'alert' : 'check');
    els.toastText.textContent = message;
    if (type === 'error') els.toast.classList.add('is-error');
    els.toast.classList.add('is-visible');
    toastTimer = setTimeout(function () {
      els.toast.classList.remove('is-visible');
    }, Math.max(3000, Math.min(7500, message.length * 70)));
  }

  function openDialog(dialog) {
    if (!dialog) return;
    $$('dialog[open]').forEach(function (other) {
      if (other !== dialog) other.close();
    });
    if (!dialog.open) dialog.showModal();
  }

  function bindDialogDismissal() {
    $$('dialog').forEach(function (dialog) {
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) dialog.close();
      });
    });
    $$('[data-close]').forEach(function (button) {
      button.addEventListener('click', function () {
        var dialog = document.getElementById(button.getAttribute('data-close'));
        if (dialog) dialog.close();
      });
    });
  }

  /* ------------------------------------------------------------
     Events
     ------------------------------------------------------------ */

  function bindEvents() {
    els.newBtn.addEventListener('click', showImport);
    els.themeBtn.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      saveSettings();
      syncDesignControls();
    });
    els.brandLink.addEventListener('click', function (event) {
      event.preventDefault();
      if (state.view === 'import') {
        if (state.data) renderDoc({ scroll: true });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    els.importBack.addEventListener('click', function () {
      if (state.data) renderDoc({ scroll: true });
    });
    els.designBtn.addEventListener('click', openDesign);
    els.exportBtn.addEventListener('click', openExport);
    els.createBtn.addEventListener('click', createOverview);
    els.uploadBtn.addEventListener('click', function () { els.fileInput.click(); });
    els.fileInput.addEventListener('change', onFilePicked);
    els.formatSelect.addEventListener('change', function () {
      setImportError('');
      updateDetection();
    });
    els.rawInput.addEventListener('input', function () {
      setImportError('');
      queueDetection();
    });
    els.clearRaw.addEventListener('click', function () {
      els.rawInput.value = '';
      setImportError('');
      updateImportUI();
      els.rawInput.focus();
    });
    els.useAIToggle.addEventListener('change', function () {
      state.useAI = els.useAIToggle.checked;
      setImportError('');
      updateImportUI();
    });
    els.rawInput.addEventListener('keydown', function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        createOverview();
      }
    });

    bindPasteWellDrop();
    bindDocEvents();
    bindDialogDismissal();
    bindDesignDialog();
    bindExportDialog();

    window.addEventListener('pagehide', function () {
      if (state.data) saveSessionNow();
    });
  }

  function bindDocEvents() {
    els.docMount.addEventListener('click', function (event) {
      var clear = event.target.closest('#clear-filter');
      if (clear) {
        state.filter = null;
        renderDoc();
        return;
      }
      var chip = event.target.closest('[data-filter]');
      if (chip) {
        var key = chip.getAttribute('data-filter');
        state.filter = state.filter === key ? null : key;
        renderDoc();
        return;
      }
      var aiButton = event.target.closest('#ai-summary-btn');
      if (aiButton) {
        requestSummary();
      }
    });

    els.docMount.addEventListener('change', function (event) {
      if (event.target.id === 'you-select') {
        state.meKey = event.target.value || '';
        scheduleSessionSave();
        renderDoc();
        return;
      }
      if (event.target.hasAttribute('data-assign')) {
        assignContext(event.target.getAttribute('data-assign'), event.target.value);
      }
    });

    els.docMount.addEventListener('input', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (editable.getAttribute('data-edit') === 'title') {
        state.title = editable.textContent.replace(/\s+/g, ' ').trimStart();
        document.title = (state.title || 'Conversation') + ' · Chatframe';
        scheduleSessionSave();
      } else {
        state.summary = editable.innerText.replace(/\n{3,}/g, '\n\n');
        editable.classList.toggle('is-empty', !state.summary.trim());
        scheduleSessionSave();
      }
    });

    els.docMount.addEventListener('focusout', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (editable.getAttribute('data-edit') === 'title') {
        state.title = editable.textContent.replace(/\s+/g, ' ').trim();
        if (!state.title) {
          state.title = 'Conversation';
          editable.textContent = state.title;
        }
        document.title = state.title + ' · Chatframe';
      } else {
        state.summary = editable.innerText.trim();
        editable.classList.toggle('is-empty', !state.summary);
        if (!state.summary) editable.innerHTML = '';
      }
      scheduleSessionSave();
    });

    els.docMount.addEventListener('keydown', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      if (event.key === 'Escape') {
        editable.blur();
        return;
      }
      if (event.key === 'Enter' && editable.getAttribute('data-edit') === 'title') {
        event.preventDefault();
        editable.blur();
      }
    });

    els.docMount.addEventListener('paste', function (event) {
      var editable = event.target.closest('[data-edit]');
      if (!editable) return;
      event.preventDefault();
      var text = (event.clipboardData || window.clipboardData).getData('text');
      if (editable.getAttribute('data-edit') === 'title') text = text.replace(/\s+/g, ' ');
      if (document.execCommand) document.execCommand('insertText', false, text);
    });
  }

  function openDesign() {
    syncDesignControls();
    openDialog(els.designDialog);
  }

  function commitMeName() {
    var value = els.meNameInput.value.trim() || 'You';
    if (value !== state.meName) {
      state.meName = value;
      saveSettings();
      renderDoc();
    }
    els.meNameInput.value = state.meName;
  }

  function bindDesignDialog() {
    els.themeChoices.addEventListener('click', function (event) {
      var choice = event.target.closest('[data-theme-choice]');
      if (!choice) return;
      state.theme = choice.getAttribute('data-theme-choice') === 'dark' ? 'dark' : 'light';
      applyTheme();
      saveSettings();
      syncDesignControls();
    });

    els.styleChoices.addEventListener('click', function (event) {
      var choice = event.target.closest('[data-style-choice]');
      if (!choice) return;
      state.style = choice.getAttribute('data-style-choice') === 'feed' ? 'feed' : 'bubbles';
      saveSettings();
      renderDoc();
      syncDesignControls();
    });

    els.avatarChoices.addEventListener('click', function (event) {
      var choice = event.target.closest('[data-avatar-choice]');
      if (!choice) return;
      state.showAvatars = choice.getAttribute('data-avatar-choice') !== 'hide';
      saveSettings();
      renderDoc();
      syncDesignControls();
    });

    els.meNameInput.addEventListener('change', commitMeName);
    els.meNameInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        els.meNameInput.blur();
      }
    });
    els.designDialog.addEventListener('close', function () {
      if (els.meNameInput.value.trim() && els.meNameInput.value.trim() !== state.meName) {
        commitMeName();
      }
    });
  }

  /* ------------------------------------------------------------
     Import
     ------------------------------------------------------------ */

  function queueDetection() {
    clearTimeout(detectTimer);
    detectTimer = setTimeout(updateImportUI, 120);
  }

  function aiState(rawLength) {
    var available = state.ai.available === true;
    var requested = available && state.useAI;
    var tooLong = requested && rawLength > AI_MAX_CHARS;
    return {
      available: available,
      checking: state.ai.available === null,
      requested: requested,
      tooLong: tooLong,
      useAI: requested && !tooLong
    };
  }

  function setImportError(message) {
    if (!els.importError) return;
    els.importError.textContent = message || '';
  }

  function updateImportUI() {
    var ai = aiState(els.rawInput.value.length);

    els.useAIToggle.disabled = !ai.available || state.importing;
    els.useAIToggle.checked = ai.requested;
    if (els.useAIRow) els.useAIRow.classList.toggle('is-disabled', !ai.available || state.importing);

    if (ai.available) {
      if (ai.tooLong) {
        els.useAITitle.textContent = 'Too long for AI';
        els.aiImportDesc.textContent = 'This export is over the 60,000 character AI limit, so the built-in parser will be used.';
      } else if (ai.requested) {
        els.useAITitle.textContent = 'AI will rebuild the chat';
        els.aiImportDesc.textContent = 'Speakers, reply quotes, timestamps and system events are restored by the server’s AI.';
      } else {
        els.useAITitle.textContent = 'Use the built-in parser';
        els.aiImportDesc.textContent = 'Local parsing. Nothing leaves the browser, but messy exports can lose structure.';
      }
    } else if (ai.checking) {
      els.useAITitle.textContent = 'Checking the AI server…';
      els.aiImportDesc.textContent = 'You can still create the overview with the built-in parser.';
    } else {
      els.useAITitle.textContent = 'Built-in parser';
      els.aiImportDesc.textContent = 'AI is not enabled on this server. Parsing stays in your browser.';
    }

    els.createLabel.textContent = state.importing
      ? 'Reading…'
      : (ai.useAI ? 'Restore with AI' : (ai.tooLong ? 'Create with parser' : 'Create overview'));
    els.formatSelect.disabled = ai.useAI || state.importing;
    els.importStatus.hidden = !state.importing;

    var micro;
    if (ai.tooLong) {
      micro = 'This export is over the AI limit, so it is parsed locally in this browser.';
    } else if (ai.useAI) {
      micro = 'With AI on, the raw chat is sent to the AI on this server when you press restore.';
    } else {
      micro = 'Parsed locally in this browser. No account, no upload, no tracking.';
    }
    if (state.data) {
      micro += ' Creating a new overview replaces the current draft in this tab.';
    }
    els.importMicroText.textContent = micro;

    updateDetection();
  }

  function updateDetection() {
    var raw = els.rawInput.value;
    var chars = raw.length;
    var ai = aiState(chars);
    els.charCount.textContent = new Intl.NumberFormat('en-US').format(chars) + (chars === 1 ? ' character' : ' characters');
    els.createBtn.disabled = state.importing || !raw.trim();
    els.clearRaw.hidden = !raw.trim() || state.importing;
    els.detectBadge.classList.remove('is-ok', 'is-unknown');

    if (!raw.trim()) {
      els.detectLabel.textContent = 'Waiting for text';
      els.pasteFormat.textContent = ai.useAI ? 'AI will rebuild the chat' : 'Auto-detect';
      return;
    }

    if (ai.tooLong) {
      els.detectLabel.textContent = 'Too long for AI';
      els.detectBadge.classList.add('is-unknown');
      els.pasteFormat.textContent = 'Built-in parser · over 60,000 characters';
      return;
    }

    if (ai.useAI) {
      els.detectLabel.textContent = 'AI structure';
      els.detectBadge.classList.add('is-ok');
      els.pasteFormat.textContent = 'AI will find speakers + replies';
      return;
    }

    var manual = els.formatSelect.value;
    if (manual !== 'auto') {
      var option = els.formatSelect.options[els.formatSelect.selectedIndex];
      els.detectLabel.textContent = 'Using ' + option.textContent;
      els.detectBadge.classList.add('is-ok');
      els.pasteFormat.textContent = option.textContent + ' selected';
      return;
    }

    var result = ChatParser.detect(raw);
    if (result.label === 'Unknown' || result.score < 2) {
      els.detectLabel.textContent = 'Format not sure';
      els.detectBadge.classList.add('is-unknown');
      els.pasteFormat.textContent = 'Auto-detect';
    } else {
      els.detectLabel.textContent = result.label + ' detected';
      els.detectBadge.classList.add('is-ok');
      els.pasteFormat.textContent = 'Auto-detect · ' + result.label;
    }
  }

  function setImportBusy(busy, text) {
    state.importing = busy;
    els.importStatus.hidden = !busy;
    els.createBtn.setAttribute('aria-busy', busy ? 'true' : 'false');
    if (busy) {
      els.importStatusText.textContent = text || 'Reading the raw chat…';
      els.createLabel.textContent = 'Reading…';
      els.createBtn.classList.add('is-loading');
      els.createBtn.disabled = true;
      els.uploadBtn.disabled = true;
      els.rawInput.disabled = true;
      els.importMe.disabled = true;
      els.formatSelect.disabled = true;
      els.useAIToggle.disabled = true;
      els.clearRaw.hidden = true;
      setImportError('');
      if (els.createIcon) setIcon(els.createIcon, 'loader');
    } else {
      els.createBtn.classList.remove('is-loading');
      els.uploadBtn.disabled = false;
      els.rawInput.disabled = false;
      els.importMe.disabled = false;
      if (els.createIcon) setIcon(els.createIcon, 'arrow-up-right');
      updateImportUI();
    }
  }

  async function requestAIParse(raw, meName) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, AI_PARSE_TIMEOUT_MS);
    var response;
    try {
      response = await fetch('/api/ai/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ text: raw, meName: meName }),
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('The AI took too long to read this chat. Try a shorter section.');
      }
      throw new Error('Could not reach the Chatframe server. Start it with npm start and open the app on localhost.');
    } finally {
      clearTimeout(timer);
    }

    var data = null;
    try { data = await response.json(); } catch (err) { data = null; }

    if (!response.ok) {
      var message = (data && data.error) || 'The AI could not rebuild this chat.';
      if (response.status === 404) {
        message = 'The AI endpoint is not available. Start the Chatframe server with npm start.';
      }
      if (response.status === 503) {
        state.ai.available = false;
      }
      var error = new Error(message);
      error.status = response.status;
      throw error;
    }
    if (!data || !data.overview || !data.overview.stats) {
      throw new Error('The AI returned no structured conversation.');
    }
    return data;
  }

  function inferMeKey(data, meName) {
    var marked = (data.participants || []).filter(function (p) { return p.isMe; })[0];
    if (marked) return marked.key;
    var key = ChatParser.nameKey(meName || '');
    if (key && key !== 'you' && (data.participants || []).some(function (p) { return p.key === key; })) {
      return key;
    }
    return '';
  }

  function assignContext(idList, key) {
    if (!state.data || !key) return;
    var participant = (state.data.participants || []).filter(function (p) { return p.key === key; })[0];
    if (!participant) return;
    var wanted = new Set(String(idList).split(',').filter(Boolean));
    state.data.messages.forEach(function (message) {
      if (message.type !== 'context' || !wanted.has(message.id)) return;
      message.type = 'message';
      message.senderRaw = participant.raw || participant.name;
      message.senderKey = participant.key;
      message.time = '';
      message.timeShort = '';
      message.minutes = null;
      message.hasMeridiem = false;
      message.date = '';
      message.dayLabel = '';
      message.quotes = message.quotes || [];
      message.preview = null;
      message.attachment = !!message.attachment;
    });
    state.data = ChatParser.rebuild(state.data, { meName: state.meName });
    var nextMeKey = inferMeKey(state.data, state.meName);
    if (nextMeKey) state.meKey = nextMeKey;
    else if (!(state.data.participants || []).some(function (p) { return p.key === state.meKey; })) state.meKey = '';
    scheduleSessionSave();
    renderDoc();
  }

  function applyOverview(parsed, title, summary, meName, raw) {
    state.data = parsed;
    state.lastShare = null;
    state.meName = meName;
    state.meKey = inferMeKey(parsed, meName);
    state.title = title || defaultTitle(parsed, meName, state.meKey);
    state.summary = summary || '';
    state.raw = raw;
    state.filter = null;
    state.importing = false;
    saveSettings();
    scheduleSessionSave();
    renderDoc({ scroll: true });
  }

  async function createOverview() {
    if (state.importing) return;
    var raw = els.rawInput.value.trim();
    if (raw.length > MAX_RAW_CHARS) {
      raw = raw.slice(0, MAX_RAW_CHARS);
      showToast('That export was very long. Only the first ' + new Intl.NumberFormat('en-US').format(MAX_RAW_CHARS) + ' characters were used.');
    }
    if (!raw) {
      els.rawInput.focus();
      return;
    }
    var meName = els.importMe.value.trim() || 'You';
    var useAI = aiState(raw.length).useAI;
    var aiResult = null;
    var aiError = null;

    if (useAI) {
      setImportBusy(true, 'AI is reading speakers, timestamps and reply quotes…');
      try {
        aiResult = await requestAIParse(raw, meName);
      } catch (err) {
        aiError = err;
        if (err && err.status === 503) {
          state.ai.available = false;
        }
      }
    }

    if (aiResult) {
      setImportBusy(false);
      applyOverview(aiResult.overview, aiResult.title, aiResult.summary, meName, raw);
      var aiCount = aiResult.overview.stats.totalMessageCount || aiResult.overview.stats.messageCount;
      showToast('Restored with AI · ' + aiCount + ' message' + (aiCount === 1 ? '' : 's'));
      return;
    }

    // AI off, unavailable, or unable to read this one: fall back to the
    // built-in parser so the paste still becomes something useful.
    var format = useAI ? 'auto' : els.formatSelect.value;
    var parsed = null;
    try {
      parsed = ChatParser.parse(raw, { format: format, meName: meName });
    } catch (err) {
      parsed = null;
    }
    if (!parsed || parsed.error || !(parsed.stats.totalMessageCount || parsed.stats.messageCount)) {
      setImportBusy(false);
      var fallbackMessage = aiError
        ? aiError.message + ' The built-in parser could not read it either.'
        : ((parsed && parsed.error) || 'No messages found. Try another format or paste more of the chat.');
      setImportError(fallbackMessage);
      els.detectBadge.classList.remove('is-ok');
      els.detectBadge.classList.add('is-unknown');
      els.detectLabel.textContent = 'Could not read this';
      return;
    }

    setImportBusy(false);
    setImportError('');
    applyOverview(parsed, '', '', meName, raw);
    var count = parsed.stats.totalMessageCount || parsed.stats.messageCount;
    if (aiError) {
      showToast('AI couldn’t rebuild this one — used the built-in parser instead.', 'error');
    } else {
      showToast('Overview created · ' + count + ' message' + (count === 1 ? '' : 's'));
    }
  }

  function defaultTitle(data, meName, meKey) {
    var participants = data.participants || [];
    if (participants.length === 2) {
      var other = participants.filter(function (p) {
        return meKey ? p.key !== meKey : !p.isMe;
      })[0];
      if (!other) other = participants[1] || participants[0];
      var name = other && !other.isMe ? capitalize(other.name) : meName;
      if (name) return 'Chat with ' + name;
    }
    if (participants.length > 1 && data.stats.partOfDay) {
      return data.stats.partOfDay + ' group chat';
    }
    return 'New conversation';
  }

  function capitalize(value) {
    var s = String(value || '');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function setRawText(text) {
    if (!text) return;
    if (text.length > MAX_RAW_CHARS) {
      text = text.slice(0, MAX_RAW_CHARS);
      showToast('That file was very large. Only the first ' + new Intl.NumberFormat('en-US').format(MAX_RAW_CHARS) + ' characters were kept.');
    }
    els.rawInput.value = text;
    setImportError('');
    updateImportUI();
    els.rawInput.focus();
  }

  function onFilePicked(event) {
    var file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) readTextFile(file);
  }

  function readTextFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('That file is too large. Keep it under 5 MB.', 'error');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      setRawText(String(reader.result || ''));
      showToast('Text loaded. Check the detected format.');
    };
    reader.onerror = function () {
      showToast('Could not read that file.', 'error');
    };
    reader.readAsText(file);
  }

  function bindPasteWellDrop() {
    ['dragenter', 'dragover'].forEach(function (name) {
      els.pasteWell.addEventListener(name, function (event) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        els.pasteWell.classList.add('is-dragging');
      });
    });
    ['dragleave', 'dragend'].forEach(function (name) {
      els.pasteWell.addEventListener(name, function () {
        els.pasteWell.classList.remove('is-dragging');
      });
    });
    els.pasteWell.addEventListener('drop', function (event) {
      event.preventDefault();
      els.pasteWell.classList.remove('is-dragging');
      var file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) {
        readTextFile(file);
        return;
      }
      var text = event.dataTransfer.getData('text/plain');
      if (text) setRawText(text);
    });
  }

  /* ------------------------------------------------------------
     AI
     ------------------------------------------------------------ */

  function checkHealth() {
    var previousAI = state.ai.available;
    fetch('/api/health', { headers: { Accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error('offline');
        return response.json();
      })
      .then(function (data) {
        state.backend = !!(data && data.backend);
        state.shares = !!(data && data.shares);
        state.ai.available = !!(data && data.ai);
        state.ai.model = (data && data.model) || '';
        if (els.useAIToggle) updateImportUI();
        if (previousAI !== state.ai.available) refreshDocForAI();
        if (els.exportDialog && els.exportDialog.open) syncExportLabels();
      })
      .catch(function () {
        state.backend = false;
        state.shares = false;
        state.ai.available = false;
        if (els.useAIToggle) updateImportUI();
        if (previousAI !== false) refreshDocForAI();
        if (els.exportDialog && els.exportDialog.open) syncExportLabels();
      });
  }

  function refreshDocForAI() {
    if (!state.data || state.view !== 'doc') return;
    var active = document.activeElement;
    if (active && active.closest && active.closest('[contenteditable="true"]')) return;
    renderDoc();
  }

  function requestSummary() {
    if (state.aiLoading) {
      showToast('Still writing the previous overview.');
      return;
    }
    if (!state.data) return;
    if (state.backend === false) {
      showToast('The Chatframe server is not running. Start it with npm start to use AI.', 'error');
      return;
    }
    if (state.ai.available === false) {
      showToast('AI is not configured on this server. Add OPENAI_API_KEY to .env and restart.', 'error');
      return;
    }
    generateSummary();
  }

  function aiNameFor(key, data) {
    var participant = data.participants.filter(function (p) { return p.key === key; })[0];
    if (!participant) return key || 'Unknown';
    if (participant.isMe) return state.meName || 'You';
    return capitalize(participant.name);
  }

  function buildAITranscript(data) {
    var lines = [];
    data.messages.forEach(function (message) {
      if (message.type === 'context') {
        lines.push('[Earlier messages with no speaker labels]\n' + message.text);
        return;
      }
      if (message.type === 'system') {
        var actor = message.actorRaw ? aiNameFor(ChatParser.nameKey(message.actorRaw), data) : '';
        lines.push('[Event] ' + [actor, message.actionText].filter(Boolean).join(' '));
        return;
      }
      var text = message.text || '';
      if (!text && message.attachment) text = '[photo or attachment not included]';
      if (message.preview) text += (text ? ' ' : '') + '[link: ' + message.preview.title + ' — ' + message.preview.domain + ']';
      if (!text) return;
      lines.push((message.time ? '[' + message.time + '] ' : '') + aiNameFor(message.senderKey, data) + ': ' + text);
    });
    var transcript = lines.join('\n');
    if (transcript.length > 20000) {
      transcript = transcript.slice(0, 10000) + '\n\n[Middle of the transcript omitted]\n\n' + transcript.slice(-10000);
    }
    return transcript;
  }

  async function requestAISummary(transcript) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, AI_TIMEOUT_MS);
    var response;
    try {
      response = await fetch('/api/ai/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ transcript: transcript, language: 'auto' }),
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('The AI request took too long. Try again in a moment.');
      }
      throw new Error('Could not reach the Chatframe server. Start it with npm start and open the app on localhost.');
    } finally {
      clearTimeout(timer);
    }

    var data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }

    if (!response.ok) {
      if (response.status === 404) {
        throw new Error('The AI endpoint is not available. Start the Chatframe server with npm start.');
      }
      if (response.status === 503) {
        state.ai.available = false;
      }
      throw new Error((data && data.error) || 'The AI request failed (' + response.status + ').');
    }
    if (!data || !data.summary) {
      throw new Error('The AI server returned an empty overview. Try again.');
    }
    state.ai.available = true;
    if (data.model) state.ai.model = data.model;
    return String(data.summary).trim();
  }

  async function generateSummary() {
    if (state.aiLoading) return;
    if (!state.data) {
      showToast('There is no chat to summarize.', 'error');
      return;
    }
    if (state.ai.available === false) {
      showToast('AI is not configured on this server. Add OPENAI_API_KEY to .env and restart.', 'error');
      return;
    }

    var snapshot = state.data;
    var button = document.getElementById('ai-summary-btn');
    var originalLabel = button ? button.textContent : '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Writing…';
    }
    state.aiLoading = true;

    try {
      var transcript = buildAITranscript(snapshot);
      var summary = await requestAISummary(transcript);
      if (state.data !== snapshot) {
        showToast('The chat changed while the overview was being written. Try again.', 'error');
        return;
      }
      state.summary = summary;
      scheduleSessionSave();
      if (state.view === 'doc') {
        renderDoc();
        showToast('Overview written. Edit it if you like.');
      } else {
        showToast('Overview ready. Go back to the chat to read it.');
      }
    } catch (err) {
      showToast(err && err.message ? err.message : 'The overview could not be written.', 'error');
      if (state.ai.available === false) refreshDocForAI();
      if (button && button.isConnected) {
        button.disabled = false;
        button.textContent = originalLabel;
      }
    } finally {
      state.aiLoading = false;
      if (button && button.isConnected) {
        button.disabled = false;
        if (button.textContent !== originalLabel) button.textContent = originalLabel;
      }
    }
  }

  /* ------------------------------------------------------------
     Share
     ------------------------------------------------------------ */

  function openExport() {
    if (!state.data) return;
    els.lockToggle.checked = false;
    els.lockFields.hidden = true;
    els.exportPassword.value = '';
    els.exportConfirm.value = '';
    els.exportHint.value = '';
    els.exportError.textContent = '';
    els.shareResult.hidden = true;
    els.shareUrl.value = '';
    els.openLink.removeAttribute('href');
    els.shareResultStatus.textContent = '';
    els.shareResultNote.textContent = '';
    resetDeleteState();
    setShareMode(state.shares === false ? 'file' : 'link');
    syncExportLabels();
    if (!state.lastShare) setButtonLabel(els.createLinkBtn, 'Create link');
    openDialog(els.exportDialog);
    if (state.lastShare) showShareResult(state.lastShare, true);
  }

  function showShareResult(share, restored) {
    var url = String(share && share.url || '');
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      try {
        url = new URL(url, window.location.origin).href;
      } catch (error) {
        return;
      }
    }
    els.shareResult.hidden = false;
    els.shareResultHead.textContent = restored ? 'Previous link' : 'Your link is ready';
    els.shareUrl.value = url;
    els.openLink.href = url;
    els.shareResultStatus.textContent = share.protected ? 'Password protected' : 'Anyone with the link';
    els.shareResultNote.textContent = share.protected
      ? 'The password is asked before the page opens.'
      : 'No password. Treat the link like the chat itself.';
    els.shareManage.hidden = !(share && share.token);
    resetDeleteState();
    setButtonLabel(els.createLinkBtn, 'Create a new link');
    if (!restored && els.shareResult.scrollIntoView) {
      els.shareResult.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function resetDeleteState() {
    if (!els.deleteConfirm) return;
    els.deleteConfirm.hidden = true;
    els.deleteLink.hidden = false;
    els.deleteConfirmBtn.disabled = false;
    els.deleteCancelBtn.disabled = false;
  }

  async function deleteShareLink() {
    var share = state.lastShare;
    if (!share || !share.token) return;
    els.deleteConfirmBtn.disabled = true;
    els.deleteCancelBtn.disabled = true;

    try {
      var response = await fetch('/api/shares?id=' + encodeURIComponent(share.id), {
        method: 'DELETE',
        headers: { 'x-share-token': share.token, Accept: 'application/json' }
      });
      var data = null;
      try { data = await response.json(); } catch (error) { data = null; }
      if (response.status === 404) {
        data = { ok: true, alreadyGone: true };
      } else if (!response.ok) {
        throw new Error((data && data.error) || 'The link could not be deleted.');
      }
      state.lastShare = null;
      scheduleSessionSave();
      els.shareResult.hidden = true;
      els.shareUrl.value = '';
      els.openLink.removeAttribute('href');
      setButtonLabel(els.createLinkBtn, 'Create link');
      resetDeleteState();
      showToast(data && data.alreadyGone ? 'That link was already gone.' : 'Share link deleted.');
    } catch (error) {
      resetDeleteState();
      showToast(error && error.message ? error.message : 'The link could not be deleted.', 'error');
    }
  }

  function setShareMode(mode) {
    state.shareMode = mode === 'file' ? 'file' : 'link';
    els.shareTabs.forEach(function (tab) {
      var active = tab.getAttribute('data-share-mode') === state.shareMode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    els.shareLinkPanel.hidden = state.shareMode !== 'link';
    els.shareFilePanel.hidden = state.shareMode !== 'file';
    els.createLinkBtn.hidden = state.shareMode !== 'link';
    els.downloadBtn.hidden = state.shareMode !== 'file';
    syncExportLabels();
  }

  function syncExportLabels() {
    var locked = els.lockToggle.checked;
    var isLink = state.shareMode === 'link';
    var unavailable = state.backend === false || state.shares === false;
    els.lockFields.hidden = !locked;
    els.lockSub.textContent = isLink
      ? 'Require a password before the link opens.'
      : 'Encrypt the file with a password.';
    els.shareTargetLabel.textContent = unavailable
      ? 'Share links are not available here'
      : (locked ? 'A private page on this server' : 'A page on this server');
    els.shareTargetSub.textContent = unavailable
      ? 'The offline file still works.'
      : (locked ? 'A password is required to open it.' : 'Anyone with the link can open it.');
    els.shareProtectedTag.hidden = !locked;
    els.exportFileLabel.textContent = locked ? 'protected-overview.html' : slugify(state.title) + '.html';
    els.exportNote.textContent = isLink
      ? 'The link stays on the server until you delete it.'
      : (locked
        ? 'The file asks for the password before showing anything. The filename stays neutral.'
        : 'A single HTML file with the transcript and design baked in.');
    if (isLink && unavailable) {
      els.shareServerNote.hidden = false;
      els.shareServerNote.innerHTML = state.backend === false
        ? '<strong>The Chatframe server is not running.</strong> Start it with <code>npm start</code> and open <code>http://localhost:3000</code>. The offline file still works.'
        : '<strong>Share storage is not configured on this deployment.</strong> Connect a private Vercel Blob store to the project, or use the offline file.';
    } else {
      els.shareServerNote.hidden = true;
    }
    els.createLinkBtn.disabled = isLink && unavailable;
    els.exportError.textContent = '';
  }

  function bindExportDialog() {
    els.shareTabs.forEach(function (tab) {
      tab.addEventListener('click', function () { setShareMode(tab.getAttribute('data-share-mode')); });
    });
    els.lockToggle.addEventListener('change', function () {
      if (!els.shareResult.hidden) {
        els.shareResult.hidden = true;
        els.shareUrl.value = '';
        setButtonLabel(els.createLinkBtn, 'Create link');
      }
      syncExportLabels();
      if (els.lockToggle.checked) setTimeout(function () { els.exportPassword.focus(); }, 50);
    });
    [els.exportPassword, els.exportConfirm, els.exportHint].forEach(function (el) {
      el.addEventListener('input', function () {
        els.exportError.textContent = '';
        if (!els.shareResult.hidden) {
          els.shareResult.hidden = true;
          els.shareUrl.value = '';
          setButtonLabel(els.createLinkBtn, 'Create link');
        }
      });
    });
    els.createLinkBtn.addEventListener('click', createShareLink);
    els.downloadBtn.addEventListener('click', downloadOverview);
    els.copyLinkBtn.addEventListener('click', copyShareLink);
    els.deleteLink.addEventListener('click', function () {
      els.deleteLink.hidden = true;
      els.deleteConfirm.hidden = false;
      els.deleteConfirmBtn.focus();
    });
    els.deleteCancelBtn.addEventListener('click', function () {
      resetDeleteState();
      els.deleteLink.focus();
    });
    els.deleteConfirmBtn.addEventListener('click', deleteShareLink);
    els.printBtn.addEventListener('click', function () {
      els.exportDialog.close();
      setTimeout(function () { window.print(); }, 80);
    });
  }

  function slugify(value) {
    return String(value || 'chat-overview')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'chat-overview';
  }

  function validatePasswordFields(forFile) {
    var password = els.exportPassword.value;
    if (!password) {
      els.exportError.textContent = 'Enter a password, or turn off password protection.';
      return null;
    }
    if (password !== els.exportConfirm.value) {
      els.exportError.textContent = 'The two passwords do not match.';
      return null;
    }
    var hint = els.exportHint.value.trim();
    if (hint && hint.toLowerCase().indexOf(password.toLowerCase()) !== -1) {
      els.exportError.textContent = 'The hint must not contain the password.';
      return null;
    }
    if (forFile && !(window.crypto && window.crypto.subtle)) {
      els.exportError.textContent = 'Password protection needs a secure browser context. Open the app on localhost or https.';
      return null;
    }
    els.exportError.textContent = '';
    return password;
  }

  function setButtonLabel(button, text) {
    if (!button) return;
    var label = button.querySelector('span:last-child');
    if (label) label.textContent = text;
    else button.textContent = text;
  }

  function renderExportSheet() {
    return ChatRenderer.renderSheet(state.data, {
      title: state.title,
      summary: state.summary,
      meName: state.meName,
      meKey: state.meKey || '',
      style: state.style,
      avatars: state.showAvatars,
      filter: null,
      interactive: false
    });
  }

  async function createShareLink() {
    if (!state.data) return;
    if (state.backend === false || state.shares === false) {
      syncExportLabels();
      return;
    }

    var locked = els.lockToggle.checked;
    var password = locked ? validatePasswordFields(false) : '';
    if (locked && password === null) return;

    var button = els.createLinkBtn;
    var created = false;
    button.disabled = true;
    els.printBtn.disabled = true;
    setButtonLabel(button, 'Creating…');
    els.exportError.textContent = '';
    els.shareResult.hidden = true;

    try {
      var response = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          title: state.title,
          summary: state.summary,
          data: state.data,
          theme: state.theme,
          style: state.style,
          avatars: state.showAvatars,
          meName: state.meName,
          meKey: state.meKey || '',
          password: password,
          hint: els.exportHint.value.trim()
        })
      });

      var data = null;
      try { data = await response.json(); } catch (err) { data = null; }
      if (!response.ok) {
        throw new Error((data && data.error) || 'The share link could not be created.');
      }
      if (!data || !data.url) throw new Error('The server returned no link.');

      created = true;
      state.lastShare = normalizeLastShare({
        id: data.id,
        token: data.manageToken || '',
        url: data.url,
        protected: !!data.protected,
        createdAt: data.createdAt || ''
      });
      scheduleSessionSave();
      showShareResult(state.lastShare || {
        id: data.id,
        token: '',
        url: data.url,
        protected: !!data.protected,
        createdAt: data.createdAt || ''
      }, false);
    } catch (err) {
      els.exportError.textContent = err && err.message ? err.message : 'The share link could not be created.';
      if (state.lastShare) showShareResult(state.lastShare, true);
    } finally {
      button.disabled = false;
      els.printBtn.disabled = false;
      if (!created) setButtonLabel(button, state.lastShare ? 'Create a new link' : 'Create link');
    }
  }

  function copyShareLink() {
    var text = els.shareUrl.value;
    if (!text) return;
    var finish = function () {
      setButtonLabel(els.copyLinkBtn, 'Copied');
      setTimeout(function () { setButtonLabel(els.copyLinkBtn, 'Copy'); }, 1600);
    };
    var fallback = function () {
      els.shareUrl.focus();
      els.shareUrl.select();
      try {
        var copied = document.execCommand && document.execCommand('copy');
        if (copied) finish();
        else showToast('Copy the link manually.', 'error');
      } catch (err) {
        showToast('Copy the link manually.', 'error');
      }
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(finish).catch(fallback);
    } else {
      fallback();
    }
  }

  function loadAppCss() {
    if (appCssPromise) return appCssPromise;
    appCssPromise = fetch('app.css', { headers: { Accept: 'text/css' } })
      .then(function (response) {
        if (!response.ok) throw new Error('Could not load the page styles for the export.');
        return response.text();
      })
      .catch(function (error) {
        appCssPromise = null;
        throw error;
      });
    return appCssPromise;
  }

  async function downloadOverview() {
    if (!state.data) return;
    var locked = els.lockToggle.checked;
    var password = locked ? validatePasswordFields(true) : null;
    if (locked && !password) return;

    var button = els.downloadBtn;
    button.disabled = true;
    els.printBtn.disabled = true;
    setButtonLabel(button, 'Preparing…');
    els.exportError.textContent = '';

    try {
      var css = await loadAppCss();
      var sheet = renderExportSheet();

      var fileName;
      var fileHtml;
      if (locked) {
        var encrypted = await encryptPayload({ title: state.title, html: sheet }, password);
        fileHtml = buildProtectedViewer(encrypted, els.exportHint.value.trim(), css);
        fileName = 'protected-overview.html';
      } else {
        fileHtml = buildOpenViewer(sheet, css);
        fileName = slugify(state.title) + '.html';
      }

      var size = downloadFile(fileName, fileHtml);
      els.exportDialog.close();
      showToast('Downloaded ' + fileName + ' · ' + Math.max(1, Math.round(size / 1024)) + ' KB');
    } catch (err) {
      els.exportError.textContent = err && err.message ? err.message : 'The export could not be created.';
    } finally {
      button.disabled = false;
      els.printBtn.disabled = false;
      setButtonLabel(button, 'Download HTML');
    }
  }

  function downloadFile(name, html) {
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    return blob.size;
  }

  function exportHead(title, css) {
    return '<!doctype html>\n<html lang="en" data-theme="' + state.theme + '">\n<head>\n' +
      '<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta name="robots" content="noindex,nofollow,noarchive">\n' +
      '<meta name="referrer" content="no-referrer">\n' +
      '<meta name="generator" content="Chatframe">\n' +
      '<title>' + ChatRenderer.escape(title) + '</title>\n' +
      '<style>\n' + css + '\n</style>\n' +
      '</head>\n';
  }

  function buildOpenViewer(sheet, css) {
    return exportHead(state.title + ' — Chatframe', css) +
      '<body class="export-body">\n' + sheet + '\n</body>\n</html>';
  }

  function brandMarkSVG() {
    return '<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" width="20" height="20">' +
      '<g transform="translate(16 16) scale(1.15) translate(-16 -16)">' +
      '<path d="M8 14.3c0-3.2 1.9-5.5 4.9-6.8l1.1 2c-1.7.9-2.7 2-2.9 3.5.4-.1.7-.2 1.1-.2 2 0 3.4 1.4 3.4 3.4 0 2.2-1.6 3.8-3.9 3.8-2.3 0-3.7-2.1-3.7-5.7Z" fill="currentColor"/>' +
      '<path d="M17.6 14.3c0-3.2 1.9-5.5 4.9-6.8l1.1 2c-1.7.9-2.7 2-2.9 3.5.4-.1.7-.2 1.1-.2 2 0 3.4 1.4 3.4 3.4 0 2.2-1.6 3.8-3.9 3.8-2.3 0-3.7-2.1-3.7-5.7Z" fill="var(--brand-accent)"/>' +
      '</g></svg></span>';
  }

  function buildProtectedViewer(payload, hint, css) {
    var hintHTML = hint
      ? '<p class="gate-hint"><strong>Hint:</strong> ' + ChatRenderer.escape(hint) + '</p>'
      : '<p class="gate-hint">This file is encrypted with a password chosen by the sender.</p>';

    var script = `
(function () {
  var payload = ${JSON.stringify(payload)};
  var gate = document.getElementById('gate');
  var card = document.getElementById('gate-card');
  var input = document.getElementById('gate-password');
  var error = document.getElementById('gate-error');
  var form = document.getElementById('unlock-form');
  var content = document.getElementById('protected-content');
  function bytes(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (!(window.crypto && window.crypto.subtle)) {
    error.textContent = 'This browser cannot open encrypted files.';
    input.disabled = true;
    return;
  }
  input.focus();
  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!input.value) return;
    var button = form.querySelector('button');
    var oldLabel = button.textContent;
    button.disabled = true;
    button.textContent = 'Unlocking…';
    error.textContent = '';
    try {
      var material = await crypto.subtle.importKey('raw', new TextEncoder().encode(input.value), { name: 'PBKDF2' }, false, ['deriveKey']);
      var key = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: bytes(payload.salt), iterations: 600000, hash: 'SHA-256' },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );
      var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(payload.iv) }, key, bytes(payload.data));
      var object = JSON.parse(new TextDecoder().decode(plain));
      document.title = object.title ? object.title + ' — Chatframe' : 'Chat overview';
      content.innerHTML = object.html;
      content.hidden = false;
      gate.classList.add('is-hidden');
      setTimeout(function () { gate.remove(); }, 350);
    } catch (err) {
      error.textContent = 'That password is not right. Try again.';
      card.classList.remove('is-shaking');
      void card.offsetWidth;
      card.classList.add('is-shaking');
      button.disabled = false;
      button.textContent = oldLabel;
    }
  });
})();
`;

    return exportHead('Protected overview', css) +
      '<body class="export-body">\n' +
      '<div id="protected-content" hidden></div>\n' +
      '<div class="gate" id="gate">\n' +
        '<div class="gate-card" id="gate-card">\n' +
          '<div class="gate-brand">' + brandMarkSVG() + '<span class="brand-word">chatframe</span></div>\n' +
          '<div class="gate-icon">' + ChatRenderer.icon('lock', 20) + '</div>\n' +
          '<h1>This overview is locked.</h1>\n' +
          '<p class="gate-lede">Enter the password to open it. Nothing is revealed until then.</p>\n' +
          '<form id="unlock-form" novalidate>\n' +
            '<input class="input" id="gate-password" type="password" placeholder="Password" maxlength="200" autocomplete="current-password" required>\n' +
            '<button class="btn btn-primary" type="submit">Unlock overview</button>\n' +
          '</form>\n' +
          '<p class="gate-error" id="gate-error" role="alert"></p>\n' +
          hintHTML + '\n' +
          '<noscript><p class="gate-hint">This protected overview needs JavaScript to unlock.</p></noscript>\n' +
        '</div>\n' +
      '</div>\n' +
      '<script>' + script + '</script>\n' +
      '</body>\n</html>';
  }

  /* ------------------------------------------------------------
     Encryption
     ------------------------------------------------------------ */

  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function deriveKey(password, salt) {
    if (!(window.crypto && window.crypto.subtle)) {
      throw new Error('Password protection needs a secure browser context. Open the app on localhost or https.');
    }
    var material = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
  }

  async function encryptPayload(object, password) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await deriveKey(password, salt);
    var encoded = new TextEncoder().encode(JSON.stringify(object));
    var cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, encoded);
    return {
      v: 1,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(cipher))
    };
  }

  // Boot.
  init();
})();
