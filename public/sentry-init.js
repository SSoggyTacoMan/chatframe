(function initSentry() {
  const SentryGlobal = globalThis.Sentry;
  if (!SentryGlobal || typeof SentryGlobal.init !== 'function') return;

  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const bare = () => location.origin + location.pathname;

  SentryGlobal.init({
    dsn: 'https://69fd025f75d887e61e6e246ce6d31eed@o4512544192856064.ingest.de.sentry.io/4512621609353296',
    environment: local ? 'development' : 'production',
    release: 'chatframe@3.0.1',
    dataCollection: { userInfo: false },
    // Chat text must never leave through a crash report: no breadcrumbs (they
    // record clicks, typing and console output) and no URL fragments, which
    // carry delete tokens.
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      if (event.request) event.request = { url: bare(), headers: event.request.headers && { 'User-Agent': event.request.headers['User-Agent'] } };
      delete event.breadcrumbs;
      delete event.user;
      delete event.extra;
      return event;
    }
  });
})();
