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

  it("observes windows once and delivers the bar synchronously to every controller", async (t) => {
    const observation = t.mock.method(lumine.workspace, "observeWindows");
    const { mainModule } = await lumine.packages.activatePackage("status-bar");
    const service = mainModule.provideStatusBar();
    const bars = [];
    for (let i = 0; i < 3; i++) {
      service.observeWindows((bar) => {
        bars.push(bar);
        return { dispose() {} };
      });
    }
    assert.equal(observation.mock.callCount(), 1);
    assert.equal(bars.length, 3);
    assert.ok(bars.every((bar) => bar === mainModule.statusBar));
    assert.equal(mainModule.statusBarPanel, null);
  });

  it("creates an opted-in controller once at first visibility, even if the hidden panel moves", async (t) => {
    lumine.config.set("status-bar.isVisible", false);
    const { mainModule } = await lumine.packages.activatePackage("status-bar");
    const service = mainModule.provideStatusBar();
    const dispose = t.mock.fn();
    const create = t.mock.fn(() => ({ dispose }));
    const lease = service.observeWindows(create, { deferUntilVisible: true });
    assert.equal(create.mock.callCount(), 0);
    queuedAttachment();
    lumine.config.set("status-bar.fullWidth", false);
    assert.equal(create.mock.callCount(), 0);
    lumine.config.set("status-bar.isVisible", true);
    assert.equal(create.mock.callCount(), 1);
    const [bar, context] = create.mock.calls[0].arguments;
    assert.equal(bar, mainModule.statusBar);
    assert.equal(context.window, lumine.workspace.getMainWindow());
    lumine.config.set("status-bar.isVisible", false);
    lumine.config.set("status-bar.isVisible", true);
    lumine.config.set("status-bar.fullWidth", true);
    assert.equal(create.mock.callCount(), 1);
    lease.dispose();
    assert.equal(dispose.mock.callCount(), 1);
  });

  it("cancels a pending controller before first display and cleans up reentrant disposal", async (t) => {
    const { mainModule } = await lumine.packages.activatePackage("status-bar");
    const service = mainModule.provideStatusBar();
    const options = { deferUntilVisible: true };
    const skipped = t.mock.fn(() => ({ dispose() {} }));
    service.observeWindows(skipped, options).dispose();
    const dispose = t.mock.fn();
    const lease = service.observeWindows(() => {
      lease.dispose();
      return { dispose };
    }, options);
    queuedAttachment();
    assert.equal(skipped.mock.callCount(), 0);
    assert.equal(dispose.mock.callCount(), 1);
    const live = t.mock.fn(() => ({ dispose() {} }));
    service.observeWindows(live, options);
    assert.equal(live.mock.callCount(), 1);
  });

  it("retires an unshown controller with its activation", async (t) => {
    const { mainModule } = await lumine.packages.activatePackage("status-bar");
    const attach = queuedAttachment;
    const create = t.mock.fn(() => ({ dispose() {} }));
    mainModule.provideStatusBar().observeWindows(create, { deferUntilVisible: true });
    await lumine.packages.deactivatePackage("status-bar");
    await lumine.packages.activatePackage("status-bar");
    attach();
    queuedAttachment();
    assert.equal(create.mock.callCount(), 0);
  });

  it("reports a deferred failure without losing another window controller", async (t) => {
    const { mainModule } = await lumine.packages.activatePackage("status-bar");
    const service = mainModule.provideStatusBar();
    const report = t.mock.method(lumine.notifications, "addError", () => {});
    const mounted = t.mock.fn(() => ({ dispose() {} }));
    const options = { deferUntilVisible: true };
    service.observeWindows(() => {
      throw new Error("Broken contribution");
    }, options);
    const invalid = service.observeWindows(() => ({}), options);
    service.observeWindows(mounted, options);
    queuedAttachment();
    assert.equal(report.mock.callCount(), 2);
    assert.match(report.mock.calls[0].arguments[1].detail, /Broken contribution/);
    assert.match(report.mock.calls[1].arguments[1].detail, /disposable/);
    invalid.dispose();
    assert.equal(mounted.mock.callCount(), 1);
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
    assert.equal(addBottomPanel.mock.callCount(), 1);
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
