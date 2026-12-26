const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Status bar tile lifetime", () => {
  let bar, view;

  beforeEach(async () => {
    const pack = await lumine.packages.activatePackage("status-bar");
    bar = pack.mainModule.provideStatusBar().forWindow(lumine.workspace.getMainWindow());
    view = pack.mainModule.statusBar;
    globalThis.attachToDOM(lumine.workspace.getElement());
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("status-bar");
  });

  for (const side of ["Left", "Right"]) {
    it(`preserves other ${side.toLowerCase()} tiles when a handle is destroyed twice`, () => {
      const first = document.createElement("status-bar-tile");
      const second = document.createElement("status-bar-tile");
      const retired = bar[`add${side}Tile`]({ item: first, priority: 1 });
      const live = bar[`add${side}Tile`]({ item: second, priority: 3 });
      retired.destroy();
      retired.destroy();
      assert.deepEqual(bar[`get${side}Tiles`](), [live]);
      assert.equal(second.parentElement, view[`${side.toLowerCase()}Panel`]);
      assert.equal(second.classList.contains("status-bar-item"), true);
      live.destroy();
    });
  }

  it("does not remove or unstamp an item reused by a new tile", async () => {
    const item = document.createElement("status-bar-tile");
    const old = bar.addLeftTile({ item, priority: 1 });
    old.destroy();
    assert.equal(old.stamp, null);
    const replacement = bar.addLeftTile({ item, priority: 2 });
    old.destroy();
    await Promise.resolve();
    assert.deepEqual(bar.getLeftTiles(), [replacement]);
    assert.equal(item.parentElement, view.leftPanel);
    assert.equal(item.classList.contains("status-bar-item"), true);
    replacement.destroy();
  });

  it("ignores old cleanup after package reactivation and item reuse", async () => {
    const item = document.createElement("status-bar-tile");
    const old = bar.addLeftTile({ item, priority: 1 });
    old.destroy();
    await lumine.packages.deactivatePackage("status-bar");
    const pack = await lumine.packages.activatePackage("status-bar");
    bar = pack.mainModule.provideStatusBar().forWindow(lumine.workspace.getMainWindow());
    view = pack.mainModule.statusBar;
    const replacement = bar.addLeftTile({ item, priority: 2 });
    old.destroy();
    assert.equal(item.parentElement, view.leftPanel);
    assert.deepEqual(bar.getLeftTiles(), [replacement]);
    replacement.destroy();
  });
});
