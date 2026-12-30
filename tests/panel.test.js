import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { afterEach, beforeEach, mock, test } from "node:test";
import { resultFileName } from "../scrapfly-panel/mods/scrapfly/cli.js";
import { app, callsTo, failure, fakeCli, openPanel, paused, resetApp, settle, success } from "./app.js";

const { shared, setShared } = await import("herdr");

const NOW = Date.UTC(2026, 5, 15, 12);
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_URL = "https://web-scraping.dev/products";
const SECRET_URL = "https://h.com/p?api_key=SECRET#access_token=SECRET2";
const SHOWN_URL = "https://h.com/p?…";
const FIRST_ID = "11111111-2222-3333-4444-555555555555";
const SECOND_ID = "66666666-7777-8888-9999-000000000000";
const URL_FIELD = "https://example.com";
const SCRAPES_KEY = "scrapfly.scrapes";
const CRAWLS_KEY = "scrapfly.crawls";
const PENDING_KEY = "scrapfly.pending";
const LOGGED_OUT = failure({ message: "missing API key" });
const TIMED_OUT = new Error("scrapfly took longer than 160000 ms");

const account = (remaining = 750) => success({
  account: { suspended: false },
  project: { quota_reached: false },
  subscription: {
    plan_name: "TEST",
    period: { end: "2027-01-01 00:00:00" },
    usage: { scrape: { concurrent_limit: 5, concurrent_usage: 1, current: 250, extra: 0, limit: 1000, remaining } },
  },
});
const page = (url = PAGE_URL) => success({
  result: { content: "# Page", content_type: "text/markdown", status_code: 200, success: true, url, duration: 1.2, log_url: "" },
  context: { cost: { total: 6 } },
});
const crawl = (terminal) => success({
  terminal,
  status: { state: { urls_visited: 3, urls_extracted: 2, urls_failed: 1, urls_skipped: 0, urls_to_crawl: 7, api_credit_used: 18, duration: 12 } },
});
const started = (id) => success({ crawler_uuid: id });
const browsers = (...ids) => success({
  sessions: ids.map((id) => ({ session_id: id, start_time: "2026-06-15T11:00:00Z", runtime_ms: 5000, timeout: 900, proxy_pool: "public_pool" })),
});
const agent = (name, address) => ({
  address, space: "local", space_name: "shop", tab_name: "main", status: "idle", focused: false, program: { name },
});

const outputOf = (args) => args[args.indexOf("-o") + 1];
const folder = () => `${app.home}/data/scrapfly`;
const pendingUrls = () => Object.values(shared(PENDING_KEY) ?? {}).map((start) => start.url);
const crawlIds = () => (shared(CRAWLS_KEY) ?? []).map((entry) => entry.id);

async function scrape(panel, url = PAGE_URL) {
  panel.type(URL_FIELD, url);
  panel.submit(URL_FIELD);
  await settle();
}

async function openTab(tab) {
  const panel = await openPanel();
  await panel.click(tab);
  return panel;
}

async function startCrawl(panel, url = PAGE_URL) {
  panel.type(URL_FIELD, url);
  await panel.click("Start");
}

async function cutOffScrape(url = PAGE_URL) {
  const cli = paused();
  app.cli.scrape = cli.reply;
  const panel = await openPanel();
  await scrape(panel, url);
  panel.close();
  return outputOf(callsTo("scrape").at(-1));
}

beforeEach(() => {
  resetApp();
  app.home = mkdtempSync(`${tmpdir()}/scrapfly-`);
  app.exec = fakeCli;
  app.cli = { account: account() };
  app.spaces.push({ id: "local", machine: null });
  app.agents.push(agent("Scout", "a1"), agent("Ranger", "a2"));
  mock.timers.enable({ apis: ["Date"], now: NOW });
});

afterEach(() => {
  mock.timers.reset();
  rmSync(app.home, { recursive: true });
  app.home = "";
});

test("a scrape is on record before the CLI is called and forgotten once it succeeds or fails", async () => {
  const panel = await openPanel();
  for (const [response, shown] of [[page(), "HTTP 200"], [failure({ message: "connection reset" }), "connection reset"]]) {
    let atCall;
    app.cli.scrape = () => {
      atCall = shared(SCRAPES_KEY);
      return response;
    };
    await scrape(panel);
    const file = outputOf(callsTo("scrape").at(-1));
    assert.deepEqual(Object.values(atCall), [{ url: PAGE_URL, startedAt: NOW, file }]);
    assert.ok(panel.text().includes(shown), panel.text());
    assert.deepEqual(shared(SCRAPES_KEY), {});
  }
});

test("a scrape cut off by closing the panel is shown by the next one, first as running, then with its file", async () => {
  const file = await cutOffScrape();
  const next = await openPanel();
  await next.tick();
  assert.match(next.text(), /The scrape of https:\/\/web-scraping\.dev\/products is still running/);
  assert.ok(!next.text().includes(file));

  writeFileSync(file, "# Page");
  await next.tick();
  await next.tick();
  assert.match(next.text(), /finished after the panel closed/);
  assert.ok(next.text().includes(`Saved to ${file}`));
  await next.click("Copy path");
  assert.equal(next.copied(), file);
  assert.equal(callsTo("scrape").length, 1);
});

test("a cut off scrape without a file may have used credits once the 180 seconds are over", async () => {
  await cutOffScrape();
  const next = await openPanel();
  mock.timers.setTime(NOW + 180_000);
  await next.tick();
  assert.match(next.text(), /is still running/);
  mock.timers.setTime(NOW + 180_001);
  await next.tick();
  assert.match(next.text(), /may have used credits\. No result file was saved/);
  assert.doesNotMatch(next.text(), /is still running/);
});

test("a second open panel lists another panel's scrape only after that panel closes", async () => {
  app.cli.scrape = paused().reply;
  const first = await openPanel();
  const second = await openPanel();
  await scrape(first);
  await second.tick();
  assert.doesNotMatch(second.text(), /The scrape of/);
  first.close();
  await second.tick();
  assert.match(second.text(), /The scrape of .* is still running/);
});

test("Dismiss forgets only the scrape it belongs to and keeps its file", async () => {
  const files = [await cutOffScrape("https://example.com/one"), await cutOffScrape("https://example.com/two")];
  for (const file of files) writeFileSync(file, "# Page");
  const next = await openPanel();
  await next.tick();
  await next.tick();
  await next.click("Dismiss", "The scrape of https://example.com/one");
  assert.deepEqual(Object.values(shared(SCRAPES_KEY)).map((record) => record.url), ["https://example.com/two"]);
  assert.doesNotMatch(next.text(), /example\.com\/one/);
  assert.match(next.text(), /The scrape of https:\/\/example\.com\/two finished/);
  assert.equal(readdirSync(folder()).length, 2);
});

test("unreadable scrape records refuse a new scrape and stay as they are until the user clears them", async () => {
  app.cli.scrape = page();
  for (const broken of ["broken", [], { a: null }, { a: { url: PAGE_URL, startedAt: NOW } }]) {
    setShared(SCRAPES_KEY, broken);
    app.calls.length = 0;
    const panel = await openPanel();
    await scrape(panel);
    assert.deepEqual(callsTo("scrape"), [], JSON.stringify(broken));
    assert.deepEqual(shared(SCRAPES_KEY), broken);
    assert.match(panel.text(), /nothing was scraped\. Clear it first/);
    await panel.click("Clear list");
    await scrape(panel);
    assert.equal(callsTo("scrape").length, 1, JSON.stringify(broken));
  }
});

test("a new result deletes the oldest files, but not one a cut off scrape points to or one the panel didn't write", async () => {
  mkdirSync(folder(), { recursive: true });
  const old = Array.from({ length: 23 }, (_, index) => resultFileName("https://example.com/", new Date(NOW - (60 - index) * DAY_MS)));
  const foreign = ["notes.md", "example.com-20200101-120000.txt"];
  for (const name of [...old, ...foreign]) writeFileSync(`${folder()}/${name}`, "# Page");
  setShared(SCRAPES_KEY, { left: { url: "https://example.com/", startedAt: NOW - 60 * DAY_MS, file: `${folder()}/${old[0]}` } });
  app.cli.scrape = (args) => {
    writeFileSync(outputOf(args), "# Page");
    return page();
  };
  const panel = await openPanel();
  await scrape(panel);
  const newest = outputOf(callsTo("scrape")[0]).split("/").at(-1);
  assert.deepEqual(readdirSync(folder()).sort(), [old[0], ...old.slice(4), newest, ...foreign].sort());
});

test("the secrets in a scraped address reach the CLI, but no record and no agent", async () => {
  let atCall;
  app.cli.scrape = () => {
    atCall = shared(SCRAPES_KEY);
    return page(SECRET_URL);
  };
  app.cli.send = success({});
  const panel = await openPanel();
  await scrape(panel, SECRET_URL);
  assert.equal(callsTo("scrape")[0][1], SECRET_URL);
  assert.equal(Object.values(atCall)[0].url, SHOWN_URL);
  await panel.click("Send to agent");
  await panel.click("Scout shop / main idle");

  const file = await cutOffScrape(SECRET_URL);
  writeFileSync(file, "# Page");
  const next = await openPanel();
  await next.tick();
  await next.tick();
  assert.ok(next.text().includes(`The scrape of ${SHOWN_URL} finished`));
  assert.doesNotMatch(next.text(), /SECRET/);
  await next.click("Send to agent");
  await next.click("Scout shop / main idle");

  const messages = callsTo("send").map((args) => args[2]);
  assert.equal(messages.length, 2);
  for (const message of messages) assert.ok(message.includes(`Scrapfly scraped ${SHOWN_URL}`), message);
  assert.ok(messages[1].includes(file));
  assert.doesNotMatch([...messages, ...app.data.values()].join("\n"), /SECRET/);
});

test("the secrets in a crawled address reach the CLI, but no list, row or agent", async () => {
  let atCall;
  app.cli["crawl start"] = () => {
    atCall = pendingUrls();
    return started(FIRST_ID);
  };
  app.cli["crawl status"] = crawl("done");
  app.cli.send = success({});
  const panel = await openTab("Crawls");
  await startCrawl(panel, SECRET_URL);
  assert.equal(callsTo("crawl start")[0][2], SECRET_URL);
  assert.deepEqual(atCall, [SHOWN_URL]);
  assert.deepEqual(shared(CRAWLS_KEY).map((entry) => entry.url), [SHOWN_URL]);
  assert.ok(panel.text().includes(SHOWN_URL));
  assert.doesNotMatch(panel.text(), /SECRET/);

  setShared(CRAWLS_KEY, [{ id: FIRST_ID, url: SECRET_URL, state: "done", visited: 3, failed: 0, queued: 0, credits: 1 }]);
  assert.ok(panel.text().includes(SHOWN_URL));
  assert.doesNotMatch(panel.text(), /SECRET/);
  await panel.click("Send to agent");
  await panel.click("Scout shop / main idle");
  assert.ok(callsTo("send")[0][2].includes(`Scrapfly crawled ${SHOWN_URL}`));
  assert.doesNotMatch(callsTo("send")[0][2], /SECRET/);
});

test("a crawl the API refuses leaves nothing behind and can be started again", async () => {
  app.cli["crawl start"] = failure({ message: "API Error: invalid config", http_status: 422 });
  const panel = await openTab("Crawls");
  await startCrawl(panel);
  assert.match(panel.text(), /invalid config/);
  assert.doesNotMatch(panel.text(), /may have started/);
  assert.deepEqual(shared(PENDING_KEY), {});
  app.cli["crawl start"] = started(FIRST_ID);
  await panel.click("Start");
  assert.deepEqual(crawlIds(), [FIRST_ID]);
  assert.deepEqual(shared(PENDING_KEY), {});
});

test("a crawl start without a clear answer warns in every panel that it may have started, until it is dismissed", async () => {
  for (const answer of [TIMED_OUT, { code: 0, stdout: "<html>502</html>", stderr: "" }]) {
    app.cli["crawl start"] = answer;
    const panel = await openTab("Crawls");
    await startCrawl(panel);
    const next = await openPanel();
    for (const open of [panel, next]) {
      assert.match(open.text(), /This crawl may have started: https:\/\/web-scraping\.dev\/products\. Check your dashboard/);
    }
    assert.deepEqual(pendingUrls(), [PAGE_URL]);
    await next.click("Dismiss");
    assert.doesNotMatch(next.text(), /may have started/);
    assert.deepEqual(pendingUrls(), []);
  }
});

test("addresses that differ only after the ? can be crawled at once, the same address can't be started twice", async () => {
  const starts = [paused(), paused()];
  let next = 0;
  app.cli["crawl start"] = () => starts[next++].reply();
  const [first, second] = [await openTab("Crawls"), await openTab("Crawls")];
  await startCrawl(first, `${PAGE_URL}?page=1`);
  await startCrawl(second, `${PAGE_URL}?page=1`);
  assert.match(second.text(), /A crawl of https:\/\/web-scraping\.dev\/products\?… is already starting/);
  assert.equal(callsTo("crawl start").length, 1);
  await startCrawl(second, `${PAGE_URL}?page=2`);
  assert.deepEqual(callsTo("crawl start").map((args) => args[2]), [`${PAGE_URL}?page=1`, `${PAGE_URL}?page=2`]);
  starts[0].answer(started(FIRST_ID));
  starts[1].answer(started(SECOND_ID));
  await settle();
  assert.deepEqual(crawlIds().sort(), [FIRST_ID, SECOND_ID]);
  assert.deepEqual(pendingUrls(), []);
});

test("a crawl still starting when the app restarted blocks the same page, whatever comes after the ?", async () => {
  setShared(PENDING_KEY, { before: { url: `${PAGE_URL}?…`, startedAt: NOW - 1000 } });
  app.cli["crawl start"] = started(FIRST_ID);
  const panel = await openTab("Crawls");
  await startCrawl(panel, `${PAGE_URL}?page=2`);
  assert.match(panel.text(), /is already starting/);
  assert.deepEqual(callsTo("crawl start"), []);
});

async function runningCrawl() {
  setShared(CRAWLS_KEY, [{ id: FIRST_ID, url: PAGE_URL, state: "running" }]);
  app.cli["crawl status"] = failure({ message: "status is unavailable" });
  app.cli["crawl cancel"] = success({});
  return openTab("Crawls (1 running)");
}

test("Cancel and Remove on a running crawl each need their own confirmation", async () => {
  const panel = await runningCrawl();
  await panel.click("Cancel");
  assert.ok(panel.has("Confirm cancel"));
  await panel.click("Remove");
  assert.ok(panel.has("Confirm remove"));
  assert.ok(!panel.has("Confirm cancel"));
  await panel.click("Cancel");
  assert.ok(!panel.has("Confirm remove"));
  assert.deepEqual(callsTo("crawl cancel"), []);
  assert.deepEqual(crawlIds(), [FIRST_ID]);

  await panel.click("Confirm cancel");
  assert.deepEqual(callsTo("crawl cancel"), [["crawl", "cancel", FIRST_ID]]);
  assert.deepEqual(crawlIds(), [FIRST_ID]);
  await panel.click("Remove");
  await panel.click("Confirm remove");
  assert.deepEqual(crawlIds(), []);
  assert.equal(callsTo("crawl cancel").length, 1);
});

test("a double-click on Cancel or Remove doesn't confirm it, a second press of Enter does", async () => {
  const panel = await runningCrawl();
  await panel.doubleClick("Cancel", "Confirm cancel");
  assert.deepEqual(callsTo("crawl cancel"), []);
  assert.ok(panel.has("Confirm cancel"));
  await panel.doubleClick("Remove", "Confirm remove");
  assert.deepEqual(crawlIds(), [FIRST_ID]);
  assert.ok(panel.has("Confirm remove"));

  await panel.pressEnter("Cancel");
  assert.deepEqual(callsTo("crawl cancel"), []);
  await panel.pressEnter("Confirm cancel");
  assert.equal(callsTo("crawl cancel").length, 1);
  await panel.pressEnter("Remove");
  assert.deepEqual(crawlIds(), [FIRST_ID]);
  await panel.pressEnter("Confirm remove");
  assert.deepEqual(crawlIds(), []);
});

test("a finished crawl is removed with one click", async () => {
  setShared(CRAWLS_KEY, [{ id: FIRST_ID, url: PAGE_URL, state: "done" }, { id: SECOND_ID, url: "https://example.com/", state: "done" }]);
  const panel = await openTab("Crawls");
  await panel.click("Remove", PAGE_URL);
  assert.deepEqual(crawlIds(), [SECOND_ID]);
  assert.ok(!panel.text().includes(PAGE_URL));
});

test("a double-click on Remove takes away one finished crawl, not the one that moves up", async () => {
  setShared(CRAWLS_KEY, [{ id: FIRST_ID, url: PAGE_URL, state: "done" }, { id: SECOND_ID, url: "https://example.com/", state: "done" }]);
  const crawls = await openTab("Crawls");
  await crawls.doubleClick("Remove", "Remove");
  assert.deepEqual(crawlIds(), [SECOND_ID]);
});

test("a double-click on Dismiss takes away one scrape, not the one that moves up", async () => {
  for (const address of ["https://example.com/one", "https://example.com/two"]) writeFileSync(await cutOffScrape(address), "# Page");
  const scrapes = await openPanel();
  await scrapes.tick();
  await scrapes.tick();
  await scrapes.doubleClick("Dismiss", "Dismiss");
  assert.equal(Object.keys(shared(SCRAPES_KEY)).length, 1);
});

test("a cancel that fails says why and keeps the crawl", async () => {
  const panel = await runningCrawl();
  app.cli["crawl cancel"] = failure({ message: "API Error: server error", http_status: 500 });
  await panel.click("Cancel");
  await panel.click("Confirm cancel");
  assert.match(panel.text(), /API Error: server error/);
  assert.deepEqual(shared(CRAWLS_KEY).map(({ id, state }) => [id, state]), [[FIRST_ID, "running"]]);
  assert.ok(panel.has("Cancel"));
});

test("a browser closes only after its own confirmation, and a double-click doesn't count", async () => {
  app.cli["browser list"] = browsers("browser-one", "session-two");
  app.cli["browser close"] = success({ remote_stop: "stopped" });
  const panel = await openTab("Browsers");
  await panel.doubleClick("Close", "Confirm close");
  assert.deepEqual(callsTo("browser close"), []);
  await panel.click("Close", "session-two");
  assert.deepEqual(callsTo("browser close"), []);
  app.cli["browser list"] = browsers("browser-one");
  await panel.click("Confirm close", "session-two");
  assert.deepEqual(callsTo("browser close"), [["browser", "close", "session-two"]]);
  assert.match(panel.text(), /browser-one/);
  assert.doesNotMatch(panel.text(), /session-two/);
});

test("a failed browser refresh keeps the list beside the error, and logging out clears it", async () => {
  app.cli["browser list"] = browsers("browser-one");
  const panel = await openTab("Browsers");
  app.cli["browser list"] = new Error("network is down");
  await panel.click("Refresh");
  assert.match(panel.text(), /network is down/);
  assert.match(panel.text(), /browser-one/);

  app.cli["browser list"] = LOGGED_OUT;
  app.cli.account = LOGGED_OUT;
  await panel.click("Refresh");
  assert.match(panel.text(), /Log in to Scrapfly/);
  app.cli.account = account();
  app.cli["browser list"] = paused().reply;
  await panel.click("Try again");
  assert.doesNotMatch(panel.text(), /Log in to Scrapfly|browser-one/);
});

test("a failed credits refresh keeps the last credits beside the error, and logging out shows how to log in", async () => {
  const panel = await openPanel();
  app.cli.account = new Error("network is down");
  await panel.click("Refresh");
  assert.match(panel.text(), /750 of 1000 credits left/);
  assert.match(panel.text(), /Not updated: network is down/);
  app.cli.account = account(740);
  await panel.click("Refresh");
  assert.match(panel.text(), /740 of 1000 credits left/);
  assert.doesNotMatch(panel.text(), /Not updated/);
  app.cli.account = LOGGED_OUT;
  await panel.click("Refresh");
  assert.match(panel.text(), /Log in to Scrapfly\nRun this command in a terminal\.\nscrapfly auth login/);
  assert.doesNotMatch(panel.text(), /credits left/);
  assert.doesNotMatch(panel.text(), /Couldn't read credits|Reading credits/);
  app.cli.account = new Error("network is down");
  await panel.click("Try again");
  assert.match(panel.text(), /Couldn't read credits: network is down/);
});

test("a failed credits refresh never warns about low credits, not even for a level set after it", async () => {
  setShared("scrapfly.settings", { lowCredits: 800 });
  const panel = await openPanel();
  assert.equal(app.notices.length, 1);
  app.cli.account = new Error("network is down");
  await panel.click("Refresh");
  await panel.click("Settings");
  panel.type("Credits, empty is off", "900");
  panel.submit("Credits, empty is off");
  assert.equal(app.notices.length, 1);
  app.cli.account = account(700);
  await panel.click("Refresh");
  assert.deepEqual(app.notices.map((notice) => notice.body), ["750 credits left", "700 credits left"]);
});

test("a result is sent once to the chosen agent, however often the user clicks", async () => {
  const sending = paused();
  app.cli.scrape = page();
  app.cli.send = sending.reply;
  const panel = await openPanel();
  await scrape(panel);
  await panel.click("Send to agent");
  const ranger = panel.button("Ranger shop / main idle");
  ranger.click();
  ranger.click({ click_count: 2 });
  await settle();
  assert.match(panel.text(), /Sending…/);
  assert.ok(!panel.has("Send to agent"));
  sending.answer(success({}));
  await settle();
  assert.match(panel.text(), /Sent to Ranger/);
  const [message, ...others] = callsTo("send");
  assert.deepEqual(others, []);
  assert.deepEqual([message[1], message[3]], ["a2", "--json"]);
  assert.ok(message[2].includes(`Read the file ${outputOf(callsTo("scrape")[0])}`));
});

test("a message that didn't reach the agent is reported and can be sent again", async () => {
  app.cli.scrape = page();
  const panel = await openPanel();
  await scrape(panel);
  for (const [answer, shown] of [
    [{ code: 1, stdout: "", stderr: "the agent is gone\n" }, /the agent is gone/],
    [new Error("hc took longer than 90000 ms"), /The message may still arrive, so check the agent before sending again/],
    [success({}), /Sent to Scout/],
  ]) {
    app.cli.send = answer;
    await panel.click("Send to agent");
    await panel.click("Scout shop / main idle");
    assert.match(panel.text(), shown);
  }
});

test("a crawl entry that can't be read is skipped and kept while the others are added, updated and removed", async () => {
  const unreadable = [null, { id: "old", state: "paused" }, { id: 7, state: "done" }];
  setShared(CRAWLS_KEY, [unreadable[0], { id: FIRST_ID, url: PAGE_URL, state: "running" }, ...unreadable.slice(1)]);
  app.cli["crawl status"] = crawl("done");
  app.cli["crawl start"] = started(SECOND_ID);
  const panel = await openTab("Crawls");
  assert.match(panel.text(), /3 visited/);
  await startCrawl(panel, "https://example.com/");
  await panel.click("Remove", PAGE_URL);
  assert.deepEqual(shared(CRAWLS_KEY), [{ id: SECOND_ID, url: "https://example.com/", state: "running" }, ...unreadable]);
});

test("the Rows setting shows only when the layout has a workspace list", async () => {
  const block = (mod) => ({ id: mod, type: "block", content: { mod } });
  const root = (...children) => ({ id: "root", type: "row", children: [{ id: "side", type: "column", children }] });
  for (const [layout, shown] of [
    [null, false],
    [root(block("scrapfly"), block("files")), false],
    [root(block("scrapfly"), block("scrapfly-spaces")), true],
    [root(block("scrapfly-agents")), true],
  ]) {
    app.layout = layout;
    const panel = await openPanel();
    await panel.click("Settings");
    assert.match(panel.text(), /Low credits warning/);
    assert.equal(panel.has("Compact"), shown, JSON.stringify(layout));
  }
});
