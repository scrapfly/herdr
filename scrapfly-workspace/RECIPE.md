# Scrapfly workspace

A Herdr layout for web scraping with coding agents: spaces and agents on the left, your terminals in the middle, and the Scrapfly panel on the right, with a button to hide it.

![Scrapfly workspace](preview.png)

## What you see

Night-blue Scrapfly colors by night and white with Scrapfly blue by day, following the system, in IBM Plex, with square corners and 1px dashed lines. Only the frames around terminals are solid. The dividers are invisible until you hover them, then turn `accent`. Left to right:

- **Sidebar (240px, 40 to 480):** spaces on top, grouped by machine when there is more than one, and agents below, with pinned ones on top and the rest grouped into blocked, working, done and idle.
- **Work area (at least 320px):** a 30px tab bar with the Scrapfly button at its right end, over the active tab. Panes have a 6px gap, square corners and a 1px border, `accent` on the focused one. A files and changes panel (320px, 260 to 640) sits on its right and starts hidden.
- **Scrapfly (380px, 300 to 640):** a 100px pixel banner over the Scrapfly panel with Scrape, Crawls, Browsers and the credits strip.

## How it behaves

- **Spaces:** click to open, double-click to rename, drag to reorder, right-click for a color and Herdr's own menu, `+` for a new space. A machine that isn't connected shows its state, and hovering it shows why. When it needs a login, clicking it copies the command.
- **Folders:** make one with the folder button, or by right-clicking a space. Drag spaces and folders to sort them, into a folder or out of it, on the same machine. Click a folder to open or close it, double-click to rename it, right-click for its color, one of 12 icons, a folder inside it, or delete. Deleting asks first and closes nothing: the spaces move out. A closed folder shows how many spaces it holds and whether one of them is blocked, working or done.
- **Shared folders:** folders and space colors are saved under the same keys as mods that already use `space.folders` and `space.colors`, so both show the same ones. If two windows save at the same moment, the last one wins.
- **Agents:** each row shows the time in its current state. Click to go to its pane. Pin one to keep it on top, in every Herdr window.
- **Settings:** the gear in the Scrapfly panel changes the banner, the accent color, the row height and more. The accent and compact rows also apply to the three lists.
- **Tabs:** click to select, double-click to rename, drag to reorder.
- The three lists cover the main actions. Search and collapsing the sidebar are only in Herdr's own mods. So is the rest of this: helper agents that run without a pane aren't listed here, even when one is blocked, spaces don't each remember their own Files or Changes panel, the mouse wheel over the tab bar doesn't switch tabs, and there's no Connect action for a machine that was rebuilt. To use Herdr's versions, change `scrapfly-spaces`, `scrapfly-agents` or `scrapfly-tabs` in the layout to `spaces`, `agents` or `tabs`.
- Drag a divider to resize a region within its limits.
- The Scrapfly button shows and hides the docked panel. It stays in the top bar while the panel is hidden.
- The Scrapfly panel behaves as in its own recipe. Docked, it has no Close button and doesn't drag. Herdr's move-to-pane keys (`pane.go`) enter it and the Scrapfly button, Tab and Shift+Tab move through its controls, Enter or Space activates one, and Esc hands the keyboard back.

## Built from

- `layouts/scrapfly.json`: a `row` with the column `sidebar` (`scrapfly-spaces`, `scrapfly-agents`), the column `work` (`scrapfly-tabs`, then a row of the active tab and the hidden `panel` stack), and the block `scrapfly`. The tab bar shares a 30px row with the block `scrapfly-button`. Both Scrapfly blocks get `{"brand": true}`, the button also `{"button": true}`.
- `themes/scrapfly-day.json` and `themes/scrapfly-night.json`: the colors.
- `mods/scrapfly-spaces/`, `mods/scrapfly-agents/`, `mods/scrapfly-tabs/`: the lists and the tab bar. In each, `main.js` is the view and `model.js` the naming and grouping rules. In `scrapfly-spaces`, `tree.js` reads the saved folders, `edits.js` holds every change to them, `store.js` saves them, `overlay.js` draws the menus and dialogs, and `icons/` holds the folder icons.
- Herdr's own mods: `files` and `changes`, both with `{"bare": true}`. The full space menu, the box that renames a space, and some icons are Herdr's too.
- `mods/scrapfly/`: the same files as the `scrapfly-panel` folder of this repo, including `focus.js` for keyboard use. It runs the `scrapfly` CLI and `hc send`.

## Watch out

- Copy `themes/scrapfly-day.json` and `themes/scrapfly-night.json` into the `themes/` folder of your Herdr home. Herdr's own add steps only mention `layouts/` and `mods/`.
- Needs the Scrapfly CLI on `PATH`, logged in with `scrapfly auth login`. Without it the panel shows the command to run.
- The fixed regions need about 940px at their default sizes.
- If you already have `mods/scrapfly` from `scrapfly-panel`, replace it with this folder's copy. An older copy has no button and would draw the whole panel in the button's place.

## Done when

- `herdr-app check` passes for `mods/scrapfly`, `mods/scrapfly-spaces`, `mods/scrapfly-agents` and `mods/scrapfly-tabs`.
- A folder made in the spaces list is still there after switching layouts and back, and deleting it leaves its spaces open.
- After `layout.switch {"name": "scrapfly"}` the three regions show with no errors in `herdr-app status`.
- The Scrapfly panel shows your credits.
- Switching back to your own layout leaves it unchanged.
