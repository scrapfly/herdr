import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const PANEL = new URL("../scrapfly-panel/mods/scrapfly/", import.meta.url);
const WORKSPACE = new URL("../scrapfly-workspace/mods/scrapfly/", import.meta.url);

const filesIn = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll("//", "/").slice(folder.pathname.length))
    .sort();

test("the panel mod is the same in both folders", () => {
  assert.ok(filesIn(PANEL).includes("main.js"));
  assert.deepEqual(filesIn(WORKSPACE), filesIn(PANEL));
  for (const file of filesIn(PANEL)) {
    assert.ok(readFileSync(new URL(file, PANEL)).equals(readFileSync(new URL(file, WORKSPACE))), `${file} differs`);
  }
});
