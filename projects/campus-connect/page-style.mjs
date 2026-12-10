export const pageStyle = `
:root {
  color-scheme: light;
  font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif;
  color: #172e24;
  background: #f6f7f2;
  --green: #174e3b;
  --ink: #172e24;
  --muted: #506157;
  --line: #dae2d9;
  --white: #fff;
  --lime: #def28b;
  --gutter: clamp(16px, 4.5vw, 56px);
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; font-size: 1rem; line-height: 1.65; }
h1, h2, h3, p, dl, dd { margin: 0; }
a { color: inherit; }
button, input, select { font: inherit; }
button:not(:disabled), summary { cursor: pointer; }
svg { display: block; flex: none; width: 1.25rem; height: 1.25rem; }
:focus-visible { outline: 3px solid #39896a; outline-offset: 4px; }
[id] { scroll-margin-top: 24px; }
.shell { width: min(1184px, calc(100% - 2 * var(--gutter))); margin-inline: auto; }
.visually-hidden, .skip-link:not(:focus) {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.skip-link:focus { position: fixed; z-index: 4; top: 12px; left: 12px; padding: 8px 12px; background: #fff; }
.site-header { background: #fcfdf9; border-bottom: 1px solid var(--line); }
.header-inner {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  column-gap: 18px;
  min-height: 76px;
}
.brand {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 10px;
  font-size: 1.2rem;
  font-weight: 800;
  white-space: nowrap;
  text-decoration: none;
}
.brand-mark {
  display: grid;
  place-items: center;
  width: 39px;
  height: 39px;
  border-radius: 10px;
  color: var(--lime);
  background: #143d2f;
}
.brand-mark svg { width: 23px; height: 23px; }
.site-nav { display: flex; flex-wrap: wrap; gap: clamp(16px, 4vw, 42px); }
.site-nav a, .site-footer a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--muted);
  font-size: .9375rem;
  font-weight: 650;
  text-decoration: none;
}
.site-nav a:hover, .site-footer a:hover { color: var(--green); text-decoration: underline; text-underline-offset: 5px; }
.button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  padding: 8px 16px;
  border: 1px solid transparent;
  border-radius: 9px;
  font-size: .9375rem;
  font-weight: 750;
  line-height: 1.4;
  text-align: center;
  text-decoration: none;
  transition: background-color .18s, border-color .18s, transform .18s;
}
.button:not(:disabled):active { transform: translateY(1px); }
.button:disabled { opacity: .55; }
.button-primary { color: white; background: var(--green); }
.button-primary:not(:disabled):hover { background: #103b2c; }
.button-outline { color: var(--green); border-color: #c9d8cc; background: #fff; }
.button-outline:not(:disabled):hover { border-color: #91ac9a; background: #eef5ed; }
.header-action { justify-self: end; }
.hero {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr);
  align-items: center;
  min-height: 388px;
  margin-top: clamp(22px, 4vw, 48px);
  padding: clamp(28px, 5.5vw, 70px);
  overflow: hidden;
  border-radius: 24px;
  background: radial-gradient(ellipse at 94% 96%, #296249, transparent 57%), #10392d;
  color: #fcfff5;
}
.hero-copy, .quick-card { position: relative; z-index: 1; animation: enter .58s ease-out both; }
@keyframes enter {
  from { opacity: 0; transform: translateY(9px); }
  to { opacity: 1; transform: translateY(0); }
}
.eyebrow { line-height: 1.4; color: var(--green); font-size: .875rem; font-weight: 760; letter-spacing: .11em; }
.hero .eyebrow { display: flex; align-items: center; gap: 10px; color: var(--lime); }
.hero .eyebrow::before { content: ""; width: 24px; height: 1px; background: currentColor; }
.hero h1 { margin: 16px 0 18px; font-size: clamp(2.05rem, 4.6vw, 3.8rem); font-weight: 820; line-height: 1.17; letter-spacing: -.05em; }
.hero-description { max-width: 31ch; color: #e0eee1; font-size: clamp(1rem, 1.55vw, 1.125rem); }
.button-lime { margin-top: 24px; padding-inline: 22px; color: #1b3827; background: var(--lime); }
.button-lime:hover { background: #efffb0; }
.hero :focus-visible { outline-color: var(--lime); }
.hero-visual { position: relative; display: grid; justify-items: end; align-items: center; min-width: 0; }
.hero-orbit {
  position: absolute;
  inset: -150px -95px -150px -92px;
  pointer-events: none;
  background-image: linear-gradient(#a0c9aa18 1px, transparent 1px), linear-gradient(90deg, #a0c9aa18 1px, transparent 1px);
  background-size: 36px 36px;
  mask-image: radial-gradient(ellipse at 69% 48%, #000 20%, transparent 78%);
}
.hero-orbit::before, .hero-orbit::after {
  content: "";
  position: absolute;
  inset: 18% 2% 18% 10%;
  border: 1px solid #c4ee9360;
  border-radius: 50%;
  transform: rotate(-29deg);
}
.hero-orbit::after { inset: 25% 7% 25% 14%; transform: rotate(28deg); }
.quick-card {
  width: min(100%, 328px);
  padding: clamp(16px, 2.4vw, 25px);
  border: 1px solid #a7d3ad76;
  border-radius: 18px;
  background: #224f3e;
  box-shadow: 0 20px 50px #0a281d68;
  animation-delay: .12s;
}
.quick-heading { display: flex; align-items: center; gap: 13px; margin-bottom: 20px; }
.quick-heading h2 { font-size: 1.35rem; line-height: 1.3; }
.quick-heading p { color: #d5e8d7; font-size: .875rem; }
.quick-badge {
  display: grid;
  place-items: center;
  flex: none;
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: var(--lime);
  color: #1b3827;
}
.quick-badge svg { width: 26px; height: 26px; }
.quick-action {
  display: flex;
  align-items: center;
  gap: 11px;
  min-height: 47px;
  padding: 9px 12px;
  border: 1px solid #9ac4a64f;
  border-radius: 9px;
  background: #ffffff09;
  font-size: .9375rem;
  font-weight: 680;
  text-decoration: none;
  transition: background-color .18s, border-color .18s, transform .18s;
}
.quick-action + .quick-action { margin-top: 8px; }
.quick-action svg { color: var(--lime); }
.quick-action:hover { transform: translateY(-2px); border-color: #a6cfae; background: #ffffff16; }
.section { margin-block-start: clamp(50px, 7vw, 88px); }
.section-heading { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 10px 24px; margin-bottom: 20px; }
.section-heading h2 { margin-top: 5px; font-size: clamp(1.75rem, 3.3vw, 2.5rem); font-weight: 800; line-height: 1.2; letter-spacing: -.035em; }
.section-heading > p { color: var(--muted); }
.feature-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.surface, .feature-card { border: 1px solid var(--line); border-radius: 15px; background: var(--white); }
.feature-card {
  display: flex;
  flex-direction: column;
  align-items: start;
  min-width: 0;
  padding: clamp(16px, 2.2vw, 24px);
  transition: border-color .18s, box-shadow .18s, transform .18s;
}
.feature-card:focus-within, .feature-card:hover { transform: translateY(-2px); border-color: #b3c9b9; box-shadow: 0 8px 16px #153a2109; }
.feature-icon { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 10px; color: var(--icon-ink); background: var(--icon-bg); }
.mint { --icon-ink: #1d5b42; --icon-bg: #e2f3e7; }
.amber { --icon-ink: #785320; --icon-bg: #fff1d6; }
.lilac { --icon-ink: #5a437c; --icon-bg: #f0e9fb; }
.blue { --icon-ink: #2b537b; --icon-bg: #e7effa; }
.rose { --icon-ink: #893e4a; --icon-bg: #fbeaed; }
.green { --icon-ink: #4c6027; --icon-bg: #edf2dc; }
.feature-card h3 { margin-top: 12px; font-size: 1.15rem; line-height: 1.35; }
.feature-card p { margin: 6px 0 6px; color: var(--muted); }
.copy-button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 44px;
  margin-top: auto;
  padding: 4px 2px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--green);
  font-size: .875rem;
  font-weight: 740;
}
.copy-button:hover span { text-decoration: underline; text-underline-offset: 4px; }
.copy-button svg { width: 16px; height: 16px; }
.feature-card .manual-prompt { width: 100%; padding: 10px; border-radius: 7px; background: #edf4ed; color: var(--ink); }
.campus-panel, .connection-panel { padding: clamp(16px, 3vw, 28px); }
.notice-form {
  display: grid;
  grid-template-columns: minmax(126px, .75fr) minmax(0, 1.6fr) auto auto;
  align-items: end;
  gap: 12px;
}
.field { display: grid; min-width: 0; gap: 5px; }
.field label, .connection-states dt { color: var(--muted); font-size: .875rem; font-weight: 670; }
.field select, .field input {
  min-width: 0;
  width: 100%;
  height: 46px;
  padding: 8px 11px;
  border: 1px solid #becfc1;
  border-radius: 9px;
  color: var(--ink);
  background: #fcfdfa;
}
.field input::placeholder { color: #627268; }
.select-wrap { position: relative; }
.select-wrap select { appearance: none; padding-right: 34px; }
.select-wrap svg { position: absolute; inset: 50% 10px auto auto; width: 16px; height: 16px; transform: translateY(-50%); pointer-events: none; }
.notice-empty {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 18px;
  padding: 16px;
  border-radius: 9px;
  background: #f3f6ef;
  color: var(--muted);
}
.notice-status:not(:empty) { margin: 16px 0 6px; color: var(--muted); }
.notice-status[data-error="true"], #result[data-error="true"] { color: #97382d; }
.notice-list, .attachment-list { margin: 0; padding: 0; list-style: none; }
.notice-list li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px 16px; padding: 12px 0; border-bottom: 1px solid var(--line); }
.notice-list li > div { min-width: 0; }
.notice-list button {
  min-height: 44px;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--green);
  text-align: left;
  font-weight: 750;
  overflow-wrap: anywhere;
}
.notice-list button:hover { text-decoration: underline; text-underline-offset: 3px; }
.notice-list p { color: var(--muted); overflow-wrap: anywhere; }
.notice-meta { color: var(--muted); font-size: .875rem; text-align: end; }
.pagination { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 14px; color: var(--muted); }
.notice-detail { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--line); }
.notice-detail h3 { margin: 14px 0 8px; font-size: 1.3rem; line-height: 1.4; overflow-wrap: anywhere; }
.notice-detail p { margin-top: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.attachment-list a { display: inline-flex; align-items: center; min-height: 44px; max-width: 100%; color: var(--green); overflow-wrap: anywhere; text-underline-offset: 4px; }
.connection-panel { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 16px; }
.connection-states { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.connection-states > div { padding: 10px 13px; border-radius: 9px; background: #f1f6ef; }
.connection-states dd { margin-top: 3px; font-size: 1.05rem; font-weight: 760; }
.connection-states dd[data-state="failed"], .connection-states dd[data-state="missing"] { color: #97382d; }
.connection-states dd[data-state="connected"], .connection-states dd[data-state="verified"] { color: var(--green); }
#result, #setup { grid-column: 1 / -1; }
#result:not(:empty) { margin-top: 10px; }
#setup { margin-top: 14px; padding-top: 7px; border-top: 1px solid var(--line); }
#setup summary { width: fit-content; padding: 9px 0; color: var(--green); font-weight: 700; }
#setup p { padding-bottom: 3px; color: var(--muted); }
code { overflow-wrap: anywhere; }
.site-footer { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px 18px; margin-top: 52px; padding-block: 10px 18px; border-top: 1px solid var(--line); color: var(--muted); font-size: .875rem; }
.footer-divider { margin-inline: 5px; color: #6e8274; }
@media (max-width: 800px) {
  .feature-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hero { min-height: 340px; }
  .notice-form { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .notice-form .button { justify-self: start; }
}
@media (max-width: 590px) {
  .header-inner { grid-template-columns: 1fr 1fr; row-gap: 1px; min-height: auto; padding-top: 10px; }
  .site-nav { grid-column: 1 / -1; grid-row: 2; }
  .site-nav a { min-height: 42px; }
  .header-action { grid-column: 2; grid-row: 1; white-space: nowrap; padding-inline: 10px; }
  .hero { grid-template-columns: minmax(0, 1fr); gap: 25px; min-height: auto; padding: 25px 21px; border-radius: 16px; }
  .hero h1 { margin-block: 13px; }
  .hero-visual { justify-items: stretch; }
  .hero-orbit { inset: -70px -45px -85px -40px; }
  .quick-card { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; width: 100%; }
  .quick-heading { grid-column: 1 / -1; margin-bottom: 3px; }
  .quick-action { gap: 6px; padding: 7px; font-size: .875rem; }
  .quick-action + .quick-action { margin: 0; }
  .quick-action svg { width: 16px; height: 16px; }
  .feature-grid { gap: 9px; }
  .feature-card { padding: 13px; }
  .feature-card h3 { font-size: 1rem; }
  .connection-panel { grid-template-columns: minmax(0, 1fr); row-gap: 12px; }
  .connection-panel > .button { justify-self: start; }
  .notice-list li { grid-template-columns: minmax(0, 1fr); }
  .notice-meta { text-align: start; }
}
@media (max-width: 355px) {
  .quick-card, .feature-grid, .notice-form { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
`;
