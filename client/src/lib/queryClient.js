import { QueryClient } from "@tanstack/react-query";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { createStore, del, get, set } from "idb-keyval";

// IndexedDB, not localStorage: persisted screen payloads (sites, overview,
// environment series) would blow past the ~5 MB localStorage budget.
export const PERSIST_KEY = "sitewatch360-query-cache";

// Only screen payloads are persisted. Live-only queries (predictive analysis,
// short-lived lookups) always go to the API on mount.
const PERSISTED_ROOTS = new Set(["sites", "overview", "environment", "alerts", "flood-risk"]);

const idbStore = createStore(PERSIST_KEY, "snapshot");

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Socket events carry live updates; a minute of staleness keeps
      // navigation instant without ever showing realtime data as frozen.
      staleTime: 60 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

const storage = {
  getItem: (key) => get(key, idbStore),
  setItem: (key, value) => set(key, value, idbStore),
  removeItem: (key) => del(key, idbStore),
};

const persister = createAsyncStoragePersister({ storage, key: PERSIST_KEY });

export const persistOptions = {
  persister,
  maxAge: 24 * 60 * 60 * 1000,
  dehydrateOptions: {
    shouldDehydrateQuery: (query) =>
      query.state.status === "success" && PERSISTED_ROOTS.has(query.queryKey[0]),
  },
};

// Signing out must not leave one caller's tower data on disk for the next
// person who signs in on the same browser.
export async function clearQueryCache() {
  queryClient.clear();
  try {
    await del(PERSIST_KEY, idbStore);
  } catch {
    // IndexedDB unavailable (private mode) — the in-memory clear still ran.
  }
}
