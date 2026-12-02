import { useEffect, useState } from "react";
import { fetchHasEntityDashboard } from "@/services/dataverse/entityService";
import { useSessionStore } from "@/store/sessionStore";

/** Read once per connection and entity: it changes only with a customization. */
const cache = new Map<string, Promise<boolean | undefined>>();

/**
 * Whether the entity has an entity dashboard, for Simulate's Open Dashboards (#337). Undefined
 * until read, when it can't be read, and outside a host (no Dataverse).
 */
export function useEntityDashboard(logicalName: string | undefined): boolean | undefined {
	const connection = useSessionStore((s) => s.connectionUrl);
	const key = `${connection ?? ""}|${logicalName ?? ""}`;
	const [read, setRead] = useState<{ key: string; has: boolean | undefined }>();
	useEffect(() => {
		if (!logicalName || !window.dataverseAPI) return;
		let current = true;
		if (!cache.has(key)) cache.set(key, fetchHasEntityDashboard(logicalName));
		void cache.get(key)!.then((has) => {
			// A failed read is tried again next time.
			if (has === undefined) cache.delete(key);
			if (current) setRead({ key, has });
		});
		return () => {
			current = false;
		};
	}, [key, logicalName]);
	return read?.key === key ? read.has : undefined;
}
