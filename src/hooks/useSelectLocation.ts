import { useRibbonStore } from "@/store/ribbonStore";
import { useSelectionStore } from "@/store/selectionStore";
import { defaultTabId } from "@/utils/defaultTab";
import type { RibbonLocation } from "@/types/ribbon";

/** The locations in the order CBS lists them. */
export const LOCATION_ORDER: RibbonLocation[] = ["HomepageGrid", "Form", "SubGrid", "Application"];

/** Shows another location's command bar, at its default tab (the command designer's Switch too, #303). */
export function useSelectLocation(): (loc: RibbonLocation) => void {
	const setLocation = useSelectionStore((s) => s.setLocation);
	const setTabId = useSelectionStore((s) => s.setTabId);
	const ribbons = useRibbonStore((s) => s.ribbons);
	return (loc) => {
		setLocation(loc);
		const first = defaultTabId(ribbons[loc].tabs);
		if (first) setTabId(first);
	};
}
