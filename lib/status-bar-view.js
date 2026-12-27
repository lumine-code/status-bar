const { Tile, TileStamps } = require("./tile");

module.exports = class StatusBarView {
  constructor(document = globalThis.document) {
    this.element = document.createElement("status-bar");
    this.element.classList.add("status-bar");

    const flexboxHackElement = document.createElement("div");
    flexboxHackElement.classList.add("flexbox-repaint-hack");
    this.element.appendChild(flexboxHackElement);

    this.leftPanel = document.createElement("div");
    this.leftPanel.classList.add("status-bar-left");
    this.leftPanel.setAttribute("data-scrollbar", "none");
    flexboxHackElement.appendChild(this.leftPanel);
    this.element.leftPanel = this.leftPanel;

    this.rightPanel = document.createElement("div");
    this.rightPanel.classList.add("status-bar-right");
    this.rightPanel.setAttribute("data-scrollbar", "none");
    flexboxHackElement.appendChild(this.rightPanel);
    this.element.rightPanel = this.rightPanel;

    this.leftTiles = [];
    this.rightTiles = [];
    this.destroyed = false;
    this.tileStamps = new TileStamps();

    this.element.getLeftTiles = this.getLeftTiles.bind(this);
    this.element.getRightTiles = this.getRightTiles.bind(this);
    this.element.addLeftTile = this.addLeftTile.bind(this);
    this.element.addRightTile = this.addRightTile.bind(this);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.tileStamps.dispose();
    for (const tile of [...this.leftTiles, ...this.rightTiles]) tile.destroy();
    this.element.remove();
  }

  addLeftTile(options) {
    return this.addTile(this.leftTiles, this.leftPanel, options, true);
  }

  addRightTile(options) {
    return this.addTile(this.rightTiles, this.rightPanel, options, false);
  }

  addTile(tiles, panel, { item, priority }, left) {
    if (this.destroyed) throw new Error("The status bar view has been destroyed.");
    priority ??= ((left ? tiles.at(-1) : tiles[0])?.priority ?? 0) + 1;
    let index = 0;
    while (index < tiles.length) {
      const current = tiles[index].priority;
      if (left ? current > priority : current < priority) break;
      index++;
    }
    const tile = new Tile(item, priority, tiles);
    tiles.splice(index, 0, tile);
    const element = item?.nodeType === 1 && item.ownerDocument ? item : lumine.views.getView(item);
    const stamp = this.tileStamps.add(element);
    if (this.destroyed || tile.destroyed || stamp.disposed) {
      stamp.dispose();
      tile.destroy();
      return tile;
    }
    tile.stamp = stamp;
    // A class callback can synchronously add or retire other tiles. Use the
    // next mounted element in the live collection rather than resolving its
    // model again. The outer insertion will position any still-staged tiles.
    let next = null;
    if (tiles[index] !== tile) index = tiles.indexOf(tile);
    for (let i = index + 1; i < tiles.length; i++) {
      const candidate = tiles[i].stamp?.element;
      if (candidate?.parentNode === panel) {
        next = candidate;
        break;
      }
    }
    panel.insertBefore(element, next);
    return tile;
  }

  getLeftTiles() {
    return this.leftTiles;
  }

  getRightTiles() {
    return this.rightTiles;
  }
};
