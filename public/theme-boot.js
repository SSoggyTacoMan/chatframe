/* Apply the saved or system theme before first paint. */
(function () {
  try {
    var raw = localStorage.getItem('chatframe.settings.v1');
    var settings = raw ? JSON.parse(raw) : null;
    var theme = settings && (settings.theme === 'dark' || settings.theme === 'midnight') ? 'dark' : (settings && settings.theme === 'light' ? 'light' : '');
    if (!theme && window.matchMedia) {
      theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', theme || 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', (theme || 'light') === 'dark' ? '#0c1017' : '#f5f6f8');
  } catch (error) {
    var fallback = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', fallback);
  }
})();
