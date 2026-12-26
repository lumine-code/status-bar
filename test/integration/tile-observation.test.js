const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const StatusBarView = require("../../lib/status-bar-view");
const { Stamp } = require("../../lib/tile");

describe("Status bar tile observation", () => {
  let bars, standalone;

  beforeEach(() => {
    bars = [];
    standalone = [];
  });

  afterEach(() => {
    for (const bar of bars) bar.destroy();
    for (const stamp of standalone) stamp.dispose();
  });

  function createBar() {
    const bar = new StatusBarView();
    bars.push(bar);
    return bar;
  }

  it("owns one observer per window bar across both panels and disconnects it once", async (t) => {
    const NativeObserver = globalThis.MutationObserver;
    const observers = [];
    const constructed = t.mock.method(globalThis, "MutationObserver", function (callback) {
      const observer = new NativeObserver(callback);
      t.mock.method(observer, "disconnect");
      observers.push(observer);
      return observer;
    });
    const first = createBar();
    const second = createBar();
    const retired = document.createElement("status-bar-tile");
    const live = document.createElement("status-bar-tile");
    first.addLeftTile({ item: retired });
    first.addRightTile({ item: document.createElement("status-bar-tile") });
    second.addLeftTile({ item: document.createElement("status-bar-tile-group") });
    second.addRightTile({ item: live });
    assert.equal(constructed.mock.callCount(), 2);
    first.destroy();
    first.destroy();
    assert.equal(observers[0].disconnect.mock.callCount(), 1);
    assert.equal(observers[1].disconnect.mock.callCount(), 0);
    retired.className = "returned";
    live.className = "rerendered";
    await Promise.resolve();
    assert.equal(retired.classList.contains("status-bar-item"), false);
    assert.equal(live.classList.contains("status-bar-item"), true);
  });

  it("routes class repair only to its hosted root and leaves nested layout blocks unmarked", async (t) => {
    const bar = createBar();
    const first = document.createElement("status-bar-tile");
    const second = document.createElement("status-bar-tile");
    const nested = document.createElement("status-bar-tile");
    first.appendChild(nested);
    bar.addLeftTile({ item: first });
    const untouched = bar.addRightTile({ item: second });
    const mark = t.mock.method(untouched.stamp, "mark");
    first.className = "rerendered";
    nested.className = "inner-layout";
    const unregistered = document.createElement("status-bar-tile");
    bar.leftPanel.appendChild(unregistered);
    await Promise.resolve();
    assert.equal(first.classList.contains("status-bar-item"), true);
    assert.equal(second.classList.contains("status-bar-item"), true);
    assert.equal(nested.classList.contains("status-bar-item"), false);
    assert.equal(unregistered.classList.contains("status-bar-item"), false);
    assert.equal(mark.mock.callCount(), 0);
  });

  it("tracks group subtree replacements and stops repairing a removed child", async () => {
    const bar = createBar();
    const group = document.createElement("status-bar-tile-group");
    const removed = document.createElement("status-bar-tile");
    group.appendChild(removed);
    bar.addLeftTile({ item: group });
    const wrapper = document.createElement("span");
    const child = document.createElement("status-bar-tile");
    wrapper.appendChild(child);
    group.replaceChildren(wrapper);
    removed.className = "returned-child";
    await Promise.resolve();
    assert.equal(group.classList.contains("status-bar-item"), false);
    assert.equal(wrapper.classList.contains("status-bar-item"), false);
    assert.equal(child.classList.contains("status-bar-item"), true);
    assert.equal(removed.classList.contains("status-bar-item"), false);
    child.className = "react-rendered";
    await Promise.resolve();
    assert.equal(child.classList.contains("status-bar-item"), true);
  });

  it("ignores queued repair of a retired handle when another bar reuses its element", async () => {
    const first = createBar();
    const second = createBar();
    const item = document.createElement("status-bar-tile");
    const old = first.addLeftTile({ item });
    item.className = "pending-old-render";
    old.destroy();
    const current = second.addRightTile({ item });
    old.destroy();
    await Promise.resolve();
    assert.equal(item.parentElement, second.rightPanel);
    assert.equal(item.classList.contains("status-bar-item"), true);
    assert.deepEqual(first.getLeftTiles(), []);
    assert.deepEqual(second.getRightTiles(), [current]);
  });

  it("settles class repair without repeatedly writing the observer's own marker", async (t) => {
    const bar = createBar();
    const item = document.createElement("status-bar-tile");
    bar.addLeftTile({ item });
    const add = t.mock.method(item.classList, "add");
    item.className = "react-rendered";
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(
      add.mock.calls.map((call) => call.arguments),
      [["status-bar-item"]],
    );
    assert.equal(item.classList.contains("status-bar-item"), true);
  });

  it("repairs an owned root even while it is temporarily detached from its bar", async () => {
    const bar = createBar();
    const item = document.createElement("status-bar-tile");
    bar.addLeftTile({ item });
    item.remove();
    await Promise.resolve();
    item.className = "detached-render";
    await Promise.resolve();
    assert.equal(item.classList.contains("status-bar-item"), true);
    bar.leftPanel.appendChild(item);
    await Promise.resolve();
    assert.equal(item.parentElement, bar.leftPanel);
    assert.equal(item.classList.contains("status-bar-item"), true);
  });

  it("keeps another root's pending repair when one tile unregisters", async () => {
    const bar = createBar();
    const first = document.createElement("status-bar-tile");
    const second = document.createElement("status-bar-tile");
    const old = bar.addLeftTile({ item: first });
    bar.addRightTile({ item: second });
    second.className = "pending-render";
    old.destroy();
    await Promise.resolve();
    assert.equal(second.classList.contains("status-bar-item"), true);
    second.className = "next-render";
    await Promise.resolve();
    assert.equal(second.classList.contains("status-bar-item"), true);
    first.className = "returned";
    await Promise.resolve();
    assert.equal(first.classList.contains("status-bar-item"), false);
  });

  it("keeps standalone Stamp observation and teardown for ordinary roots and groups", async () => {
    const item = document.createElement("status-bar-tile");
    const ordinary = new Stamp(item);
    standalone.push(ordinary);
    assert.equal(item.classList.contains("status-bar-item"), true);
    item.className = "standalone-render";
    await Promise.resolve();
    assert.equal(item.classList.contains("status-bar-item"), true);
    const group = document.createElement("status-bar-tile-group");
    const grouped = new Stamp(group);
    standalone.push(grouped);
    const child = document.createElement("status-bar-tile");
    group.appendChild(child);
    await Promise.resolve();
    assert.equal(child.classList.contains("status-bar-item"), true);
    assert.equal(group.classList.contains("status-bar-item"), false);
    ordinary.dispose();
    grouped.dispose();
    item.className = "returned";
    child.className = "returned";
    await Promise.resolve();
    assert.equal(item.classList.contains("status-bar-item"), false);
    assert.equal(child.classList.contains("status-bar-item"), false);
  });

  it("rejects new tiles after the bar is destroyed without restarting observation", () => {
    const bar = createBar();
    bar.destroy();
    const item = document.createElement("status-bar-tile");
    assert.throws(
      () => bar.addLeftTile({ item }),
      (error) => error instanceof Error && /destroyed/.test(error.message),
    );
    assert.throws(
      () => bar.addRightTile({ item }),
      (error) => error instanceof Error && /destroyed/.test(error.message),
    );
    assert.deepEqual(bar.getLeftTiles(), []);
    assert.deepEqual(bar.getRightTiles(), []);
    assert.equal(item.classList.contains("status-bar-item"), false);
  });

  for (const side of ["Left", "Right"]) {
    it(`retires a staged ${side.toLowerCase()} tile if a class write destroys its bar`, (t) => {
      const bar = createBar();
      const item = document.createElement("status-bar-tile");
      const add = item.classList.add.bind(item.classList);
      t.mock.method(item.classList, "add", (...tokens) => {
        add(...tokens);
        bar.destroy();
      });
      let retired;
      assert.doesNotThrow(() => {
        retired = bar[`add${side}Tile`]({ item });
      });
      assert.equal(retired.destroyed, true);
      assert.equal(retired.stamp, null);
      assert.deepEqual(bar.getLeftTiles(), []);
      assert.deepEqual(bar.getRightTiles(), []);
      assert.equal(item.parentElement, null);
      assert.equal(item.classList.contains("status-bar-item"), false);
      retired.destroy();
    });
  }
});
