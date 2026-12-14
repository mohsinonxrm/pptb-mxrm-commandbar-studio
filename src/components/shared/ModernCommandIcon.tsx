import React, { useMemo } from "react";
import { RibbonButtonIcon } from "@/components/shared/RibbonButtonIcon";
import { modernIconButton } from "@/utils/modernIconButton";

/**
 * A modern command's icon (#369): its icon web resource (an SVG, loaded like a classic button's),
 * else its font icon's name drawn with the matching Fluent glyph (`$clientsvg:Add` → Add), else a
 * generic one. Drawn through RibbonButtonIcon, so the theme and the light/dark surfaces behave as
 * they do for classic buttons.
 */
export function ModernCommandIcon({
	webResource,
	fontIcon,
	size,
	style,
	light,
	onDark,
}: {
	/** The icon's web resource name, without `$webresource:`. */
	webResource?: string;
	fontIcon?: string;
	size: number;
	style?: React.CSSProperties;
	light?: boolean;
	onDark?: boolean;
}) {
	const button = useMemo(() => modernIconButton(webResource, fontIcon), [webResource, fontIcon]);
	return (
		<RibbonButtonIcon button={button} size={size} style={style} light={light} onDark={onDark} />
	);
}
