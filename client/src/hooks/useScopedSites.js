import { useEffect, useState } from "react";
import { api } from "../lib/api";

// Accessible towers for the signed-in caller. The API already filters by
// organization, so selectors built from this list never offer a tower the
// caller cannot read.
export default function useScopedSites() {
  const [sites, setSites] = useState([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getSites()
      .then((rows) => {
        if (active) setSites(rows || []);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return {
    sites,
    loaded,
    siteIds: sites.map((site) => site.id),
    defaultSite: sites[0]?.id || "",
  };
}
