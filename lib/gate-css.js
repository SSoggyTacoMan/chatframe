'use strict';

/* Self-contained CSS for the server-rendered password gate and 404 page. */
module.exports = `
:root {
  --bg: #f3f0e9; --surface: #fdfbf7; --ink: #1e1c18; --muted: #6c675d;
  --faint: #7b7568; --line: #e3ddd1; --line-strong: #cfc7b8; --field: #f7f3eb;
  --accent: #1f6b50; --accent-hover: #18553f; --accent-soft: #e7f0e9;
  --accent-ring: rgba(31, 107, 80, .16); --on-accent: #fff; --danger: #ad3b32;
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-display: ui-serif, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  --shadow-lg: 0 24px 70px -30px rgba(40, 34, 24, .38);
}
html[data-theme="dark"] {
  --bg: #141512; --surface: #1c1e1a; --ink: #ece9e0; --muted: #a8a296;
  --faint: #948e82; --line: #2f322b; --line-strong: #44483e; --field: #22241f;
  --accent: #82cba9; --accent-hover: #98d8ba; --accent-soft: #23362c;
  --accent-ring: rgba(130, 203, 169, .18); --on-accent: #101812; --danger: #ef9d94;
  --shadow-lg: 0 26px 80px -28px rgba(0, 0, 0, .8);
  color-scheme: dark;
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; background: var(--bg); color: var(--ink);
  font-family: var(--font); font-size: 15px; line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
h1, p { margin: 0; }
.gate { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--bg); }
.gate-card {
  width: 100%; max-width: 400px; padding: 28px;
  background: var(--surface); border: 1px solid var(--line); border-radius: 16px;
  box-shadow: var(--shadow-lg);
}
.gate-brand { display: flex; align-items: center; gap: 9px; margin-bottom: 24px; color: var(--muted); font-size: 12.5px; font-weight: 600; }
.brand-mark { width: 26px; height: 26px; border-radius: 8px; background: var(--ink); color: var(--bg); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.brand-mark svg { width: 15px; height: 15px; }
.brand-word { line-height: 1; }
.gate-icon { width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; border-radius: 11px; background: var(--accent-soft); color: var(--accent); }
.gate-kicker { margin-top: 18px; color: var(--muted); font-size: 11.5px; font-weight: 650; letter-spacing: .08em; text-transform: uppercase; }
.gate h1 { margin: 8px 0; font-family: var(--font-display); font-size: 28px; font-weight: 600; letter-spacing: -.02em; line-height: 1.12; }
.gate-lede { margin: 0 0 20px; color: var(--muted); font-size: 12.5px; line-height: 1.6; }
.gate form { display: grid; gap: 9px; }
.input {
  width: 100%; height: 42px; padding: 0 12px;
  border: 1px solid var(--line); border-radius: 9px;
  background: var(--field); color: var(--ink); font: inherit; font-size: 13.5px;
  outline: none;
}
.input::placeholder { color: var(--faint); }
.input:focus { background: var(--surface); border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 42px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 9px;
  background: var(--surface); color: var(--ink); font: inherit; font-size: 13px; font-weight: 600;
  line-height: 1; text-decoration: none; cursor: pointer; white-space: nowrap;
  width: 100%;
}
.btn-primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.gate-error { min-height: 17px; margin: 8px 0 0; color: var(--danger); font-size: 11.5px; line-height: 1.45; }
.gate-hint {
  margin: 14px 0 0; padding-top: 13px; border-top: 1px solid var(--line);
  color: var(--muted); font-size: 11.5px; line-height: 1.55;
}
.gate-hint strong { color: var(--ink); font-weight: 650; }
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
