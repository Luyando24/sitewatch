import { useSitesQuery } from "./queries";

// Accessible towers for the signed-in caller. The API already filters by
// organization, so selectors built from this list never offer a tower the
// caller cannot read. Backed by the shared sites query, so every selector on a
// screen costs no extra request.
export default function useScopedSites() {
  const { data, isLoading } = useSitesQuery();
  const sites = data || [];

  return {
    sites,
    loaded: !isLoading,
    siteIds: sites.map((site) => site.id),
    siteOptions: sites.map((site) => ({
      id: site.id,
      label: site.name ? `${site.name} · ${site.id}` : site.id,
    })),
    defaultSite: sites[0]?.id || "",
  };
}
