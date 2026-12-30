/* Apply the saved or system theme before first paint. */
(function () {
  var theme = '';
  try {
    var settings = JSON.parse(localStorage.getItem('chatframe.settings.v1'));
    theme = settings && settings.theme;
  } catch (error) { /* storage can be blocked */ }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#111316' : '#f4f5f7');
})();
