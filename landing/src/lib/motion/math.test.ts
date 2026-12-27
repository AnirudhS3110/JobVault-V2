import { expect, it } from "vitest";
import { heldProgress, sceneProgress, textFade } from "./math";

const view = { height: 900, bar: 64, left: 5000 };

it("runs a scene from the bottom edge to the middle", () => {
  expect(sceneProgress({ top: 900, height: 300 }, view)).toBe(0);
  expect(sceneProgress({ top: 300, height: 300 }, view)).toBe(1);
  expect(sceneProgress({ top: -500, height: 300 }, view)).toBe(1);
});
it("finishes a scene the page cannot scroll further", () => {
  expect(sceneProgress({ top: 700, height: 300 }, { ...view, left: 0 })).toBe(1);
});
it("holds a scene until just before its track ends", () => {
  expect(heldProgress({ top: 900, height: 2000 }, view)).toBe(0);
  expect(heldProgress({ top: 64 - (2000 - 836), height: 2000 }, view)).toBe(1);
});
it("shows a text fully between the edges only", () => {
  expect(textFade({ top: 400, height: 60 }, view)).toEqual({ opacity: 1, y: 0 });
  expect(textFade({ top: 900, height: 60 }, view).opacity).toBe(0);
  expect(textFade({ top: 0, height: 60 }, view).opacity).toBe(0);
});
it("never leaves the last text of the page faded", () => {
  expect(textFade({ top: 890, height: 5 }, { ...view, left: 0 }).opacity).toBe(1);
});
