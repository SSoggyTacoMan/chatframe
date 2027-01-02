/* Before first paint: apply the saved or system theme, and pick which loading view to show. */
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
  var hasChat = false;
  try { hasChat = !!sessionStorage.getItem('chatframe.session.v3') && location.hash.indexOf('#delete=') !== 0; } catch (error) { /* storage can be blocked */ }
  document.documentElement.setAttribute('data-boot', hasChat ? 'doc' : 'import');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0d0f15' : '#f6f7fb');
})();
