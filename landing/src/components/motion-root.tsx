"use client";

import { useEffect } from "react";
import { addPart } from "@/lib/motion/loop";
import { textFade } from "@/lib/motion/math";

/**
 * Fades every element marked `data-fade` in and out with the scroll. `data-fade="out"` is for the opening, which is
 * on screen from the start and only fades out. The elements must be static: they are looked up once.
 */
export function MotionRoot() {
  useEffect(() => {
    const texts = [...document.querySelectorAll<HTMLElement>("[data-fade]")].map((el) => ({ el, y: 0, opacity: 1 }));
    return addPart({
      read: (view) => texts.map(({ el, y }) => {
        const box = el.getBoundingClientRect();
        return textFade({ top: box.top - y, height: box.height }, view, el.dataset.fade === "out");
      }),
      write(fades) {
        texts.forEach((text, i) => {
          const opacity = Math.round(fades[i].opacity * 1000) / 1000, y = Math.round(fades[i].y * 10) / 10;
          if (opacity === text.opacity && y === text.y) return;
          text.opacity = opacity; text.y = y;
          text.el.style.setProperty("--o", String(opacity));
          text.el.style.setProperty("--y", `${y}px`);
        });
      },
      finish() {
        texts.forEach((text) => {
          text.opacity = 1; text.y = 0;
          text.el.style.removeProperty("--o"); text.el.style.removeProperty("--y");
        });
      },
    });
  }, []);
  return null;
}
