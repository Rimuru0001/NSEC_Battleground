(() => {
  const key = 'nsec-color-theme';
  const root = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  let toggle;

  try {
    preference = window.localStorage.getItem(key);
  } catch {
    // The theme can still be changed for the current page.
  }

  function applyTheme() {
    const defaultTheme = root.dataset.defaultTheme;
    const theme = preference === 'light' || preference === 'dark'
      ? preference
      : defaultTheme || (system.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#181715' : defaultTheme === 'light' ? '#ffffff' : '#f5f7f6';
    if (toggle) {
      const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      toggle.querySelector('[data-theme-label]').textContent = label;
    }
  }

  applyTheme();
  system.addEventListener('change', applyTheme);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    preference = event.newValue;
    applyTheme();
  });
  document.addEventListener('DOMContentLoaded', () => {
    toggle = document.querySelector('[data-theme-toggle]');
    if (!toggle) return;
    toggle.addEventListener('click', () => {
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(key, preference);
      } catch {
        // Keep the in-page selection when storage is unavailable.
      }
      applyTheme();
    });
    applyTheme();
    toggle.hidden = false;
  });
})();
