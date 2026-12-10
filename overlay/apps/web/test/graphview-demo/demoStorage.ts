import {
  DEMO_ENVIRONMENT_ID,
  DEMO_SCENARIO,
  demoGroupsState,
  HUB30_LANE_LINKS,
  HUBS2_LINKS,
} from "./demoStore";

const PREFIX = "graphview-demo:";

// The demo keeps its board apart from the app's saved board even on a shared origin: every key
// it reads or writes is its own.
const storage = Storage.prototype;
const getItem = storage.getItem;
const setItem = storage.setItem;
const removeItem = storage.removeItem;
storage.getItem = function (key) {
  return getItem.call(this, PREFIX + key);
};
storage.setItem = function (key, value) {
  setItem.call(this, PREFIX + key, value);
};
storage.removeItem = function (key) {
  removeItem.call(this, PREFIX + key);
};

if (new URLSearchParams(location.search).has("fresh")) {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX)) removeItem.call(localStorage, key);
  }
}
if (localStorage.getItem("t3code:graph-view:groups") === null) {
  localStorage.setItem("t3code:graph-view:groups", JSON.stringify(demoGroupsState()));
}

/** `?variant=` the link style and hub layout a fresh demo board is laid out with. */
const VARIANTS: Record<string, { readonly linkStyle: string; readonly hubLayout: string }> = {
  "classic-grid": { linkStyle: "classic", hubLayout: "grid" },
  "quiet-grid": { linkStyle: "quiet", hubLayout: "grid" },
  "quiet-orbit": { linkStyle: "quiet", hubLayout: "orbit" },
  "quiet-lattice": { linkStyle: "quiet", hubLayout: "lattice" },
};
const variantName = new URLSearchParams(location.search).get("variant") ?? "";
const variant = VARIANTS[variantName];
if (variant) {
  // A variant is a fresh board laid out its way, not the last variant's board kept in place.
  if (localStorage.getItem("demo-variant") !== variantName) {
    localStorage.removeItem("t3code:graph-view:layout");
    localStorage.setItem("demo-variant", variantName);
  }
  localStorage.setItem("t3code:graph-view:link-style", JSON.stringify(variant.linkStyle));
  localStorage.setItem("t3code:graph-view:hub-layout", JSON.stringify(variant.hubLayout));
}
const directLinks =
  DEMO_SCENARIO === "hub30" ? HUB30_LANE_LINKS : DEMO_SCENARIO === "hubs2" ? HUBS2_LINKS : [];
if (directLinks.length > 0 && localStorage.getItem("t3code:graph-view:edges") === null) {
  const keyOf = (id: string) => `${DEMO_ENVIRONMENT_ID}:${id}`;
  localStorage.setItem(
    "t3code:graph-view:edges",
    JSON.stringify(directLinks.map(([a, b]) => [keyOf(a), keyOf(b)])),
  );
}
