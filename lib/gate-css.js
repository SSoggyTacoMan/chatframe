'use strict';

/* Self-contained CSS for the server-rendered password gate and 404 page. */
module.exports = `
:root {
  --bg: #e8ecf2; --card: #fff; --ink: #101828; --muted: #5f6877;
  --line: #e3e8ef; --line-strong: #cdd5e0; --field: #f4f6f9;
  --accent: #0a66ff; --accent-hover: #0050d0; --accent-soft: #eaf1ff; --danger: #d92d20;
  --font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
html[data-theme="dark"] {
  --bg: #0b0f14; --card: #141a21; --ink: #e8eef6; --muted: #8fa0b5;
  --line: #24303c; --line-strong: #354454; --field: #1a222c;
  --accent: #2f6feb; --accent-hover: #4a82f2; --accent-soft: #162947; --danger: #ff8a80;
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
  width: 100%; max-width: 390px; padding: 26px;
  background: var(--card); border: 1px solid var(--line); border-radius: 20px;
  box-shadow: 0 24px 70px rgba(8, 12, 20, .22);
}
.gate-brand { display: flex; align-items: center; gap: 8px; margin-bottom: 22px; color: var(--muted); font-size: 12px; font-weight: 650; }
.brand-mark { width: 24px; height: 24px; border-radius: 7px; background: var(--ink); color: var(--card); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.brand-mark svg { width: 15px; height: 15px; }
.brand-word { line-height: 1; }
.gate-icon { width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 12px; background: var(--accent-soft); color: var(--accent); }
.gate h1 { margin: 14px 0 7px; font-size: 23px; font-weight: 720; letter-spacing: -.025em; line-height: 1.2; }
.gate-lede { margin: 0 0 18px; color: var(--muted); font-size: 12.5px; line-height: 1.55; }
.gate form { display: grid; gap: 8px; }
.input {
  width: 100%; height: 40px; padding: 0 11px;
  border: 1px solid transparent; border-radius: 10px;
  background: var(--field); color: var(--ink); font: inherit; font-size: 13px;
  outline: none;
}
.input::placeholder { color: var(--muted); }
.input:focus { background: var(--card); border-color: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent); }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 35px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 10px;
  background: var(--card); color: var(--ink); font: inherit; font-size: 12.5px; font-weight: 600;
  line-height: 1; text-decoration: none; cursor: pointer; white-space: nowrap;
}
.btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
.btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.gate .btn { width: 100%; height: 40px; }
.gate-error { min-height: 16px; margin: 7px 0 0; color: var(--danger); font-size: 11px; line-height: 1.4; }
.gate-hint { margin: 13px 0 0; padding-top: 12px; border-top: 1px solid var(--line); color: var(--muted); font-size: 10.5px; line-height: 1.5; }
.gate-hint strong { color: var(--ink); font-weight: 650; }
.gate-disclaimer { margin: 14px 0 0; color: var(--muted); font-size: 10px; line-height: 1.4; text-align: center; opacity: .8; }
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
