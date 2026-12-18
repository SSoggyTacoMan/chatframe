(function initSentry() {
  const SentryGlobal = globalThis.Sentry;
  if (!SentryGlobal || typeof SentryGlobal.init !== 'function') return;

  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const integrations =
    typeof SentryGlobal.browserTracingIntegration === 'function'
      ? [SentryGlobal.browserTracingIntegration()]
      : [];

  SentryGlobal.init({
    dsn: 'https://69fd025f75d887e61e6e246ce6d31eed@o4512544192856064.ingest.de.sentry.io/4512621609353296',
    environment: local ? 'development' : 'production',
    release: 'chatframe@2.7.0',
    tracesSampleRate: local ? 1.0 : 0.1,
    integrations,
    dataCollection: { userInfo: false },
  });
})();
