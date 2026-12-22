/* ======================================================
   Publication Scout – FOUC-Free Theme Bootstrap
   Loaded synchronously in <head> (external for strict CSP).
   ====================================================== */
(function () {
    var theme = null;
    try {
        theme = localStorage.getItem('ps-theme');
    } catch (_) {
        theme = null;
    }
    if (theme !== 'dark' && theme !== 'light') {
        try {
            theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
                ? 'dark'
                : 'light';
        } catch (_) {
            theme = 'light';
        }
    }
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
        meta.setAttribute('content', theme === 'dark' ? '#12141e' : '#fffdf2');
    }
})();
