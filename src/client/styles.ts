/**
 * DevStudio workspace styling. The CSS is rendered by the panel itself so it
 * also works when the host mounts slots inside a portal, and all selectors are
 * scoped to `.devstudio-root` / `.devstudio-template-*`.
 */
export const workspaceCss = `
.devstudio-root {
  --ds-canvas: var(--dsw-alias-bg-base);
  --ds-surface: var(--dsw-alias-bg-layer-1);
  --ds-surface-2: var(--dsw-alias-bg-module-platform);
  --ds-surface-3: var(--dsw-alias-bg-multi-select);
  --ds-ink: var(--dsw-alias-label-primary);
  --ds-ink-2: var(--dsw-alias-label-secondary);
  --ds-muted: var(--dsw-alias-label-tertiary);
  --ds-faint: var(--dsw-alias-label-caption);
  --ds-line: var(--dsw-alias-border-l2);
  --ds-line-strong: var(--dsw-alias-border-l3);
  --ds-accent: var(--dsw-alias-state-business-primary);
  --ds-accent-ink: var(--dsw-alias-label-on-color, #fff);
  --ds-accent-soft: var(--dsw-alias-state-business-tertiary);
  --ds-accent-line: color-mix(in srgb, var(--dsw-alias-state-business-primary) 30%, transparent);
  --ds-primary-fill: var(--dsw-alias-button-primary-fill);
  --ds-primary-hover: var(--dsw-alias-button-primary-hover);
  --ds-primary-ink: var(--dsw-alias-label-primary-foreground);
  --ds-green: var(--dsw-alias-state-success-primary);
  --ds-green-soft: var(--dsw-alias-state-success-tertiary);
  --ds-amber: var(--dsw-alias-state-warn-label);
  --ds-amber-soft: var(--dsw-alias-state-warn-tertiary);
  --ds-red: var(--dsw-alias-state-error-primary);
  --ds-red-soft: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
  --ds-blue: var(--dsw-alias-state-business-primary);
  --ds-blue-soft: var(--dsw-alias-state-business-tertiary);
  --ds-purple: var(--dsw-alias-state-done-primary);
  --ds-purple-soft: color-mix(in srgb, var(--dsw-alias-state-done-primary) 12%, transparent);
  --ds-sans: var(--dsw-font-family, var(--dsh-font-family-text-default, sans-serif));
  --ds-mono: var(--ds-font-family-code, var(--dsh-font-family-code-default, monospace));
  --ds-radius-xs: var(--dsw-radius-xs);
  --ds-radius-sm: var(--dsw-radius-sm);
  --ds-radius-md: var(--dsw-radius-md);
  --ds-shadow-1: var(--dsw-shadow-lv1);
  --ds-shadow-2: var(--dsw-shadow-lv2);
  --ds-shadow-3: var(--dsw-shadow-lv3);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--ds-canvas);
  color: var(--ds-ink);
  font-family: var(--ds-sans);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

.devstudio-root *,
.devstudio-root *::before,
.devstudio-root *::after { box-sizing: border-box; }
:where(.devstudio-root) button { font: inherit; }
:where(.devstudio-root) input { font: inherit; }
.devstudio-root :focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--ds-accent));
  outline-offset: 2px;
}

.ds-i {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.ds-spacer { flex: 1; }

/* top bar */
.ds-topbar {
  height: 54px;
  flex: 0 0 54px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  border-bottom: 1px solid var(--ds-line);
  background: var(--ds-surface);
}
.ds-reveal-notice {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 0 0 auto;
  padding: 8px 16px;
  border-bottom: 1px solid var(--ds-line);
  background: var(--ds-amber-soft);
  color: var(--ds-ink-2);
  font-size: 12px;
}
.ds-reveal-notice span { flex: 1; min-width: 0; }
.ds-reveal-dismiss {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--ds-line-strong);
  border-radius: var(--ds-radius-xs);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  font: inherit;
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}
.ds-reveal-dismiss:hover {
  border-color: var(--ds-amber);
  color: var(--ds-ink);
}
.ds-brand { display: flex; align-items: center; gap: 9px; font-size: 13.5px; font-weight: 700; }
.ds-brand-dot {
  width: 25px;
  height: 25px;
  border-radius: var(--ds-radius-sm);
  display: grid;
  place-items: center;
  background: var(--ds-primary-fill);
  color: var(--ds-primary-ink);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: -.04em;
}
.ds-crumb {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  color: var(--ds-muted);
  font-size: 12px;
}
.ds-crumb strong {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ds-ink-2);
  font-weight: 600;
}
.ds-crumb-sep { color: var(--ds-faint); }
.ds-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 25px;
  padding: 0 9px;
  border: 1px solid var(--ds-line);
  border-radius: 999px;
  background: var(--ds-surface-2);
  color: var(--ds-muted);
  font-size: 11px;
  white-space: nowrap;
}
.ds-pulse {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ds-green);
  box-shadow: 0 0 0 3px var(--ds-green-soft);
}
.ds-refresh-state {
  color: var(--ds-muted);
  font-size: 11px;
  white-space: nowrap;
}
.devstudio-root.is-narrow .ds-refresh-state { display: none; }
.ds-ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.ds-ghost-btn:hover { border-color: var(--ds-line-strong); background: var(--ds-surface-2); }
.ds-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }
.ds-ghost-btn.is-busy { color: var(--ds-accent); border-color: var(--ds-accent-line); }
.ds-refresh-icon { display: inline-flex; }
.ds-refresh-icon.is-spinning { animation: ds-spin .9s linear infinite; }
@keyframes ds-spin { to { transform: rotate(360deg); } }

/* panes */
.ds-body { flex: 1; min-height: 0; display: flex; transition: opacity .15s ease; }
/* The whole body is inert while "refresh all" runs; dim it so the state is obvious. */
.ds-body[aria-busy='true'] { opacity: .6; pointer-events: none; }
.ds-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  position: relative;
  transition: flex-basis .18s ease, width .18s ease;
}
.ds-scope-pane {
  flex: 0 0 232px;
  width: 232px;
  border-right: 1px solid var(--ds-line);
  background: var(--ds-surface-2);
}
.ds-issue-pane {
  flex: 0 0 354px;
  width: 354px;
  border-right: 1px solid var(--ds-line);
  background: var(--ds-surface);
}
.ds-detail-pane { flex: 1; min-width: 0; background: var(--ds-surface); }
.ds-pane.is-collapsed { flex: 0 0 46px !important; width: 46px !important; overflow: hidden; }
.ds-pane.is-collapsed > .ds-pane-inner { display: none; }
.ds-pane-inner { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.ds-rail {
  display: none;
  width: 100%;
  height: 100%;
  border: 0;
  background: transparent;
  color: var(--ds-muted);
  cursor: pointer;
  align-items: center;
  padding: 12px 0;
  gap: 10px;
}
.ds-pane.is-collapsed > .ds-rail { display: flex; flex-direction: column; }
.ds-rail:hover { color: var(--ds-ink-2); background: var(--ds-surface-3); }
.ds-rail-label {
  writing-mode: vertical-rl;
  letter-spacing: 4px;
  font-size: 11.5px;
  font-weight: 650;
}
.ds-rail-count {
  margin-top: auto;
  padding: 2px 5px;
  border-radius: 999px;
  background: var(--ds-surface-3);
  color: var(--ds-muted);
  font-size: 10px;
}
.ds-pane-head {
  height: 44px;
  flex: 0 0 44px;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 12px;
  border-bottom: 1px solid var(--ds-line);
  color: var(--ds-ink-2);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: .02em;
}
.ds-count { margin-left: 2px; color: var(--ds-muted); font-weight: 500; }
.ds-icon-btn {
  width: 26px;
  height: 26px;
  display: inline-grid;
  place-items: center;
  border: 1px solid transparent;
  border-radius: var(--ds-radius-sm);
  background: transparent;
  color: var(--ds-muted);
  cursor: pointer;
}
.ds-icon-btn:hover { background: var(--ds-surface-3); color: var(--ds-ink-2); }
.ds-icon-btn:disabled { opacity: .5; cursor: not-allowed; }

/* scope */
.ds-scope-scroll { flex: 1; min-height: 0; overflow: auto; padding: 10px 8px 14px; }
.ds-scope-label {
  padding: 8px 8px 6px;
  color: var(--ds-faint);
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: .1em;
}
.ds-scope-label-row {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px;
  padding-right: 4px;
}
.ds-scope-label-row .ds-scope-label { padding-right: 0; }
.ds-scope-toggle {
  border: 0;
  padding: 2px 4px;
  border-radius: 4px;
  background: transparent;
  color: var(--ds-accent);
  font-size: 10.5px;
  line-height: 1.4;
  cursor: pointer;
}
.ds-scope-toggle:hover { background: var(--ds-accent-soft); }
.ds-scope-toggle:focus-visible { outline: 2px solid var(--ds-accent); outline-offset: 1px; }
.ds-project-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border: 0;
  border-radius: var(--ds-radius-sm);
  background: transparent;
  color: var(--ds-ink-2);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}
.ds-project-row:hover { background: var(--ds-surface-3); }
.ds-project-row.is-active { background: var(--ds-accent-soft); color: var(--ds-accent); font-weight: 650; }
.ds-project-avatar {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  border-radius: var(--ds-radius-sm);
  display: grid;
  place-items: center;
  background: var(--ds-surface-3);
  color: var(--ds-muted);
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0;
  text-align: center;
  overflow: hidden;
}
.ds-project-row.is-active .ds-project-avatar {
  background: var(--ds-accent);
  /* Keep the initials readable even when the host omits its on-color token
     or applies a text-fill override to button descendants. */
  color: #fff;
  -webkit-text-fill-color: #fff;
}
.ds-project-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-iteration-list { display: flex; flex-direction: column; gap: 3px; margin-top: 2px; }
.ds-iteration-row {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  padding: 8px 9px;
  border: 1px solid transparent;
  border-radius: var(--ds-radius-sm);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.ds-iteration-row:hover { background: var(--ds-surface-3); }
.ds-iteration-row.is-active { background: var(--ds-surface); border-color: var(--ds-accent-line); }
.ds-iter-name {
  grid-column: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ds-ink-2);
  font-size: 12.5px;
}
.ds-iteration-row.is-active .ds-iter-name { color: var(--ds-ink); font-weight: 600; }
.ds-iter-state { grid-column: 2; align-self: center; color: var(--ds-muted); font-size: 10px; }
.ds-scope-foot {
  margin: 8px;
  padding: 10px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-muted);
  font-size: 11px;
  line-height: 1.5;
}
.ds-scope-foot strong { display: block; margin-bottom: 2px; color: var(--ds-ink-2); font-size: 11.5px; }

/* search + filters */
.ds-search-wrap { padding: 10px 12px 0; }
.ds-search-box {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  color: var(--ds-muted);
}
.ds-search-box:focus-within {
  border-color: var(--ds-accent);
  background: var(--ds-surface);
  box-shadow: 0 0 0 3px var(--ds-accent-soft);
}
.ds-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--ds-ink);
  font-size: 12.5px;
}
.ds-search-input:focus,
.ds-search-input:focus-visible {
  outline: 0;
  box-shadow: none;
}
.ds-search-input::placeholder { color: var(--ds-faint); }
.ds-search-input::-webkit-search-cancel-button { display: none; }
.ds-search-clear {
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: var(--ds-radius-xs);
  background: transparent;
  color: var(--ds-faint);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
}
.ds-search-clear:hover { background: var(--ds-surface-3); color: var(--ds-ink-2); }
.ds-filter-row {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  padding: 8px 10px 0;
}
.ds-filter { position: relative; display: inline-flex; }
.ds-chip:focus-visible,
.ds-popover button:focus-visible {
  outline: 2px solid var(--ds-accent);
  outline-offset: 1px;
}
.ds-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  padding: 0 7px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-muted);
  font-size: 10.5px;
  white-space: nowrap;
  cursor: pointer;
}
.ds-chip:hover { border-color: var(--ds-line-strong); color: var(--ds-ink-2); }
.ds-chip.is-active {
  border-color: var(--ds-accent-line);
  background: var(--ds-accent-soft);
  color: var(--ds-accent);
  font-weight: 600;
}
.ds-chip.is-clear { border-color: transparent; color: var(--ds-faint); }
.ds-chip.is-clear:hover { color: var(--ds-ink-2); background: var(--ds-surface-2); }
.ds-toggle { gap: 5px; }
.ds-switch {
  position: relative;
  flex: 0 0 auto;
  width: 18px;
  height: 10px;
  border-radius: 999px;
  background: var(--ds-line-strong);
  transition: background .15s ease;
}
.ds-switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ds-surface);
  transition: transform .15s ease;
}
.ds-toggle.is-active .ds-switch { background: var(--ds-accent); }
.ds-toggle.is-active .ds-switch::after { transform: translateX(8px); }
.ds-chev { font-size: 9px; opacity: .7; }
.ds-popover {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 80;
  min-width: 148px;
  max-height: 280px;
  overflow: auto;
  padding: 5px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  box-shadow: var(--ds-shadow-3);
}
.ds-popover button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 7px;
  padding: 7px 8px;
  border: 0;
  border-radius: var(--ds-radius-sm);
  background: transparent;
  color: var(--ds-ink-2);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.ds-popover button:hover { background: var(--ds-surface-2); }
.ds-popover button.is-on { background: var(--ds-accent-soft); color: var(--ds-accent); font-weight: 600; }
.ds-popover button .ds-check {
  width: 12px;
  flex: none;
  color: var(--ds-accent);
  font-size: 11px;
  line-height: 1;
}
.ds-filter-scope { padding: 6px 12px 0; color: var(--ds-faint); font-size: 10.5px; }
.ds-active-filters { display: flex; gap: 5px; flex-wrap: wrap; padding: 7px 12px 0; }
.ds-filter-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 23px;
  padding: 0 6px 0 8px;
  border-radius: var(--ds-radius-sm);
  background: var(--ds-accent-soft);
  color: var(--ds-accent);
  font-size: 10.5px;
}
.ds-filter-tag button {
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  line-height: 1;
}

/* issue list */
.ds-list-scroll { flex: 1; min-height: 0; overflow: auto; padding: 8px 8px 12px; }
.ds-issue-row {
  position: relative;
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 9px 10px 11px;
  border: 1px solid transparent;
  border-radius: var(--ds-radius-sm);
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.ds-issue-row + .ds-issue-row { margin-top: 2px; }
.ds-issue-row:hover { background: var(--ds-surface-2); }
.ds-issue-row.is-selected { background: var(--ds-surface-2); border-color: var(--ds-line); }
.ds-issue-row.is-selected::before {
  content: "";
  position: absolute;
  left: 0;
  top: 9px;
  bottom: 9px;
  width: 3px;
  border-radius: var(--ds-radius-xs);
  background: var(--ds-accent);
}
.ds-issue-code {
  flex: 0 0 auto;
  min-width: 32px;
  padding-top: 2px;
  color: var(--ds-faint);
  font-family: var(--ds-mono);
  font-size: 10.5px;
}
.ds-issue-body { flex: 1; min-width: 0; }
.ds-issue-title {
  display: block;
  color: var(--ds-ink);
  font-size: 12.5px;
  font-weight: 550;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.ds-issue-row.is-selected .ds-issue-title { color: var(--ds-accent); }
.ds-issue-meta { display: flex; align-items: center; gap: 6px; margin-top: 5px; flex-wrap: wrap; }
.ds-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 19px;
  padding: 0 6px;
  border-radius: var(--ds-radius-xs);
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
}
.ds-pill .ds-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
.ds-pill.doing { color: var(--ds-amber); background: var(--ds-amber-soft); }
.ds-pill.todo { color: var(--ds-muted); background: var(--ds-surface-3); }
.ds-pill.done { color: var(--ds-green); background: var(--ds-green-soft); }
/* Short text badge; the tone colors reuse the status palette tokens. */
.ds-priority { flex: 0 0 auto; }
.ds-priority.low { color: var(--ds-muted); background: var(--ds-surface-3); }
.ds-priority.medium { color: var(--ds-blue); background: var(--ds-blue-soft); }
.ds-priority.high { color: var(--ds-amber); background: var(--ds-amber-soft); }
.ds-priority.urgent { color: var(--ds-red); background: var(--ds-red-soft); }
.ds-type-label { font-size: 10px; color: var(--ds-muted); }
.ds-type-label.defect { color: var(--ds-red); }
.ds-type-label.requirement { color: var(--ds-blue); }
.ds-type-label.mission { color: var(--ds-amber); }
.ds-type-label.epic { color: var(--ds-purple); }
.ds-type-label.sub_task { color: var(--ds-muted); }
.ds-assignee { margin-left: auto; color: var(--ds-faint); font-size: 10px; white-space: nowrap; }
.ds-list-foot {
  flex: 0 0 34px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border-top: 1px solid var(--ds-line);
  background: var(--ds-surface);
  color: var(--ds-faint);
  font-size: 10.5px;
}
.ds-list-empty {
  margin: 14px 10px;
  padding: 22px 18px;
  border: 1px dashed var(--ds-line-strong);
  border-radius: var(--ds-radius-md);
  text-align: center;
  color: var(--ds-muted);
}
.ds-empty-icon {
  width: 34px;
  height: 34px;
  margin: 0 auto 10px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--ds-surface-3);
  color: var(--ds-faint);
}
.ds-list-empty strong { display: block; color: var(--ds-ink-2); font-size: 12.5px; }
.ds-list-empty p { margin: 5px 0 12px; font-size: 11px; line-height: 1.5; }
.ds-empty-button {
  height: 27px;
  padding: 0 10px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  font-size: 11px;
  cursor: pointer;
}
.ds-empty-button:hover { border-color: var(--ds-line-strong); background: var(--ds-surface-2); }

/* detail */
.ds-detail-head {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 15px 20px 13px;
  border-bottom: 1px solid var(--ds-line);
  background: var(--ds-surface);
}
.ds-detail-kicker { display: flex; align-items: center; gap: 7px; color: var(--ds-faint); font-size: 10.5px; }
.ds-detail-kicker .ds-code { color: var(--ds-muted); font-family: var(--ds-mono); }
.ds-detail-title-row { display: flex; align-items: flex-start; gap: 14px; }
.ds-detail-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  color: var(--ds-ink);
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -.015em;
  overflow-wrap: anywhere;
}
.ds-primary-btn {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 13px;
  border: 0;
  border-radius: var(--ds-radius-sm);
  background: var(--ds-primary-fill);
  color: var(--ds-primary-ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--ds-shadow-1);
}
.ds-primary-btn:hover { background: var(--ds-primary-hover); }
.ds-primary-btn:disabled { opacity: .55; cursor: not-allowed; }
.ds-detail-badges { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.ds-detail-meta-line { color: var(--ds-faint); font-size: 10.5px; }
.ds-detail-scroll { flex: 1; min-height: 0; overflow: auto; padding: 16px 20px 26px; }
.ds-meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 11px 16px;
  padding: 12px 14px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
}
.ds-meta-item .ds-label { display: block; margin-bottom: 3px; color: var(--ds-faint); font-size: 10px; }
.ds-meta-item .ds-value { color: var(--ds-ink-2); font-size: 12px; font-weight: 550; overflow-wrap: anywhere; }
.ds-section { margin-top: 18px; }
.ds-section-head { display: flex; align-items: center; gap: 7px; margin-bottom: 8px; }
.ds-section-head h3 { margin: 0; font-size: 12px; font-weight: 650; letter-spacing: .01em; }
.ds-section-count { color: var(--ds-faint); font-size: 10.5px; font-weight: 500; }
.ds-text-link {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--ds-accent);
  font-size: 10.5px;
  cursor: pointer;
}
.ds-description {
  margin: 0;
  padding: 13px 14px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  font-size: 12.5px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
  max-height: 168px;
  overflow: hidden;
}
.ds-description.is-expanded { max-height: none; overflow: visible; }
.ds-rich { display: flex; flex-direction: column; gap: 4px; min-width: 0; white-space: normal; }
.ds-rich-heading { margin: 7px 0 0; color: var(--ds-ink); font-size: 12px; font-weight: 650; }
.ds-rich-heading:first-child { margin-top: 0; }
.ds-rich-p { margin: 0; color: var(--ds-ink-2); font-size: 12.5px; line-height: 1.7; overflow-wrap: anywhere; }
.ds-rich-list { margin: 0; padding-left: 18px; color: var(--ds-ink-2); font-size: 12.5px; line-height: 1.7; }
.ds-rich-list li { margin: 1px 0; }
.ds-rich code {
  padding: 1px 4px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-xs);
  background: var(--ds-surface-2);
  font-family: var(--ds-mono);
  font-size: 11px;
}
.ds-rich-pre {
  margin: 3px 0;
  padding: 10px 12px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  overflow-x: auto;
}
.ds-rich-pre code {
  padding: 0;
  border: 0;
  background: transparent;
  white-space: pre;
  line-height: 1.6;
}
.ds-md-image {
  display: inline-block;
  max-width: 100%;
  margin: 4px 6px 4px 0;
  vertical-align: top;
}
.ds-md-image img {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 480px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  cursor: zoom-in;
}
.ds-md-image-loading { display: block; padding: 6px 2px 0; color: var(--ds-faint); font-size: 10.5px; }
.ds-md-image-error {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  min-height: 46px;
  margin: 4px 6px 4px 0;
  padding: 10px 12px;
  border: 1px dashed var(--ds-line-strong);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  color: var(--ds-muted);
  font-size: 11px;
  vertical-align: top;
}
.ds-md-image-error-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.ds-md-image-error-icon {
  width: 18px;
  height: 18px;
  flex: 0 0 18px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--ds-red-soft);
  color: var(--ds-red);
  font-size: 11px;
  font-weight: 700;
}
.ds-md-image-error-text { color: var(--ds-muted); }
.ds-md-image-error-details {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 100%;
  min-width: 0;
}
.ds-md-image-error-field {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}
.ds-md-image-error-label {
  flex: 0 0 auto;
  color: var(--ds-faint);
  font-size: 10.5px;
}
.ds-md-image-error-url {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ds-ink-2);
  font-family: var(--ds-mono);
  font-size: 10.5px;
  cursor: pointer;
  user-select: text;
}
.ds-md-image-error-url.is-expanded {
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-all;
}
.ds-md-image-error-url.is-link {
  color: var(--ds-accent);
  text-decoration: underline;
  text-underline-offset: 2px;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-all;
}
.ds-md-image-error-url.is-link:hover {
  text-decoration-thickness: 2px;
}
.ds-md-image-error-alt { color: var(--ds-faint); overflow-wrap: anywhere; }
.ds-md-image-error[data-reason="expired"] .ds-md-image-error-icon {
  background: var(--ds-amber-soft, var(--ds-red-soft));
  color: var(--ds-amber, var(--ds-red));
}
.ds-md-lightbox {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  background: rgba(8, 10, 14, .82);
  backdrop-filter: blur(2px);
  cursor: zoom-out;
}
.ds-md-lightbox img {
  width: min(92vw, 1200px);
  max-width: 100%;
  height: auto;
  max-height: 88vh;
  object-fit: contain;
  border-radius: var(--ds-radius-md);
  box-shadow: var(--ds-shadow-3);
  cursor: default;
}
.ds-md-lightbox-close {
  position: absolute;
  top: 18px;
  right: 22px;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, .14);
  color: #fff;
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
}
.ds-md-lightbox-close:hover { background: rgba(255, 255, 255, .24); }
.ds-attachment-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  margin-bottom: 6px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.ds-attachment-row:hover { border-color: var(--ds-line-strong); background: var(--ds-surface-2); }
.ds-file-icon {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  display: grid;
  place-items: center;
  border-radius: var(--ds-radius-sm);
  background: var(--ds-blue-soft);
  color: var(--ds-blue);
}
.ds-attachment-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-attachment-size { margin-left: auto; color: var(--ds-faint); font-size: 10px; white-space: nowrap; }
.ds-comment { display: flex; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--ds-line); }
.ds-comment:last-child { border-bottom: 0; }
.ds-avatar {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  display: grid;
  place-items: center;
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-3);
  color: var(--ds-muted);
  font-size: 10px;
  font-weight: 700;
}
.ds-comment-main { min-width: 0; flex: 1; }
.ds-c-meta { display: flex; align-items: center; gap: 7px; margin-bottom: 3px; color: var(--ds-faint); font-size: 10px; }
.ds-c-meta strong { color: var(--ds-ink-2); font-size: 11px; font-weight: 600; }
.ds-c-body { color: var(--ds-ink-2); font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.devstudio-root { position: relative; }
.ds-path-nav {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border-bottom: 1px solid var(--ds-line);
  background: var(--ds-surface-2);
}
.ds-back-btn {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px 0 6px;
  border: 1px solid var(--ds-line-strong);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  font-size: 10.5px;
  cursor: pointer;
  white-space: nowrap;
}
.ds-back-btn:hover:not(:disabled) { background: var(--ds-surface-3); }
.ds-back-btn:disabled { opacity: .38; cursor: not-allowed; }
.ds-path-crumbs {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
  overflow-x: auto;
  scrollbar-width: none;
}
.ds-path-crumbs::-webkit-scrollbar { display: none; }
.ds-crumb-node {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 150px;
  padding: 2px 8px;
  border: 1px solid var(--ds-line);
  border-radius: 999px;
  background: var(--ds-surface);
  color: var(--ds-muted);
  font-size: 10px;
  white-space: nowrap;
  cursor: pointer;
}
.ds-crumb-node:hover:not(:disabled) { border-color: var(--ds-line-strong); color: var(--ds-ink-2); }
.ds-crumb-node.is-active {
  border-color: var(--ds-accent-line);
  background: var(--ds-accent-soft);
  color: var(--ds-accent);
  font-weight: 650;
  cursor: default;
}
.ds-crumb-code { font-family: var(--ds-mono); font-size: 9.5px; color: inherit; opacity: .8; }
.ds-crumb-arrow { flex: 0 0 auto; color: var(--ds-faint); font-size: 10px; }
.ds-crumb-gap {
  flex: 0 0 auto;
  height: 20px;
  padding: 0 7px;
  border: 1px dashed var(--ds-line-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--ds-faint);
  font-size: 9.5px;
  cursor: pointer;
  white-space: nowrap;
}
.ds-crumb-gap:hover { border-color: var(--ds-accent-line); color: var(--ds-accent); }
.ds-trail-depth {
  flex: 0 0 auto;
  color: var(--ds-faint);
  font-family: var(--ds-mono);
  font-size: 9.5px;
  white-space: nowrap;
}
.ds-trail-pop {
  position: absolute;
  top: 100%;
  left: 14px;
  z-index: 8;
  min-width: 240px;
  max-height: 240px;
  overflow: auto;
  padding: 5px;
  border: 1px solid var(--ds-line-strong);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  box-shadow: var(--ds-shadow-2);
}
.ds-trail-pop button {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 7px;
  border: 0;
  border-radius: var(--ds-radius-xs);
  background: transparent;
  color: var(--ds-ink-2);
  font-size: 10.5px;
  text-align: left;
  cursor: pointer;
}
.ds-trail-pop button:hover { background: var(--ds-surface-2); }
.ds-trail-pop button.is-active { background: var(--ds-accent-soft); color: var(--ds-accent); }
.ds-trail-pop-title {
  margin-left: auto;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ds-faint);
  font-size: 10px;
}
.ds-placeholder { color: var(--ds-faint); font-size: 11px; }
.ds-relation-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 8px 10px;
  margin-bottom: 6px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface);
  color: var(--ds-ink-2);
  text-align: left;
  cursor: pointer;
}
.ds-relation-row:hover:not(:disabled) { border-color: var(--ds-line-strong); background: var(--ds-surface-2); }
.ds-relation-row.is-blocked { opacity: .62; background: var(--ds-surface-2); cursor: default; }
.ds-r-code { flex: 0 0 auto; color: var(--ds-faint); font-family: var(--ds-mono); font-size: 10.5px; }
.ds-relation-row .ds-type-label,
.ds-relation-row .ds-pill { flex: 0 0 auto; }
.ds-r-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ds-ink-2);
  font-size: 11.5px;
}
.ds-r-action { flex: 0 0 auto; color: var(--ds-accent); font-size: 10px; white-space: nowrap; }
.ds-relation-row.is-blocked .ds-r-action { color: var(--ds-faint); }
.ds-rel-state {
  padding: 12px;
  border: 1px dashed var(--ds-line-strong);
  border-radius: var(--ds-radius-sm);
  color: var(--ds-muted);
  font-size: 11px;
  text-align: center;
}
.ds-rel-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 12px;
  border: 1px dashed var(--ds-line-strong);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  text-align: center;
}
.ds-rel-empty strong { color: var(--ds-ink-2); font-size: 11.5px; font-weight: 600; }
.ds-rel-empty p { margin: 0; max-width: 260px; color: var(--ds-faint); font-size: 10.5px; line-height: 1.55; }
.ds-rel-empty.is-info { align-items: flex-start; text-align: left; border-style: solid; }
.ds-rel-empty.is-info p { max-width: none; }
.ds-rel-tag {
  display: inline-flex;
  align-items: center;
  height: 16px;
  padding: 0 6px;
  border-radius: 4px;
  background: var(--ds-surface-3);
  color: var(--ds-muted);
  font-size: 9px;
  font-weight: 600;
}
.ds-rel-error {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 10px 11px;
  border: 1px solid color-mix(in srgb, var(--ds-red) 30%, transparent);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-red-soft);
}
.ds-rel-error strong { color: var(--ds-red); font-size: 11px; }
.ds-rel-error p { margin: 0; color: var(--ds-red); opacity: .85; font-size: 10.5px; line-height: 1.55; }
.ds-rel-retry {
  height: 24px;
  padding: 0 9px;
  border: 1px solid var(--ds-red);
  border-radius: var(--ds-radius-sm);
  background: transparent;
  color: var(--ds-red);
  font-size: 10.5px;
  cursor: pointer;
}
.ds-rel-retry:hover { background: color-mix(in srgb, var(--ds-red) 10%, transparent); }
.ds-rel-hint { margin-bottom: 7px; color: var(--ds-amber); font-size: 10.5px; }
.ds-rel-tools { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.ds-rel-search {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  color: var(--ds-faint);
  font-size: 11px;
}
.ds-rel-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--ds-ink);
  font-size: 11px;
}
.ds-rel-search-clear { border: 0; background: transparent; color: var(--ds-faint); cursor: pointer; }
.ds-rel-group { margin-bottom: 6px; }
.ds-rel-group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid var(--ds-line);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-surface-2);
  color: var(--ds-ink-2);
  font-size: 11px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.ds-rel-group-head:hover { border-color: var(--ds-line-strong); }
.ds-rel-caret { color: var(--ds-faint); font-size: 9px; }
.ds-rel-group-count { margin-left: auto; color: var(--ds-faint); font-weight: 500; font-size: 10px; }
.ds-rel-list { display: flex; flex-direction: column; gap: 5px; margin-top: 5px; }
.ds-rel-list .ds-relation-row { margin-bottom: 0; }
.ds-rel-more {
  width: 100%;
  height: 28px;
  margin-top: 2px;
  border: 1px dashed var(--ds-line-strong);
  border-radius: var(--ds-radius-sm);
  background: transparent;
  color: var(--ds-muted);
  font-size: 10.5px;
  cursor: pointer;
}
.ds-rel-more:hover { border-color: var(--ds-accent-line); color: var(--ds-accent); }
.ds-toast {
  position: absolute;
  left: 50%;
  bottom: 18px;
  z-index: 20;
  padding: 7px 14px;
  border-radius: 999px;
  background: var(--ds-ink);
  color: var(--ds-canvas);
  font-size: 11.5px;
  box-shadow: var(--ds-shadow-2);
  transform: translateX(-50%);
  pointer-events: none;
}
.ds-inline-note { display: flex; align-items: center; gap: 7px; margin-top: 14px; color: var(--ds-muted); font-size: 10.5px; }
.ds-check {
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--ds-green-soft);
  color: var(--ds-green);
  font-size: 10px;
}
.ds-error {
  margin: 10px 0;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--ds-red) 28%, transparent);
  border-radius: var(--ds-radius-sm);
  background: var(--ds-red-soft);
  color: var(--ds-red);
  font-size: 11px;
}
.ds-detail-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 32px;
  color: var(--ds-muted);
  text-align: center;
}
.ds-detail-empty .ds-empty-icon { width: 44px; height: 44px; margin: 0; }
.ds-detail-empty strong { color: var(--ds-ink-2); font-size: 13px; }
.ds-detail-empty p { margin: 0; font-size: 11.5px; line-height: 1.6; }

.devstudio-root.is-narrow .ds-crumb { display: none; }
.devstudio-root.is-narrow .ds-scope-foot { display: none; }
.devstudio-root.is-narrow .ds-detail-head { padding: 13px 15px 11px; }
.devstudio-root.is-narrow .ds-detail-scroll { padding: 14px 15px 22px; }
.devstudio-root.is-narrow .ds-detail-title { font-size: 15px; }
.devstudio-root.is-narrow .ds-primary-btn { height: 32px; padding: 0 10px; }
.devstudio-root.is-narrow .ds-path-nav { padding: 6px 10px; gap: 6px; }
.devstudio-root.is-narrow .ds-back-btn { height: 28px; padding: 0 9px 0 7px; }
.devstudio-root.is-narrow .ds-crumb-node { max-width: 120px; }
.devstudio-root.is-narrow .ds-trail-pop { left: 10px; right: 10px; min-width: 0; }
.devstudio-root.is-narrow .ds-relation-row { padding: 9px 10px; }
.devstudio-root.is-narrow .ds-relation-row .ds-pill { display: none; }
.devstudio-root.is-narrow .ds-r-action { font-size: 11px; }

@media (prefers-reduced-motion: reduce) {
  .devstudio-root .ds-pane { transition: none; }
}
`

export const configCss = `
.devstudio-config {
  display: flex;
  flex-direction: column;
  gap: 18px;
  color: var(--dsw-alias-label-primary);
  font-family: var(--dsw-font-family);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.5;
}
.devstudio-config * { box-sizing: border-box; }
.devstudio-config-section {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.devstudio-config-title {
  margin: 0 0 8px;
  color: var(--dsw-alias-label-primary);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  font-weight: 600;
}
.devstudio-config-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
.devstudio-config-field:last-child { margin-bottom: 0; }
.devstudio-config-label-row { display: flex; align-items: center; gap: 8px; }
.devstudio-config-label { color: var(--dsw-alias-label-secondary); font-size: var(--dsh-content-font-size-secondary, 13px); font-weight: 600; }
.devstudio-config-input {
  width: 100%;
  min-height: 32px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  outline: 0;
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: var(--dsh-content-font-size-secondary, 13px);
}
.devstudio-config-input:focus {
  border-color: var(--dsw-alias-state-business-primary);
  box-shadow: 0 0 0 3px var(--dsw-alias-state-business-tertiary);
}
.devstudio-config-input:disabled { opacity: .6; cursor: not-allowed; }
.devstudio-config-select {
  width: 100%;
  max-width: 240px;
  height: 32px;
  min-height: 32px;
  padding: 0 32px 0 10px;
  border: .5px solid var(--dsw-alias-border-l4);
  border-radius: var(--dsw-radius-md);
  outline: 0;
  background-color: var(--dsw-alias-bg-layer-1);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 12px center;
  background-size: 12px 12px;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  appearance: none;
  cursor: pointer;
}
.devstudio-config-select:disabled { opacity: .6; cursor: default; }
.devstudio-config-textarea {
  min-height: 92px;
  padding: 7px 9px;
  resize: vertical;
  font-family: var(--ds-font-family-code, monospace);
  line-height: 1.6;
}
.devstudio-config-hint { color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.5; }
.devstudio-config-error { color: var(--dsw-alias-state-error-primary); font-size: 11px; line-height: 1.5; }
.devstudio-config-success { color: var(--dsw-alias-state-success-primary); font-size: 11px; }
.devstudio-config-notice {
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
}
.devstudio-config-warning {
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-state-warn-primary);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-label);
  font-size: 11.5px;
}
.devstudio-config-credential { display: flex; gap: 6px; align-items: center; color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.devstudio-config-token { display: flex; flex-direction: column; gap: 5px; margin-top: 2px; }
.devstudio-config-check { display: flex; gap: 6px; align-items: center; margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.devstudio-config-check input { width: 14px; height: 14px; accent-color: var(--dsw-alias-state-business-primary); }
.devstudio-config-token-actions { display: flex; gap: 8px; margin-top: 6px; }
.devstudio-config-badge-ok,
.devstudio-config-badge-warn {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: var(--dsw-radius-xl);
  font-size: 10.5px;
  font-weight: 600;
}
.devstudio-config-badge-ok { color: var(--dsw-alias-state-success-primary); background: var(--dsw-alias-state-success-tertiary); }
.devstudio-config-badge-warn { color: var(--dsw-alias-state-warn-label); background: var(--dsw-alias-state-warn-tertiary); }
.devstudio-config-reset {
  width: auto;
  height: 20px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--dsw-radius-xs);
  background: transparent;
  color: var(--dsw-alias-state-business-primary);
  font-size: 10.5px;
  cursor: pointer;
}
.devstudio-config-reset:hover { background: var(--dsw-alias-state-business-tertiary); }
.devstudio-config-reset:disabled { opacity: .5; cursor: not-allowed; }
.devstudio-config-advanced {
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  padding: 10px 12px;
}
.devstudio-config-advanced > summary {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 600;
  list-style: none;
  cursor: pointer;
}
.devstudio-config-advanced > summary::-webkit-details-marker { display: none; }
.devstudio-config-advanced > summary::before {
  content: '▸';
  color: var(--dsw-alias-label-tertiary);
  font-size: 10px;
  line-height: 1;
}
.devstudio-config-advanced[open] > summary::before { content: '▾'; }
/* Stays visible while collapsed, so the header itself tells how much is inside. */
.devstudio-config-advanced-meta {
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  font-weight: 400;
  white-space: nowrap;
}
.devstudio-config-advanced-body { padding-top: 12px; }
.devstudio-config-advanced-body > p:first-child { margin-top: 0; }
.devstudio-config-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 2px;
}
.devstudio-config-save,
.devstudio-config-discard {
  height: 32px;
  padding: 0 13px;
  border-radius: var(--dsw-radius-sm);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.devstudio-config-save {
  border: 0;
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
  font-weight: 600;
}
.devstudio-config-save:hover { background: var(--dsw-alias-button-primary-hover); }
.devstudio-config-save:disabled { opacity: .5; cursor: not-allowed; }
.devstudio-config-discard {
  border: 1px solid var(--dsw-alias-border-l2);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.devstudio-config-discard:disabled { opacity: .5; cursor: not-allowed; }
.devstudio-config :focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.devstudio-config .devstudio-config-select:focus,
.devstudio-config .devstudio-config-select:focus-visible {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary);
  box-shadow: none;
}
.devstudio-config-title-row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.devstudio-config-title-row .devstudio-config-title { margin: 0; }
.devstudio-config-skills {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}
.devstudio-config-skill {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-module-platform);
}
.devstudio-config-skill.is-off { opacity: .72; }
.devstudio-config-skill-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.devstudio-config-skill-name {
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, monospace);
  font-size: 12.5px;
  font-weight: 700;
}
.devstudio-config-skill-state {
  display: inline-flex;
  align-items: center;
  height: 19px;
  padding: 0 7px;
  border-radius: var(--dsw-radius-xl);
  font-size: 10px;
  font-weight: 600;
}
.devstudio-config-skill-state.is-on {
  color: var(--dsw-alias-state-success-primary);
  background: var(--dsw-alias-state-success-tertiary);
}
.devstudio-config-skill-state.is-off {
  color: var(--dsw-alias-label-tertiary);
  background: var(--dsw-alias-bg-multi-select);
}
.devstudio-config-skill-source { color: var(--dsw-alias-label-tertiary); font-size: 10.5px; }
.devstudio-config-skill-desc { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.devstudio-config-skill-when { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
.devstudio-config-skill-files {
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
}
.devstudio-config-skill-files summary { cursor: pointer; color: var(--dsw-alias-label-secondary); }
.devstudio-config-skill-files ul {
  margin: 5px 0 0;
  padding: 7px 9px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  list-style: none;
  max-height: 180px;
  overflow: auto;
}
.devstudio-config-skill-files li {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 2px 0;
}
.devstudio-config-skill-files code {
  color: var(--dsw-alias-label-secondary);
  font-family: var(--ds-font-family-code, monospace);
  font-size: 10.5px;
  overflow-wrap: anywhere;
}
.devstudio-config-skill-meta {
  color: var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary));
  font-family: var(--ds-font-family-code, monospace);
  font-size: 10.5px;
  overflow-wrap: anywhere;
}
.devstudio-config-skill-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.devstudio-config-switch {
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-state-business-primary);
  border-radius: var(--dsw-radius-xl);
  background: transparent;
  color: var(--dsw-alias-state-business-primary);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.devstudio-config-switch.is-on {
  border-color: var(--dsw-alias-border-l3);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.devstudio-config-switch:hover { background: var(--dsw-alias-state-business-tertiary); }
.devstudio-config-switch:disabled { opacity: .5; cursor: not-allowed; }
.devstudio-config-skill-body {
  margin: 4px 0 0;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--ds-font-family-code, monospace);
  font-size: 11px;
  line-height: 1.65;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  max-height: 440px;
  overflow: auto;
}
.devstudio-config-skill-help {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px dashed var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
}
.devstudio-config-skill-help summary {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.devstudio-config-skill-help-list {
  margin: 9px 0;
  padding-left: 20px;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.7;
}
.devstudio-config-skill-help-list code,
.devstudio-config-notice code {
  padding: 1px 4px;
  border-radius: var(--dsw-radius-xs);
  background: var(--dsw-alias-bg-module-platform);
  font-family: var(--ds-font-family-code, monospace);
  font-size: 10.5px;
}
.devstudio-config-skill-upload { height: 24px; padding: 0 10px; font-size: 11px; }
.devstudio-config-skill-empty {
  margin-top: 10px;
  padding: 18px 14px;
  border: 1px dashed var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 1.7;
  text-align: center;
}
.devstudio-config-skill-empty-title {
  margin-bottom: 3px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  font-weight: 600;
}
.devstudio-config-skill-errors { margin-top: 8px; font-size: 11.5px; }
.devstudio-config-skill-errors ul { margin: 5px 0 0; padding-left: 18px; line-height: 1.6; }
.devstudio-config-skill-conflict,
.devstudio-config-skill-confirm {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
  padding: 9px 11px;
  border: 1px solid var(--dsw-alias-state-warn-primary, var(--dsw-alias-border-l3));
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-state-warn-label);
  font-size: 11.5px;
  line-height: 1.6;
}
.devstudio-config-skill-conflict-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.devstudio-config-skill-confirm {
  border-color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-state-error-tertiary);
  color: var(--dsw-alias-state-error-label);
}
.devstudio-config-skill-delete {
  border-color: var(--dsw-alias-state-error-primary) !important;
  color: var(--dsw-alias-state-error-primary) !important;
}
.devstudio-config-skill-delete:hover { background: var(--dsw-alias-state-error-tertiary) !important; }
.devstudio-config-skill-delete:disabled { opacity: .45; cursor: not-allowed; }
.devstudio-config-skill-edit { display: flex; flex-direction: column; gap: 7px; margin-top: 4px; }
.devstudio-config-skill-editor {
  min-height: 220px;
  max-height: 440px;
  padding: 9px 11px;
  border: 1px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: var(--ds-font-family-code, monospace);
  font-size: 11px;
  line-height: 1.6;
  resize: vertical;
}
.devstudio-config-skill-edit-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.devstudio-config-template-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
.devstudio-config-template-toolbar-actions { display: flex; align-items: center; gap: 4px; margin-left: auto; }
.devstudio-config-templates {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
}
.devstudio-config-template {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
}
.devstudio-config-template-head { display: flex; align-items: center; gap: 8px; }
.devstudio-config-template-head .devstudio-config-input { flex: 1; min-width: 0; }
.devstudio-config-template-item-actions { display: flex; align-items: center; gap: 2px; }
.devstudio-config-template-empty { color: var(--dsw-alias-label-tertiary); font-size: 11px; }
`


export const templateCss = `
.devstudio-handoff-card {
  box-sizing: border-box;
  margin: 0 0 8px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  font-family: var(--dsw-font-family);
}
.devstudio-handoff-title {
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
}
.devstudio-handoff-text {
  margin-top: 4px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10.5px;
  line-height: 1.5;
}
.devstudio-handoff-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.devstudio-handoff-btn {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-state-business-primary);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-state-business-primary);
  color: var(--dsw-alias-label-on-color, #fff);
  font-family: var(--dsw-font-family);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.devstudio-handoff-btn:hover {
  background: var(--dsw-alias-state-business-secondary, var(--dsw-alias-state-business-primary));
}
.devstudio-handoff-ignore {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsw-font-family);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.devstudio-handoff-ignore:hover {
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
}
.devstudio-handoff-btn:disabled,
.devstudio-handoff-ignore:disabled {
  opacity: 0.6;
  cursor: progress;
}
.devstudio-handoff-error {
  margin-top: 6px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 10.5px;
  line-height: 1.4;
}
.devstudio-issue-link {
  display: inline-flex;
  align-items: center;
}
.devstudio-issue-link-btn {
  display: inline-flex;
  align-items: center;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsw-font-family);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.devstudio-issue-link-btn:hover {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.devstudio-template-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  font-family: var(--dsw-font-family);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.devstudio-template-btn:hover {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary);
}
.devstudio-template-menu {
  position: absolute;
  z-index: 9999;
  box-sizing: border-box;
  max-width: calc(100vw - 16px);
  max-height: min(360px, 60vh);
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: var(--dsw-shadow-lv3);
}
.devstudio-template-head {
  padding: 4px 8px 6px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10.5px;
}
.devstudio-template-item {
  display: block;
  width: 100%;
  padding: 7px 8px;
  border: 0;
  border-radius: var(--dsw-radius-xs);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.devstudio-template-item:hover { background: var(--dsw-alias-bg-module-platform); }
.devstudio-template-empty {
  padding: 7px 8px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
}
`
