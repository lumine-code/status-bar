const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Status Bar package", function () {
  let statusBar, statusBarService, workspaceElement, mainModule;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);

    const pack = await lumine.packages.activatePackage("status-bar");
    statusBar = workspaceElement.querySelector("status-bar");
    statusBarService = pack.mainModule
      .provideStatusBar()
      .forWindow(lumine.workspace.getMainWindow());
    mainModule = pack.mainModule;
  });

  describe("@activate()", () =>
    it("appends only one status bar", function () {
      assert.equal(workspaceElement.querySelectorAll("status-bar").length, 1);
      lumine.workspace.getActivePane().splitRight();
      assert.equal(workspaceElement.querySelectorAll("status-bar").length, 1);
    }));

  describe("@deactivate()", () =>
    it("removes the status bar view", async () => {
      await lumine.packages.deactivatePackage("status-bar");
      assert.equal(workspaceElement.querySelector("status-bar"), null);
    }));

  it("keeps the default cursor on custom and native status bar tiles", () => {
    globalThis.attachToDOM(workspaceElement);
    const customTile = document.createElement("status-bar-tile");
    customTile.setAttribute("role", "button");
    const nativeTile = document.createElement("button");
    nativeTile.type = "button";
    const tiles = [customTile, nativeTile].map((item) => statusBarService.addRightTile({ item }));
    try {
      assert.equal(getComputedStyle(customTile).cursor, "default");
      assert.equal(getComputedStyle(nativeTile).cursor, "default");
    } finally {
      for (const tile of tiles) tile.destroy();
    }
  });

  describe("isVisible option", function () {
    beforeEach(() => globalThis.attachToDOM(workspaceElement));

    describe("when it is true", function () {
      beforeEach(() => lumine.config.set("status-bar.isVisible", true));

      it("shows status bar", () =>
        assert.ok(isVisible(workspaceElement.querySelector("status-bar").parentNode)));
    });

    describe("when it is false", function () {
      beforeEach(() => lumine.config.set("status-bar.isVisible", false));

      it("hides status bar", () =>
        assert.ok(!isVisible(workspaceElement.querySelector("status-bar").parentNode)));
    });
  });

  describe("when status-bar:toggle is triggered", function () {
    beforeEach(function () {
      globalThis.attachToDOM(workspaceElement);
      return lumine.config.set("status-bar.isVisible", true);
    });

    it("hides or shows the status bar", function () {
      lumine.commands.dispatch(workspaceElement, "status-bar:toggle");
      assert.ok(!isVisible(workspaceElement.querySelector("status-bar").parentNode));
      lumine.commands.dispatch(workspaceElement, "status-bar:toggle");
      assert.ok(isVisible(workspaceElement.querySelector("status-bar").parentNode));
    });

    it("toggles the value of isVisible in config file", function () {
      assert.equal(lumine.config.get("status-bar.isVisible"), true);
      lumine.commands.dispatch(workspaceElement, "status-bar:toggle");
      assert.equal(lumine.config.get("status-bar.isVisible"), false);
      lumine.commands.dispatch(workspaceElement, "status-bar:toggle");
      assert.equal(lumine.config.get("status-bar.isVisible"), true);
    });

    it("has exactly one handler after reactivation", async function () {
      await lumine.packages.deactivatePackage("status-bar");
      await lumine.packages.activatePackage("status-bar");
      lumine.config.set("status-bar.isVisible", true);

      lumine.commands.dispatch(workspaceElement, "status-bar:toggle");

      assert.equal(lumine.config.get("status-bar.isVisible"), false);
    });
  });

  describe("full-width setting", function () {
    let containers;

    beforeEach(async () => {
      containers = lumine.workspace.panelContainers;
      globalThis.attachToDOM(workspaceElement);

      await lumine.workspace.open("sample.js");
    });

    it("expects the setting to be enabled by default", function () {
      assert.ok(lumine.config.get("status-bar.fullWidth"));
      assert.ok(containers.footer.panels.includes(mainModule.statusBarPanel));
    });

    describe("when setting is changed", function () {
      it("fits status bar to editor's width", function () {
        lumine.config.set("status-bar.fullWidth", false);
        assert.ok(containers.bottom.panels.includes(mainModule.statusBarPanel));
        assert.ok(!containers.footer.panels.includes(mainModule.statusBarPanel));
      });

      it("restores the status-bar location when re-enabling setting", function () {
        lumine.config.set("status-bar.fullWidth", true);
        assert.ok(containers.footer.panels.includes(mainModule.statusBarPanel));
        assert.ok(!containers.bottom.panels.includes(mainModule.statusBarPanel));
      });

      it("keeps the status bar hidden when changing its width", function () {
        lumine.config.set("status-bar.isVisible", false);

        lumine.config.set("status-bar.fullWidth", false);
        assert.ok(containers.bottom.panels.includes(mainModule.statusBarPanel));
        assert.equal(mainModule.statusBarPanel.isVisible(), false);

        lumine.config.set("status-bar.fullWidth", true);
        assert.ok(containers.footer.panels.includes(mainModule.statusBarPanel));
        assert.equal(mainModule.statusBarPanel.isVisible(), false);
      });
    });
  });

  describe("the 'status-bar' service", function () {
    it("keeps both panels sized and scrollable when the selection count grows", () => {
      workspaceElement.style.cssText = "position:fixed;inset:0;width:440px;height:340px";
      globalThis.attachToDOM(workspaceElement);
      const label = document.createElement("status-bar-tile");
      label.textContent = "1:2";
      const action = document.createElement("button");
      action.textContent = "Language";
      const left = statusBarService.addLeftTile({ item: label });
      const right = statusBarService.addRightTile({ item: action });
      try {
        const row = statusBar.querySelector(".flexbox-repaint-hack");
        const { leftPanel, rightPanel } = statusBar;
        const expected = action.getBoundingClientRect().right;
        const cell = label.getBoundingClientRect().width;
        assert.ok(cell > 0 && action.offsetWidth > 0);
        assert.ok(getComputedStyle(row).contain.includes("layout"));
        assert.ok(getComputedStyle(row).contain.includes("size"));
        label.style.flex = "none";
        label.style.maxWidth = "none";
        label.firstChild.data = "12345:678 (35:1000) ".repeat(10);
        assert.ok(label.offsetWidth > cell);
        assert.ok(leftPanel.scrollWidth > leftPanel.clientWidth);
        leftPanel.scrollLeft = leftPanel.scrollWidth;
        assert.ok(leftPanel.scrollLeft > 0);
        assert.equal(action.getBoundingClientRect().right, expected);
        assert.ok(rightPanel.clientWidth > 0);
        assert.equal(row.clientWidth, statusBar.clientWidth);
        assert.equal(row.clientHeight, statusBar.clientHeight);
        label.firstChild.data = "1:2";
        assert.equal(leftPanel.scrollLeft, 0);
        assert.equal(label.getBoundingClientRect().width, cell);
      } finally {
        left.destroy();
        right.destroy();
      }
    });

    it("keeps icon hover areas as tall as text and respects inset theme controls", () => {
      globalThis.attachToDOM(workspaceElement);
      const tiles = [];
      const registrations = [];
      for (const layout of ["text", "inline-flex", "inline-grid"]) {
        const item = document.createElement("status-bar-tile");
        if (layout === "text") item.textContent = "Status";
        else {
          item.style.display = layout;
          item.style.alignItems = "center";
          const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          icon.style.cssText = "display:block;width:14px;height:14px";
          item.append(icon);
        }
        tiles.push(item);
        registrations.push(statusBarService.addLeftTile({ item }));
      }
      const previousStyle = statusBar.getAttribute("style");
      try {
        for (const height of [22, 30]) {
          statusBar.style.height = `${height}px`;
          statusBar.style.lineHeight = `${height}px`;
          for (const item of tiles) {
            assert.equal(item.getBoundingClientRect().height, height);
            assert.equal(item.getBoundingClientRect().top, tiles[0].getBoundingClientRect().top);
          }
        }
        for (const item of tiles) {
          item.style.height = "24px";
          item.style.lineHeight = "24px";
          item.style.marginBlock = "3px";
          assert.equal(item.getBoundingClientRect().height, 24);
          assert.equal(item.getBoundingClientRect().top - statusBar.getBoundingClientRect().top, 3);
        }
      } finally {
        for (const registration of registrations) registration.destroy();
        if (previousStyle == null) statusBar.removeAttribute("style");
        else statusBar.setAttribute("style", previousStyle);
      }
    });

    it("allows tiles to be added, removed, and retrieved", () => {
      for (const side of ["Left", "Right"]) {
        const item = document.createElement("div");
        const tile = statusBarService["add" + side + "Tile"]({ item });
        const tiles = () => statusBarService["get" + side + "Tiles"]();
        assert.ok(statusBar.contains(item));
        assert.ok(tiles().includes(tile));
        tile.destroy();
        assert.ok(!statusBar.contains(item));
        assert.ok(!tiles().includes(tile));
      }
    });
  });
});

function isVisible(element) {
  return element.offsetWidth !== 0 || element.offsetHeight !== 0;
}
