/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Host context takes priority over the device's appearance.
export function followTheme(app, win, apply) {
  const media = win.matchMedia?.("(prefers-color-scheme: dark)");
  let hostTheme;
  function update(theme) {
    if (theme === "dark" || theme === "light") hostTheme = theme;
    const mode =
      hostTheme ?? win.openai?.theme ?? (media?.matches ? "dark" : "light");
    apply(mode === "dark" ? "baselode-dark" : "baselode");
  }
  media?.addEventListener("change", () => update());
  win.addEventListener?.("openai:set_globals", (e) =>
    update(e.detail?.globals?.theme),
  );
  app?.addEventListener("hostcontextchanged", (ctx) => update(ctx.theme));
  update();
  return () => update(app?.getHostContext()?.theme);
}
