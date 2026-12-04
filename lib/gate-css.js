'use strict';

/* Self-contained CSS for the server-rendered password gate and 404 page. */
module.exports = `
:root {
  color-scheme: light;
  --bg: #f5f6f8; --surface: #fff; --ink: #121722; --muted: #5d6675;
  --faint: #667080; --line: #e2e6ec; --line-strong: #cdd3dd; --field: #f4f6f8;
  --accent: #3157d5; --accent-hover: #2547b8; --brand-accent: #7f9dff; --accent-soft: #eef2ff;
  --accent-ring: rgba(49, 87, 213, .16); --on-accent: #fff; --danger: #b93a34;
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --shadow-lg: 0 28px 70px -30px rgba(16, 24, 40, .35);
}
html[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0c1017; --surface: #141a22; --ink: #e8edf5; --muted: #9ba6b6;
  --faint: #7b8798; --line: #26303d; --line-strong: #3a4655; --field: #1a212b;
  --accent: #7f9dff; --accent-hover: #98b0ff; --brand-accent: #3157d5; --accent-soft: #1b2947;
  --accent-ring: rgba(127, 157, 255, .2); --on-accent: #0b1220; --danger: #f09a94;
  --shadow-lg: 0 30px 80px -28px rgba(0, 0, 0, .75);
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
  width: 100%; max-width: 400px; padding: 26px;
  background: var(--surface); border: 1px solid var(--line); border-radius: 14px;
  box-shadow: var(--shadow-lg);
}
.gate-brand { display: flex; align-items: center; gap: 9px; margin-bottom: 22px; color: var(--muted); font-size: 12.5px; font-weight: 600; }
.brand-icon { width: 23px; height: 23px; color: var(--accent); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.brand-icon svg { width: 23px; height: 23px; }
.gate-brand .brand-word { color: var(--ink); font-size: 14px; font-weight: 700; letter-spacing: -.02em; }
.brand-word { line-height: 1; }
.gate-icon { width: 38px; height: 38px; display: flex; align-items: center; justify-content: center; border-radius: 10px; background: var(--accent-soft); color: var(--accent); }
.gate-kicker { margin-top: 17px; color: var(--muted); font-size: 11.5px; font-weight: 650; }
.gate h1 { margin: 7px 0 8px; font-size: 26px; font-weight: 700; letter-spacing: -.025em; line-height: 1.15; }
.gate-lede { margin: 0 0 18px; color: var(--muted); font-size: 12.5px; line-height: 1.6; }
.gate form { display: grid; gap: 9px; }
.input {
  width: 100%; height: 41px; padding: 0 12px;
  border: 1px solid var(--line); border-radius: 8px;
  background: var(--field); color: var(--ink); font: inherit; font-size: 13.5px;
  outline: none;
}
.input::placeholder { color: var(--faint); }
.input:focus { background: var(--surface); border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); }
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 41px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 8px;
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
