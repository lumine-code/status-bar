const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const PACKAGE_ROOT = path.join(__dirname, "../..");

describe("activation bootstrap", () => {
  let queuedAttachment;

  beforeEach(async (t) => {
    t.mock.method(globalThis, "queueMicrotask", (callback) => {
      queuedAttachment = callback;
    });

    lumine.packages.loadPackage(PACKAGE_ROOT);
    lumine.config.set("status-bar.fullWidth", true);
    lumine.config.set("status-bar.isVisible", true);
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("status-bar");
  });

  it("publishes a detached tile service before attaching its panel", async (t) => {
    const addFooterPanel = t.mock.method(lumine.workspace, "addFooterPanel");
    const addBottomPanel = t.mock.method(lumine.workspace, "addBottomPanel");
    const pack = await lumine.packages.activatePackage("status-bar");
    const { mainModule } = pack;
    const service = mainModule.provideStatusBar().forWindow(lumine.workspace.getMainWindow());
    const item = document.createElement("div");

    service.addLeftTile({ item });

    assert.equal(mainModule.statusBarPanel, null);
    assert.ok(mainModule.statusBar.element.contains(item));
    assert.equal(addFooterPanel.mock.callCount(), 0);
    assert.equal(addBottomPanel.mock.callCount(), 0);

    lumine.config.set("status-bar.fullWidth", false);
    lumine.commands.dispatch(lumine.views.getView(lumine.workspace), "status-bar:toggle");

    assert.equal(lumine.config.get("status-bar.isVisible"), false);

    queuedAttachment();

    assert.notEqual(mainModule.statusBarPanel, null);
    assert.ok(addBottomPanel.mock.callCount() > 0);
    assert.equal(mainModule.statusBarPanel.isVisible(), false);
  });

  it("cancels a pending panel attachment when deactivated", async (t) => {
    const pack = await lumine.packages.activatePackage("status-bar");
    const { mainModule } = pack;
    const addFooterPanel = t.mock.method(lumine.workspace, "addFooterPanel");
    const addBottomPanel = t.mock.method(lumine.workspace, "addBottomPanel");

    await lumine.packages.deactivatePackage("status-bar");
    queuedAttachment();

    assert.equal(addFooterPanel.mock.callCount(), 0);
    assert.equal(addBottomPanel.mock.callCount(), 0);
    assert.equal(mainModule.statusBarPanel, null);
  });
});
