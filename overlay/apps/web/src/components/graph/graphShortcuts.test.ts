import { describe, expect, it } from "vite-plus/test";

import {
  graphBoardKeyBinding,
  graphKeyBinding,
  graphKeyLabels,
  GRAPH_KEY_BINDINGS,
} from "./graphShortcuts";

function press(
  key: string,
  code: string,
  modifiers: Partial<Record<"meta" | "ctrl" | "shift" | "alt", boolean>> = {},
) {
  return {
    key,
    code,
    metaKey: modifiers.meta ?? false,
    ctrlKey: modifiers.ctrl ?? false,
    shiftKey: modifiers.shift ?? false,
    altKey: modifiers.alt ?? false,
  };
}

const commandOf = (event: ReturnType<typeof press>, mac = false) =>
  graphKeyBinding(event, mac)?.command ?? null;

describe("graphKeyBinding", () => {
  it("tells F, Ctrl+F and Alt+F apart, Option+F on a Mac included", () => {
    expect(commandOf(press("f", "KeyF"))).toBe("maximizeWindow");
    expect(commandOf(press("f", "KeyF", { ctrl: true }))).toBe("search");
    expect(commandOf(press("f", "KeyF", { meta: true }), true)).toBe("search");
    expect(commandOf(press("ƒ", "KeyF", { alt: true }), true)).toBe("toggleTopicLabels");
    expect(commandOf(press("f", "KeyF", { meta: true }))).toBeNull();
  });

  it("pans with plain arrows and WASD at any Shift, and nudges with Alt+arrows", () => {
    expect(commandOf(press("ArrowLeft", "ArrowLeft"))).toBe("pan");
    expect(commandOf(press("W", "KeyW", { shift: true }))).toBe("pan");
    expect(commandOf(press("ArrowLeft", "ArrowLeft", { alt: true, shift: true }))).toBe("nudge");
  });

  it("tells keys apart by Shift where Shift changes the command", () => {
    expect(commandOf(press("n", "KeyN"))).toBe("nextNeedsYou");
    expect(commandOf(press("N", "KeyN", { shift: true }))).toBe("previousNeedsYou");
    expect(commandOf(press("z", "KeyZ"))).toBe("zoomSelection");
    expect(commandOf(press("z", "KeyZ", { ctrl: true }))).toBe("undo");
    expect(commandOf(press("Z", "KeyZ", { ctrl: true, shift: true }))).toBe("redo");
    expect(commandOf(press("Tab", "Tab", { shift: true }))).toBe("selectPrevious");
    expect(commandOf(press("?", "Slash", { shift: true }))).toBe("shortcuts");
    expect(commandOf(press("/", "Slash"))).toBe("search");
  });

  it("groups with G and ungroups with U or Ctrl+Shift+G, leaving Ctrl+G to switch views", () => {
    expect(commandOf(press("g", "KeyG"))).toBe("group");
    expect(commandOf(press("u", "KeyU"))).toBe("ungroup");
    expect(commandOf(press("g", "KeyG", { ctrl: true }))).toBe("toggleChat");
    expect(commandOf(press("G", "KeyG", { ctrl: true, shift: true }))).toBe("ungroup");
    expect(commandOf(press("g", "KeyG", { meta: true }), true)).toBe("toggleChat");
    expect(commandOf(press("g", "KeyG", { meta: true }))).toBeNull();
    expect(commandOf(press("g", "KeyG", { ctrl: true, alt: true }))).toBeNull();
    expect(commandOf(press("G", "KeyG", { meta: true, shift: true }), true)).toBe("ungroup");
    expect(commandOf(press("G", "KeyG", { shift: true }))).toBeNull();
  });

  it("binds no key twice for the same modifiers", () => {
    const seen = new Set<string>();
    for (const binding of GRAPH_KEY_BINDINGS) {
      for (const key of binding.keys) {
        for (const shift of binding.shift === undefined ? [false, true] : [binding.shift]) {
          const id = `${binding.mod} ${binding.alt ?? false} ${shift} ${key}`;
          expect(seen.has(id), id).toBe(false);
          seen.add(id);
        }
      }
    }
  });
});

describe("graphBoardKeyBinding", () => {
  it("acts on G and U only while the board has the keyboard", () => {
    const g = press("g", "KeyG");
    const u = press("u", "KeyU");
    expect(graphBoardKeyBinding(g, "board", false)?.command).toBe("group");
    expect(graphBoardKeyBinding(u, "board", false)?.command).toBe("ungroup");
    expect(graphBoardKeyBinding(g, "text", false)).toBeNull();
    expect(graphBoardKeyBinding(u, "text", false)).toBeNull();
    expect(graphBoardKeyBinding(g, "window", false)).toBeNull();
    expect(graphBoardKeyBinding(u, "window", true)).toBeNull();
  });
});

describe("graphKeyLabels", () => {
  it("writes each alternative key as its own group with the binding's modifiers", () => {
    const redo = GRAPH_KEY_BINDINGS.find((binding) => binding.command === "redo")!;
    expect(graphKeyLabels(redo, false)).toEqual([["Ctrl", "Shift", "Z"]]);
    expect(graphKeyLabels(redo, true)).toEqual([["⌘", "⇧", "Z"]]);
    const fit = GRAPH_KEY_BINDINGS.find((binding) => binding.command === "fit")!;
    expect(graphKeyLabels(fit, false)).toEqual([["Space"]]);
  });

  it("labels the first group and ungroup bindings, which the sheet and hint show, G and U", () => {
    const first = (command: string) =>
      GRAPH_KEY_BINDINGS.find((binding) => binding.command === command)!;
    expect(graphKeyLabels(first("group"), false)).toEqual([["G"]]);
    expect(graphKeyLabels(first("ungroup"), true)).toEqual([["U"]]);
    expect(
      GRAPH_KEY_BINDINGS.filter(
        (binding) =>
          (binding.command === "group" || binding.command === "ungroup") && binding.alias !== true,
      ).map((binding) => graphKeyLabels(binding, false)),
    ).toEqual([[["G"]], [["U"]]]);
  });
});
