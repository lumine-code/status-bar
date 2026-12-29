const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Disposable } = require("lumine");

describe("Status bar window contributions", () => {
  let service, leases;
  beforeEach(async () => {
    const pack = await lumine.packages.activatePackage("status-bar");
    service = pack.mainModule.provideStatusBar();
    leases = [];
  });
  afterEach(async () => {
    for (const lease of leases) lease.dispose();
    await lumine.workspace.discardEditorWindows();
  });

  it("reuses the registered bar without copying the window list for each service", (t) => {
    const window = lumine.workspace.getMainWindow();
    const bar = service.forWindow(window);
    const windows = t.mock.method(lumine.workspace, "getWindows");
    for (let i = 0; i < 5; i++) assert.equal(service.forWindow(window), bar);
    assert.equal(windows.mock.callCount(), 0);
    assert.throws(() => service.forWindow({ isDestroyed: () => false }), /live window/);
  });

  it("keeps the detached footer mounted when the main window changes its bar width", async (t) => {
    const previous = lumine.config.get("status-bar.fullWidth");
    t.after(() => lumine.config.set("status-bar.fullWidth", previous));
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    const footer = service.forWindow(extra);
    const panel = footer.element.parentElement;
    const tile = extra.getDocument().createElement("button");
    footer.addRightTile({ item: tile });
    tile.focus();
    assert.equal(extra.getDocument().activeElement, tile);
    lumine.config.set("status-bar.fullWidth", !previous);
    assert.equal(footer.element.parentElement, panel);
    assert.equal(extra.getDocument().activeElement, tile);
  });

  it("keeps a newer panel if the old panel's teardown changes its host again", () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    const main = lumine.packages.getActivePackage("status-bar").mainModule;
    const window = lumine.workspace.getMainWindow();
    const { bottom, footer } = lumine.workspace.panelContainers;
    const view = service.forWindow(window);
    const panels = () =>
      [...bottom.panels, ...footer.panels].filter((panel) => panel.getItem() === view);
    main.statusBarPanel.onDidDestroy(() => main.attachStatusBar(true, true, window));
    main.attachStatusBar(false, true, window);
    assert.equal(panels().length, 1);
    assert.ok(footer.panels.includes(main.statusBarPanel));
    assert.equal(view.element.parentElement, main.statusBarPanel.getElement());
  });

  it("preserves focus in a visible status control across a host change", (t) => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    const previous = lumine.config.get("status-bar.fullWidth");
    t.after(() => lumine.config.set("status-bar.fullWidth", previous));
    const tile = document.createElement("input");
    const bar = service.forWindow(lumine.workspace.getMainWindow());
    bar.addLeftTile({ item: tile });
    tile.value = "Text sample";
    tile.focus();
    tile.setSelectionRange(2, 6);
    lumine.config.set("status-bar.fullWidth", !previous);
    assert.equal(document.activeElement, tile);
    assert.deepEqual([tile.selectionStart, tile.selectionEnd], [2, 6]);
    const other = document.createElement("button");
    globalThis.attachToDOM(other);
    t.after(() => other.remove());
    const main = lumine.packages.getActivePackage("status-bar").mainModule;
    main.statusBarPanel.onDidDestroy(() => other.focus());
    lumine.config.set("status-bar.fullWidth", previous);
    assert.equal(document.activeElement, other);
  });

  it("skips a closed hidden window and creates controllers for the remaining visible bars", async () => {
    lumine.config.set("status-bar.isVisible", false);
    const retired = await lumine.workspace.openEditorWindow({ show: false });
    const mounted = [];
    const disposed = [];
    const lease = service.observeWindows(
      (bar, { window }) => {
        mounted.push(window);
        assert.equal(bar.element.ownerDocument, window.getDocument());
        return new Disposable(() => disposed.push(window));
      },
      { windows: "all", deferUntilVisible: true },
    );
    leases.push(lease);
    await lumine.workspace.releaseEditorWindow(retired);
    const next = await lumine.workspace.openEditorWindow({ show: false });
    assert.equal(mounted.length, 0);
    lumine.config.set("status-bar.isVisible", true);
    assert.equal(mounted.length, 2);
    assert.equal(mounted[0], lumine.workspace.getMainWindow());
    assert.equal(mounted[1], next);
    await lumine.workspace.releaseEditorWindow(next);
    assert.equal(disposed.length, 1);
    assert.equal(disposed[0], next);
    lease.dispose();
    assert.equal(disposed.length, 2);
    assert.equal(disposed[1], lumine.workspace.getMainWindow());
  });

  it("destroys the local view even when its panel fails during withdrawal", (t) => {
    const main = lumine.packages.getActivePackage("status-bar").mainModule;
    const window = {};
    const failure = new Error("Cannot detach panel");
    const view = { destroy: t.mock.fn() };
    const pending = new Set([() => {}]);
    main.viewsByWindow.set(window, {
      pending,
      view,
      panel: {
        destroy() {
          throw failure;
        },
      },
    });
    assert.throws(
      () => main.releaseWindow(window),
      (error) => error === failure,
    );
    main.releaseWindow(window);
    assert.equal(view.destroy.mock.callCount(), 1);
    assert.equal(pending.size, 0);
    assert.equal(main.viewsByWindow.has(window), false);
  });

  it("defaults to main and creates independent all-window tiles in present and future hosts", async () => {
    const first = await lumine.workspace.openEditorWindow({ show: false });
    const mainOnly = [];
    const all = [];
    const disposed = [];
    const create = (records) => (context) => {
      const element = context.document.createElement("status-bar-tile");
      element.textContent = context.window.persistentId;
      records.push({ ...context, element });
      return { element, dispose: () => disposed.push(element) };
    };
    leases.push(service.addLeftTile({ create: create(mainOnly), priority: 10 }));
    const shared = service.addRightTile({ windows: "all", create: create(all), priority: 20 });
    leases.push(shared);
    const second = await lumine.workspace.openEditorWindow({ show: false });
    assert.deepEqual(
      mainOnly.map((entry) => entry.window),
      [lumine.workspace.getMainWindow()],
    );
    assert.deepEqual(
      all.map((entry) => entry.window),
      lumine.workspace.getWindows(),
    );
    assert.equal(new Set(all.map((entry) => entry.element)).size, 3);
    for (const entry of all) {
      assert.equal(entry.element.ownerDocument, entry.window.getDocument());
      assert.equal(entry.editorContainer, entry.window.getEditorContainer());
      assert.equal(
        service.getRightTiles(entry.window).some((tile) => tile.getItem() === entry.element),
        true,
      );
    }
    await lumine.workspace.releaseEditorWindow(first);
    assert.ok(disposed.includes(all[1].element));
    shared.dispose();
    assert.equal(
      disposed.filter((element) => all.some((entry) => entry.element === element)).length,
      3,
    );
    await lumine.workspace.releaseEditorWindow(second);
    await lumine.workspace.openEditorWindow({ show: false });
    assert.equal(all.length, 3);
  });

  it("disposes local controllers and prevents an old service reaching a later activation", async (t) => {
    const destroyed = t.mock.fn();
    leases.push(
      service.observeWindows(
        (bar, { document }) => {
          const tile = bar.addLeftTile({ item: document.createElement("status-bar-tile") });
          return new Disposable(() => {
            tile.destroy();
            destroyed();
          });
        },
        { windows: "all" },
      ),
    );
    await lumine.workspace.openEditorWindow({ show: false });
    await lumine.packages.deactivatePackage("status-bar");
    assert.equal(destroyed.mock.callCount(), 2);
    await lumine.packages.activatePackage("status-bar");
    assert.throws(
      () => service.addLeftTile({ create: () => ({}) }),
      (error) => error instanceof Error && /disposed/.test(error.message),
    );
  });
});
