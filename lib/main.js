const { CompositeDisposable, Disposable, WindowContributionRegistry } = require("lumine");
const StatusBarView = require("./status-bar-view");

// A hidden bar does not need presentation-only controllers. Keep the
// registration live so disconnecting its provider cancels pending creation.
function waitForVisibleBar(record, create) {
  let controller;
  const mount = () => {
    const instance = create();
    if (typeof instance?.dispose !== "function")
      throw new TypeError("A status bar controller must return a disposable.");
    // The factory can disconnect its own service while mounting.
    if (lease.disposed) instance.dispose();
    else controller = instance;
  };
  const lease = new Disposable(() => {
    record.pending.delete(mount);
    controller?.dispose();
  });
  record.pending.add(mount);
  return lease;
}

function mountVisibleControllers(record) {
  for (const mount of record.pending) {
    if (!record.panel.isVisible()) break;
    record.pending.delete(mount);
    try {
      mount();
    } catch (error) {
      // The service handshake has already completed. Report each failure
      // without preventing unrelated controllers from appearing.
      lumine.notifications.addError("Unable to create a status bar control", {
        detail: error?.stack ?? String(error),
        dismissable: true,
      });
    }
  }
}

module.exports = {
  activate() {
    this.subscriptions = new CompositeDisposable();

    const views = (this.viewsByWindow = new Map());
    this.statusBarPanel = null;
    this.fullWidth = lumine.config.get("status-bar.fullWidth");
    this.visible = lumine.config.get("status-bar.isVisible");
    this.contributions = new WindowContributionRegistry({
      workspace: lumine.workspace,
      mount: (window, options) =>
        this.getStatusBar(window)[options.side === "left" ? "addLeftTile" : "addRightTile"](
          options,
        ),
    });
    this.subscriptions.add(this.contributions);
    // The host is the registry's first contribution in each window. Its
    // detached view already exists when the first client adds a tile.
    this.contributions.observe({
      windows: "all",
      create: ({ window, document }) => {
        const record = this.viewsByWindow.get(window) ?? this.createBar(window, document);
        if (window.isMain()) this.statusBar = record.view;
        queueMicrotask(() => {
          if (this.viewsByWindow.get(window) === record && !window.isDestroyed())
            this.attachStatusBar(this.fullWidth, this.visible, window);
        });
        return new Disposable(() => this.releaseWindow(window, views));
      },
    });

    this.subscriptions.add(
      lumine.config.onDidChange("status-bar.fullWidth", ({ newValue }) => {
        this.fullWidth = newValue;
        for (const [window, record] of this.viewsByWindow)
          if (record.panel) this.attachStatusBar(newValue, this.visible, window);
      }),
      lumine.config.onDidChange("status-bar.isVisible", ({ newValue }) => {
        this.updateStatusBarVisibility(newValue);
      }),
      lumine.commands.add("lumine-workspace", "status-bar:toggle", () => {
        lumine.config.set("status-bar.isVisible", !this.visible);
      }),
    );
  },

  deactivate() {
    const views = this.viewsByWindow;
    const subscriptions = this.subscriptions;
    this.subscriptions = null;
    this.statusBarPanel = null;
    this.statusBar = null;

    if (lumine.__workspaceView != null) {
      delete lumine.__workspaceView.statusBar;
    }
    const cleanup = new CompositeDisposable();
    if (subscriptions) cleanup.add(subscriptions);
    for (const window of views?.keys() ?? [])
      cleanup.add(new Disposable(() => this.releaseWindow(window, views)));
    cleanup.dispose();
  },

  updateStatusBarVisibility(visible) {
    this.visible = visible;
    for (const { panel } of this.viewsByWindow.values()) {
      if (visible) panel?.show();
      else panel?.hide();
    }
  },

  provideStatusBar() {
    const contributions = this.contributions;
    const getStatusBar = (window) => {
      if (contributions.disposed) throw new Error("The status bar service has been disposed.");
      return this.getStatusBar(window);
    };
    return {
      forWindow: getStatusBar,
      observeWindows: (callback, { windows = "main", deferUntilVisible = false } = {}) =>
        contributions.observe({
          windows,
          create: (context) => {
            const bar = getStatusBar(context.window);
            if (deferUntilVisible) {
              const record = this.viewsByWindow.get(context.window);
              if (!record.panel?.isVisible())
                return waitForVisibleBar(record, () => callback(bar, context));
            }
            return callback(bar, context);
          },
        }),
      addLeftTile: (options) => contributions.add({ ...options, side: "left" }),
      addRightTile: (options) => contributions.add({ ...options, side: "right" }),
      getLeftTiles: (window = lumine.workspace.getMainWindow()) =>
        getStatusBar(window).getLeftTiles(),
      getRightTiles: (window = lumine.workspace.getMainWindow()) =>
        getStatusBar(window).getRightTiles(),
    };
  },

  getStatusBar(window) {
    const record = this.viewsByWindow.get(window);
    if (record && !window.isDestroyed()) return record.view;
    // An earlier workspace observer may request the new window's bar
    // before the contribution registry receives its own notification.
    if (!lumine.workspace.getWindows().includes(window) || window.isDestroyed())
      throw new Error("The status bar requires a live window of this workspace.");
    if (this.contributions.disposed) throw new Error("The status bar service is not active.");
    return this.createBar(window, window.getDocument()).view;
  },

  createBar(window, document) {
    const record = {
      view: new StatusBarView(document ?? globalThis.document),
      panel: null,
      pending: new Set(),
    };
    this.viewsByWindow.set(window, record);
    return record;
  },

  releaseWindow(window, views = this.viewsByWindow) {
    const record = views.get(window);
    if (!record) return;
    views.delete(window);
    record.pending.clear();
    new CompositeDisposable(
      new Disposable(() => record.panel?.destroy()),
      new Disposable(() => record.view.destroy()),
    ).dispose();
  },

  attachStatusBar(fullWidth, visible, window = lumine.workspace.getMainWindow()) {
    this.fullWidth = fullWidth;
    this.visible = visible;

    const record = this.viewsByWindow.get(window);
    if (!record) return;
    record.panel?.destroy();

    const panelArgs = { item: record.view, priority: 0, visible };
    if (fullWidth || !window.isMain()) {
      record.panel = window.addFooterPanel(panelArgs);
    } else {
      record.panel = lumine.workspace.addBottomPanel(panelArgs);
    }
    if (window.isMain()) this.statusBarPanel = record.panel;
    // Panel.destroy disposes this subscription when the bar changes host.
    record.panel.onDidChangeVisible((shown) => {
      if (shown) mountVisibleControllers(record);
    });
    if (record.panel.isVisible()) mountVisibleControllers(record);
  },
};
