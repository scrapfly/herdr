<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/cover-night.svg"><img src=".github/assets/cover-day.svg" alt="Scrapfly for Herdr: web scraping next to your coding agents"></picture></p>

# Scrapfly for Herdr

A Scrapfly panel and a layout for [Herdr](https://herdr.dev), a desktop app for running coding agents side by side.

![The Scrapfly layout: spaces and agents on the left, a terminal in the middle, the Scrapfly panel on the right](scrapfly-workspace/preview.png)

## What you get

| Piece | What it is |
| --- | --- |
| [`scrapfly-panel`](scrapfly-panel/RECIPE.md) | A mod: scrape a URL and send the result to an agent, follow crawls, see and close cloud browser sessions, check your remaining credits, and make it yours with saved scrapes, banner scenes and accent colors. |
| [`scrapfly-workspace`](scrapfly-workspace/RECIPE.md) | A full Scrapfly look: our own spaces list with folders, agents list with pins, and tab bar, with terminals in the middle and the panel on the right. |

## Make it yours

Click the gear in the panel to pick a banner scene, an accent color and the row height, add your team name, write the message sent with each result, and set a low credits warning.

![The layout with the Orbit scene, orange accent, compact rows and saved scrapes](.github/assets/personalized.png)

| Saved scrapes and settings | Folders with colors and icons |
| --- | --- |
| <img src="scrapfly-panel/preview.png" alt="The panel with two saved scrapes, next to its settings page" width="420"> | <img src=".github/assets/folder-menu.png" alt="The folder menu with rename, new folder, colors, icons and delete" width="420"> |

Names, folder icons, terminal text and credits are blurred in the screenshots.

## Set up

1. Install the Scrapfly CLI:

   ```bash
   curl -fsSL https://scrapfly.io/scrapfly-cli/install | sh
   ```

2. Log in:

   ```bash
   scrapfly auth login
   ```

3. Ask your coding agent in Herdr to add the piece you want, and give it the folder URL:

   ```
   Add https://github.com/scrapfly/herdr/tree/main/scrapfly-panel
   ```

   ```
   Add https://github.com/scrapfly/herdr/tree/main/scrapfly-workspace
   ```

   The agent reads the files first and tells you if a mod reaches the network or runs programs. After adding the layout, `ctrl-shift-l` switches back to your own.

   The Scrapfly layout follows your system's light and dark mode, and its button opens or closes the panel. Copy its two theme files into `themes/` along with the layout and its four mods.

## Credits and privacy

- Scrapes and crawls start only when you click, and use your Scrapfly credits. The panel shows the cost afterwards.
- Your settings and saved scrapes stay on your computer, as plain text.
- The panel runs the `scrapfly` CLI on your computer and never reads your API key.
- Crawls started elsewhere have to be added by their ID, because the CLI can't list them.

See the [Scrapfly docs](https://scrapfly.io/docs) for the products.
