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
        persistent: true,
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
        // Detached windows always use their footer. Remounting it would
        // discard focus in an unrelated window's control.
        const main = lumine.workspace.getMainWindow();
        if (this.viewsByWindow.get(main)?.panel) this.attachStatusBar(newValue, this.visible, main);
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
    const record = this.viewsByWindow.get(window);
    if (!record) return;
    this.fullWidth = fullWidth;
    this.visible = visible;
    const previous = record.panel;
    const current = () => this.viewsByWindow.get(window) === record && record.panel === previous;
    const element = record.view.element;
    const document = element.ownerDocument;
    const focused = document.activeElement;
    const restoreFocus = focused && element.contains(focused);
    // Panel lifecycle callbacks may tear down the bar or select another host.
    previous?.destroy();
    if (!current()) return;
    const panelArgs = { item: record.view, priority: 0, visible: this.visible };
    const panel =
      fullWidth || !window.isMain()
        ? window.addFooterPanel(panelArgs)
        : lumine.workspace.addBottomPanel(panelArgs);
    if (!current()) {
      panel.destroy();
      return;
    }
    record.panel = panel;
    if (window.isMain()) this.statusBarPanel = panel;
    // Panel.destroy disposes this subscription when the bar changes host.
    panel.onDidChangeVisible((shown) => {
      if (shown && record.panel === panel) mountVisibleControllers(record);
    });
    if (panel.isVisible() !== this.visible) {
      if (this.visible) panel.show();
      else panel.hide();
    } else if (panel.isVisible()) mountVisibleControllers(record);
    if (
      restoreFocus &&
      record.panel === panel &&
      panel.isVisible() &&
      document.activeElement === document.body &&
      element.contains(focused)
    )
      focused.focus({ preventScroll: true });
  },
};
