import { useQuery } from "@tanstack/react-query";

import { devSignInBuild } from "@/lib/config";

/** Whether this is the demo, asked once per visit. A production build never
 *  asks: it can't be one. */
export function useDemo() {
  const { data, isLoading } = useQuery({
    queryKey: ["demo"],
    queryFn: async () => {
      const res = await fetch("/api/demo");
      if (!res.ok) throw new Error(`GET /api/demo: ${res.status}`);
      return (await res.json()).demo === true;
    },
    enabled: devSignInBuild(),
    staleTime: Infinity,
  });
  return { demo: data === true, checking: isLoading };
}
