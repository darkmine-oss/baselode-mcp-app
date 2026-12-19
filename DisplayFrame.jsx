/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { viewerHeight } from "./display.js";
import "./display.css";

export function DisplayFrame({ display, children }) {
  const { fullscreen, enabled, pending, message, insets } =
    useSyncExternalStore(display.subscribe, display.getSnapshot);
  const frame = useRef(null);
  const content = useRef(null);
  const viewer = useRef(null);
  const [height, setHeight] = useState();

  useLayoutEffect(() => {
    if (!fullscreen) return;
    const resize = () =>
      setHeight(viewerHeight(frame.current, content.current, viewer.current));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame.current);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [fullscreen, insets]);

  return (
    <div
      ref={frame}
      className={fullscreen ? "baselode-chat-fullscreen" : undefined}
    >
      <div
        ref={content}
        style={
          fullscreen && insets
            ? {
                paddingTop: insets.top,
                paddingRight: insets.right,
                paddingBottom: insets.bottom,
                paddingLeft: insets.left,
              }
            : undefined
        }
      >
        {enabled && (
          <div
            className="baselode-chat-display"
            style={fullscreen ? { top: insets?.top } : undefined}
          >
            <span role="status">{message}</span>
            <button type="button" onClick={display.toggle} disabled={pending}>
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path
                  d={
                    fullscreen
                      ? "M2 5h3V2m6 0v3h3m0 6h-3v3m-6 0v-3H2"
                      : "M2 5V2h3m6 0h3v3m0 6v3h-3m-6 0H2v-3"
                  }
                />
              </svg>
              {fullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
          </div>
        )}
        <div ref={viewer}>{children(fullscreen ? height : undefined)}</div>
      </div>
    </div>
  );
}
