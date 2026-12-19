/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import BlockModelWidget from "baselode/viz/BlockModelWidget.jsx";
import "./block-details.css";

// Baselode picks the row. Use that same row for its popup and for follow-ups.
export function BlockScene({ Component, onBlockSelectionChange, ...props }) {
  const frame = useRef(null);
  const pendingClick = useRef(null);
  const [card, setCard] = useState(null);
  const [unshared, setUnshared] = useState(null);
  const selected = card?.block ?? null;
  useEffect(() => {
    let current = true;
    onBlockSelectionChange(selected).then((shared) => {
      if (current) setUnshared(shared ? null : selected);
    });
    return () => {
      current = false;
    };
  }, [onBlockSelectionChange, selected]);

  const showBlock = useCallback(({ block }) => {
    const viewport = frame.current?.querySelector(
      ".baselode-tool-3d-scene__viewport",
    );
    if (viewport && block) {
      setCard({ block, viewport, side: pendingClick.current ?? "left" });
      pendingClick.current = null;
    }
  }, []);

  function captureClick(event) {
    if (
      event.button !== 0 ||
      !event.target.matches(".baselode-tool-3d-scene__viewport > canvas")
    )
      return;
    const { left, width } = event.target.getBoundingClientRect();
    pendingClick.current = event.clientX < left + width / 2 ? "right" : "left";
  }

  function finishClick() {
    // A hit consumes the click in the native canvas listener, before bubbling.
    // Only clear on a miss, so switching blocks never sends a spurious null.
    if (pendingClick.current) setCard(null);
    pendingClick.current = null;
  }

  function close() {
    card.viewport.querySelector("canvas")?.focus({ preventScroll: true });
    setCard(null);
  }

  return (
    <div
      ref={frame}
      onClickCapture={captureClick}
      onClick={finishClick}
      onKeyDownCapture={(e) => {
        if (card && e.key === "Escape") close();
      }}
    >
      <Component {...props} onBlockClick={showBlock} />
      {card &&
        createPortal(
          <aside
            className="baselode-chat-block"
            data-side={card.side}
            data-baselode-scroll=""
            aria-label="Selected block"
            aria-live="polite"
            tabIndex={0}
          >
            {unshared === selected && (
              <div role="status">
                ChatGPT couldn’t receive this selection. Include the block
                details in your question.
              </div>
            )}
            <BlockModelWidget clickedBlock={card.block} onPopupClose={close} />
          </aside>,
          card.viewport,
        )}
    </div>
  );
}
