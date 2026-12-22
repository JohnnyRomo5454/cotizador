import { useSyncExternalStore } from "react";

/** Hash routes, so a reload on any screen works on any static host. */
export type Route =
  | { readonly name: "quotes" }
  | { readonly name: "quote"; readonly id: string }
  | { readonly name: "customers" }
  | { readonly name: "prices" }
  | { readonly name: "import" }
  | { readonly name: "settings" };

export function parseRoute(hash: string): Route {
  const [first, second] = hash.replace(/^#\/?/, "").split("/");
  if (first === "quotes" && second !== undefined && second !== "") return { name: "quote", id: second };
  if (first === "customers") return { name: "customers" };
  if (first === "prices") return { name: second === "import" ? "import" : "prices" };
  if (first === "settings") return { name: "settings" };
  return { name: "quotes" };
}

export function navigate(path: string): void {
  location.hash = path;
}

function subscribe(onChange: () => void): () => void {
  addEventListener("hashchange", onChange);
  return () => {
    removeEventListener("hashchange", onChange);
  };
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => location.hash));
}
