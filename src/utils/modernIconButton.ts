import type { RibbonButton } from "@/types/ribbon";

/** The few fields RibbonButtonIcon reads, as a control would carry them. */
export function modernIconButton(webResource?: string, fontIcon?: string): RibbonButton {
	const image = webResource?.trim() ? `$webresource:${webResource.trim()}` : undefined;
	const glyph = fontIcon?.trim().replace(/^\$clientsvg:/i, "");
	return {
		id: "modern-icon",
		label: "",
		kind: "button",
		sequence: 0,
		templateAlias: "",
		commandId: "",
		hidden: false,
		oob: false,
		custom: true,
		managed: false,
		image16: image,
		image32: image,
		// Another directive ($webresource: in a font icon, say) names no glyph.
		icon: glyph && !glyph.startsWith("$") ? glyph : undefined,
	} as RibbonButton;
}
