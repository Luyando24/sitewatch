import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

// One key map so socket handlers invalidate exactly what a screen reads.
export const qk = {
  sites: ["sites"],
  overview: ["overview"],
  environment: (siteId) => ["environment", siteId],
  predictive: ["predictive"],
  alerts: (filters = {}) => ["alerts", filters],
  floodRisk: ["flood-risk"],
};

const FIVE_MINUTES = 5 * 60 * 1000;

export function useSitesQuery() {
  return useQuery({ queryKey: qk.sites, queryFn: () => api.getSites() });
}

// Socket events keep this fresh while connected; the interval is the safety net
// for missed or dropped events, and the server serves it from its SWR cache.
export function useOverviewQuery() {
  return useQuery({
    queryKey: qk.overview,
    queryFn: () => api.getOverview(),
    refetchInterval: 60 * 1000,
  });
}

export function useEnvironmentQuery(siteId) {
  return useQuery({
    queryKey: qk.environment(siteId),
    queryFn: () => api.getEnvironment(siteId),
    enabled: Boolean(siteId),
    refetchInterval: FIVE_MINUTES,
  });
}

// Deterministic part is cheap; the AI pass is cached server-side per telemetry
// fingerprint, so a longer client staleness never hides a changed report.
export function usePredictiveQuery() {
  const { hasModule } = useAuth();
  return useQuery({
    queryKey: qk.predictive,
    queryFn: () => api.getPredictive(),
    staleTime: 10 * 60 * 1000,
    // The endpoint accepts report readers and field roles; asking without
    // either would only produce a 403.
    enabled: hasModule("reports") || hasModule("power"),
  });
}
