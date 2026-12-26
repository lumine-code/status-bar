const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Status Bar owned tile teardown", () => {
  let service, subscription, oldTile, liveTile, item;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"])
      t.mock.method(lumine.shell, method, async () => {});
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("status-bar");
    subscription = lumine.packages.serviceHub.consume("status-bar", "^2.0.0", (next) => {
      service = next.forWindow(lumine.workspace.getMainWindow());
    });
    item = document.createElement("status-bar-tile");
    item.textContent = "Owned indicator";
  });

  afterEach(async () => {
    oldTile?.destroy();
    liveTile?.destroy();
    subscription?.dispose();
    await lumine.packages.deactivatePackage("status-bar");
    item?.remove();
    service = subscription = oldTile = liveTile = item = null;
  });

  it("releases a hosted indicator's observer when its provider is deactivated", async () => {
    const retired = service;
    oldTile = service.addLeftTile({ item, priority: 10 });
    await lumine.packages.deactivatePackage("status-bar");
    item.className = "returned-indicator";
    await Promise.resolve();
    assert.equal(item.classList.contains("status-bar-item"), false);
    assert.deepEqual(retired.getLeftTiles(), []);
  });

  it("keeps a reused indicator visible when the previous generation's cleanup arrives later", async () => {
    oldTile = service.addRightTile({ item, priority: 10 });
    await lumine.packages.deactivatePackage("status-bar");
    const pack = await lumine.packages.activatePackage("status-bar");
    liveTile = service.addRightTile({ item, priority: 20 });
    oldTile.destroy();
    await Promise.resolve();
    assert.equal(item.parentElement, pack.mainModule.statusBar.rightPanel);
    assert.equal(item.classList.contains("status-bar-item"), true);
    assert.deepEqual(service.getRightTiles(), [liveTile]);
  });

  it("keeps ordinary live tile destruction working on both sides", () => {
    oldTile = service.addLeftTile({ item, priority: 10 });
    const right = document.createElement("status-bar-tile");
    liveTile = service.addRightTile({ item: right, priority: 20 });
    oldTile.destroy();
    assert.deepEqual(service.getLeftTiles(), []);
    assert.equal(item.classList.contains("status-bar-item"), false);
    assert.deepEqual(service.getRightTiles(), [liveTile]);
    assert.notEqual(right.parentElement, null);
  });
});
