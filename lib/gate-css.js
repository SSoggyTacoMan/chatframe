'use strict';

/* Self-contained CSS for the server-rendered password gate and 404 page. */
module.exports = `
:root {
  --bg: #f4f3ef; --card: #fff; --ink: #1f2230; --muted: #7b7f90;
  --line: #e6e4dc; --line-strong: #d4d1c7; --field: #fafaf7;
  --accent: #4f5ff0; --accent-hover: #3e4ce0; --danger: #c23744;
  --font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
html[data-theme="dark"] {
  --bg: #14151c; --card: #1d1f29; --ink: #eceef6; --muted: #9296a8;
  --line: #2c2f3d; --line-strong: #3a3d4e; --field: #171922;
  --accent: #5b6cff; --accent-hover: #6e7dff; --danger: #ff8b95;
  color-scheme: dark;
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; background: var(--bg); color: var(--ink);
  font-family: var(--font); font-size: 15px; line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}
.gate { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--bg); }
.gate-card {
  width: 100%; max-width: 382px; padding: 24px;
  background: var(--card); border: 1px solid var(--line); border-radius: 14px;
  box-shadow: 0 16px 45px rgba(0,0,0,.12);
}
.gate-brand { display: flex; align-items: center; gap: 7px; margin-bottom: 20px; color: var(--muted); font-size: 12px; font-weight: 600; }
.brand-mark { width: 22px; height: 22px; border-radius: 6px; background: var(--ink); color: var(--card); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.brand-mark svg { width: 14px; height: 14px; }
.brand-word { line-height: 1; }
.gate-icon { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--line); border-radius: 9px; background: var(--field); color: var(--muted); }
.gate h1 { margin: 13px 0 7px; font-size: 22px; font-weight: 650; letter-spacing: -.02em; line-height: 1.2; }
.gate-lede { margin: 0 0 16px; color: var(--muted); font-size: 12.5px; line-height: 1.5; }
.gate form { display: grid; gap: 8px; }
.input {
  width: 100%; height: 38px; padding: 0 10px;
  border: 1px solid var(--line-strong); border-radius: 8px;
  background: var(--card); color: var(--ink); font: inherit; font-size: 13px;
  outline: none;
}
.input::placeholder { color: var(--muted); }
.input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent); }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 34px; padding: 0 13px; border: 1px solid var(--line-strong); border-radius: 8px;
  background: var(--card); color: var(--ink); font: inherit; font-size: 12.5px; font-weight: 550;
  line-height: 1; text-decoration: none; cursor: pointer; white-space: nowrap;
}
.btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.gate .btn { width: 100%; height: 38px; }
.gate-error { min-height: 16px; margin: 7px 0 0; color: var(--danger); font-size: 11px; line-height: 1.4; }
.gate-hint { margin: 12px 0 0; padding-top: 11px; border-top: 1px solid var(--line); color: var(--muted); font-size: 10.5px; line-height: 1.5; }
.gate-hint strong { color: var(--ink); font-weight: 600; }
.gate-card.is-shaking { animation: shake .3s ease; }
.gate.is-hidden { display: none; }
@keyframes shake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-4px); }
  50% { transform: translateX(4px); }
  75% { transform: translateX(-2px); }
}
@media (prefers-reduced-motion: reduce) {
  * { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
`;
