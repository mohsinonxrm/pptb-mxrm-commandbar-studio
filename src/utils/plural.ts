/**
 * A count with its noun in the right number (#310: no "item(s)"): `plural(1, "item")` is
 * "1 item", `plural(3, "item")` "3 items", `plural(2, "entity", "entities")` "2 entities".
 */
export function plural(n: number, one: string, many = `${one}s`): string {
	return `${n} ${n === 1 ? one : many}`;
}
