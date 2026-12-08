"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Pos = { left: number; top: number; below: boolean };

/** Info icon whose bubble is portaled to <body>, so card overflow never clips it. */
export function InfoTip({ children }: { children: ReactNode }) {
  const [pos, setPos] = useState<Pos | null>(null);

  const show = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const below = rect.top < 150;
    const left = Math.min(Math.max(rect.left + rect.width / 2, 130), window.innerWidth - 130);
    setPos({ left, top: below ? rect.bottom + 8 : rect.top - 8, below });
  };

  return (
    <span
      className="info-tip"
      tabIndex={0}
      role="note"
      onMouseEnter={(event) => show(event.currentTarget)}
      onMouseLeave={() => setPos(null)}
      onFocus={(event) => show(event.currentTarget)}
      onBlur={() => setPos(null)}
    >
      <span className="info-tip__icon" aria-hidden="true">i</span>
      {pos
        ? createPortal(
            <span
              className={`info-tip__bubble${pos.below ? " is-below" : ""}`}
              role="tooltip"
              style={{ left: pos.left, top: pos.top }}
            >
              {children}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
