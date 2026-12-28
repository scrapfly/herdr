import { setShared, shared } from "herdr";

export const saved = () => ({
  folders: shared("space.folders"),
  parents: shared("space.folders.parents"),
  styles: shared("space.folders.styles"),
});

export function write(writes) {
  if (!writes) {
    console.log("scrapfly-spaces: change not applied, the target is gone or the saved folders are unreadable");
    return;
  }
  for (const [key, value] of writes) setShared(key, value);
}
