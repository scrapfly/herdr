import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { notify, setShared, shared } from "herdr";
import { isLow } from "./model.js";

export const WARNED_KEY = "scrapfly.lowWarned";

export function watchCredits(account, level) {
  if (!account) return;
  const low = isLow(account.remaining, level);
  if (low === (shared(WARNED_KEY) === true)) return;
  setShared(WARNED_KEY, low);
  if (low) notify({ title: "Scrapfly credits are low", body: `${account.remaining} credits left`, level: "warning" });
}

export function creditsStrip(t, account, error, level) {
  const low = Boolean(account) && isLow(account.remaining, level);
  const strip = h_flex().id("sf-credits").h(32).flex_none().px(12).gap(8).items_center().border_t(1).border_dashed().border_color(t.border)
    .text_size(11).text_color(low ? t.ansi3 : t.muted);
  if (!account) {
    return strip.child(div().flex_1().min_w(0).truncate().text_color(error ? t.ansi1 : t.dim)
      .child(error ? `Couldn't read credits: ${error}` : "Reading credits…"))
      .when(Boolean(error), (el) => el.tooltip(error));
  }
  const share = account.limit > 0 ? Math.min(1, Math.max(0, account.remaining / account.limit)) : 0;
  return strip.tooltip(`Renews ${account.renewsAt.slice(0, 10)}. ${account.running} of ${account.concurrency} concurrent scrapes in use.`)
    .child(div().flex_1().min_w(0).truncate().child(`${account.plan} · ${account.remaining} of ${account.limit} credits left`))
    .when(Boolean(error), (el) => el.child(h_flex().id("sf-credits-error").max_w(150).min_w(0).tooltip(error)
      .child(div().min_w(0).truncate().text_color(t.ansi1).child(`Not updated: ${error}`))))
    .when(account.extra > 0, (el) => el.child(div().flex_none().text_color(t.ansi3).child(`+${account.extra} extra used`)))
    .child(div().w(60).h(4).flex_none().bg(t.border).overflow_hidden()
      .child(div().h_full().w(Math.round(60 * share)).bg(low ? t.ansi3 : t.accent)));
}
