/* Render-blocking theme init: applied before first paint so the theme never
   flashes. External (same-origin) so the nonce-governed script-src does not
   need an inline copy — 'self' covers it. Keep in sync with nothing: this is
   the single source. */
(function () {
  try {
    var raw = localStorage.getItem("taskflow:settings");
    var theme = raw ? JSON.parse(raw).state.theme : "system";
    var dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {
    /* first run / storage blocked: default (light) theme */
  }
})();