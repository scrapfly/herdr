# Scrapfly panel

A Scrapfly panel for Herdr. Scrape a URL and send the result to one of your coding agents, follow your crawls, see and close your cloud browser sessions, and always see how many credits are left. It opens as a floating window or sits docked in a layout, and brings a button that any layout can use.

![Scrapfly panel](preview.png)

## What you see

A 520 x 640 floating window, or a docked block that fills its space and works from 380px wide. All colors come from the active theme. Text is 11 to 13px. Top to bottom:

- **Header (40px):** Scrapfly mark, name, your own label if you set one, Refresh, a gear for the settings, and Close when it floats.
- **Tabs:** Scrape, Crawls, Browsers, each with its product icon. The Crawls tab counts running crawls, like `Crawls (2 running)`.
- **Scrape:** URL field with a Scrape button, two switches (Render JavaScript, Unblocker), then the result: final URL, HTTP status, credits, duration, a read-only viewer with the page as markdown, the path of the saved file, and Send to agent, Copy and Open log. Your saved scrapes are listed here too, and so is any scrape that was cut off when the panel closed.
- **Crawls:** URL field, Max pages (10), Max credits (50) and Start; a field to add a crawl by its ID; then one card per crawl with its state, pages visited, failed and queued, credits, why it stopped early, and Copy ID.
- **Browsers:** one row per active session with a short ID, proxy pool, running time and Close.
- **Credits strip (32px):** plan, credits left of the total, and a 60px bar. Hover shows the renewal date and concurrency. If a refresh fails, the last value stays and the error shows beside it. It is hidden while the login or install message shows and no account is loaded.

Every corner is square and every line is 1px dashed; only the keyboard ring is solid. The floating window draws its own border in place of Herdr's frame. With `{"brand": true}` in the block's props, a docked panel has a dashed left edge and a 100px pixel banner on top, day or night with the appearance. The floating window has no banner.

If the CLI is missing or logged out, the panel shows the command that fixes it, with Copy and Try again.

## How it behaves

- **Nothing is scraped or crawled without a click, Enter or Space.** Timers only read status: running crawls every 5 seconds, browsers every 15 seconds while their tab is open, credits every 5 minutes. They pause while the Herdr window is hidden.
- **Scrape:** a spinner counts seconds. The result is saved to `data/scrapfly/` in the Herdr home, and a file is deleted only when it is both older than 7 days and not among the newest 20. A file that a cut off scrape still points to is kept.
- **Interrupted scrapes:** closing the panel does not stop a scrape that already started. The Scrape tab then shows it as still running, as finished (Send to agent, Copy path, Dismiss) once the file is there, or after 180 seconds as possibly having used credits (Dashboard, Dismiss).
- **Send to agent:** opens a list of agents on this computer, focused one first, with name, space, tab and status. Working, done and idle agents can be clicked, each status in its theme color. Blocked agents are dimmed, because they are waiting on a question. The agent gets one line with the file path, or the crawl ID and the command that reads it, and a note to treat the content as data, not instructions.
- **Saved scrapes:** save a URL with its two switches, then run it again with one click, which uses credits like any scrape. It holds 20. A URL with a login in it is refused, and the list hides everything after `?` or `#`.
- **Settings:** banner scene (Spider web, Orbit, Sea, Harbor or Off), accent color, compact rows for the workspace lists, your name or team, a message added when you send a result to an agent, and a low credits level. Compact rows shows only when the layout has a workspace list. The credits strip changes color below that level and you get one notification each time you drop under it.
- **Remembered:** the last tab, the two switches and the crawl limits.
- **Crawls:** a start needs a page limit and a credit limit above 0. The list holds 20 crawls, is shared by every copy of the panel and survives closing it. Running crawls are never dropped from it. Addresses are stored and shown without the values after `?` or `#`, in agent messages too. The CLI still gets the full address.
- **Unreadable entries:** a broken entry in the crawl list or saved scrapes is skipped but kept in storage, and does not count toward the 20. Clear list shows only when the whole list can't be read.
- **Interrupted starts:** closing the panel before a crawl returns its ID leaves "Starting a crawl of ..." in every copy and blocks a second start of the same URL. After an app restart, URLs that differ only after `?` or `#` count as the same. After 160 seconds it becomes "This crawl may have started", with Dashboard and Dismiss.
- **Cancel a crawl, close a browser, or remove a running crawl:** asks for a second click. A double-click does not count as both.
- **Keyboard:** Herdr's move-to-pane keys (`pane.go`) enter a docked panel. Tab and Shift+Tab move through its controls, Enter or Space activates one, and Esc hands the keyboard back.
- **Header drag:** moves the floating window.
- **Button:** with `{"button": true}` in a block's props, the mod draws only the Scrapfly mark and runs no timers or CLI calls. A click shows or hides the panel docked in the layout, or opens and closes the floating window when there is none. To add it to your layout, put this block in a bar:

```json
{ "id": "scrapfly-button", "type": "block", "size": { "px": 40 }, "content": { "mod": "scrapfly", "props": { "button": true } } }
```

## Built from

- `mods/scrapfly/main.js`: the view, the Scrape tab, sending, credits. `tabs.js`: Crawls and Browsers. `settings.js`: the settings page and banner. `saved.js`: saved scrapes. `scrapes.js`: scrapes cut off by closing the panel. `credits.js`: the low credits warning. `focus.js`: keyboard use. `cli.js`: builds commands and checks every response. `model.js`: list rules and what the button does. `scrapfly.svg`: the mark. `scrape.svg`, `crawls.svg`, `browsers.svg`: the tab icons. `gear.svg`: the settings icon. `art/`: the banners. `fonts/`: IBM Plex Sans and Mono with their license.
- `mod.json`: `"place": "none"`, a `window` overlay with key `scrapfly`, and a palette entry that runs `mod.open {name: "scrapfly"}`.
- `herdr`: `agents`, `spaces`, `shared`, `setShared`, `exec`, `props`, `theme`, `settings`, `layout`, `run`, `window`, `appHome`, `closeOverlay`, `checking`.
- `gpui-base`: `Input` for fields, a read-only `Editor` for the viewer.
- Shared keys: `scrapfly.crawls`, `scrapfly.pending`, `scrapfly.scrapes`, `scrapfly.settings`, `scrapfly.saved`, `scrapfly.last` and `scrapfly.lowWarned`. The workspace lists read `scrapfly.settings`.
- **Programs it runs:** `scrapfly` (`account`, `scrape`, `crawl start|status|cancel`, `browser list|close`) and `hc send`. The panel makes no network requests itself and never reads the API key.

## Watch out

- Needs the Scrapfly CLI, tested with v1.3.0, on `PATH` and logged in with `scrapfly auth login`.
- The CLI prints errors as JSON on stderr, with empty stdout and exit code 1.
- `browser close` exits 0 even when it fails. Read `data.remote_stop`.
- For `crawl start`, `--max-pages 0` means the server default and `--max-api-credit 0` means unlimited, so the panel refuses 0 for both.
- The CLI can't list crawls. Crawls started elsewhere have to be added by ID.
- Herdr cancels a view's unfinished work when it closes. Save the start record before calling the CLI, for crawls and scrapes.
- Saved URLs are kept as plain text in the Herdr home, including anything after `?`. Don't save one with a key in it.
- Mods can only write inside the Herdr home.
- Keep the folder name `scrapfly`. If you must rename it, also change the name in `model.js`, the asset paths and the overlay key.
- The overlay size is in both `mod.json` and `main.js`. Change them together.
- Unblocker scrapes have a budget of 60 credits.
- The viewer shows the first 20,000 characters. The saved file has everything.
- Agents on other machines aren't listed, because the saved file is on this computer.

## Done when

- `herdr-app check mods/scrapfly` passes.
- Scraping `https://web-scraping.dev/products` shows HTTP 200, the cost and the page, and the file exists in `data/scrapfly/`.
- `not a url` shows an error and keeps the last result.
- A crawl with 5 max pages ends as done with "reached the page limit" and is still listed after reopening the panel.
- Closing the panel right after Start, then reopening it, shows the crawl as starting and refuses the same URL.
- An open cloud browser session is listed, and Close then Confirm close ends it.
- At 380px wide, no button is cut off.
