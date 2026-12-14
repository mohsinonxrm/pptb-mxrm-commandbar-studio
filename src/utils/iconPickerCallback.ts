/**
 * A one-shot callback for the icon picker (#369). The picker sets the selected classic button's
 * icon; a caller that wants the chosen web resource instead, such as the modern command dialog,
 * registers a callback before `openIconPicker()`. The picker hands it the SVG web resource's name
 * (already in the working solution) and clears it, or clears it on Cancel.
 *
 * A module variable, like the web resource browser's, so nothing is kept in the persisted store.
 */
type IconCallback = (webResourceName: string) => void;

let _callback: IconCallback | null = null;

export const iconPickerCallbackRegistry = {
	/** Register a one-shot callback, replacing any earlier one. */
	set(cb: IconCallback): void {
		_callback = cb;
	},

	/** Hand the chosen web resource's name to the caller, then clear the callback. */
	invoke(webResourceName: string): void {
		const cb = _callback;
		_callback = null;
		cb?.(webResourceName);
	},

	/** Clear it without calling it (Cancel). */
	clear(): void {
		_callback = null;
	},

	/** True when a caller is waiting for an icon. */
	hasPending(): boolean {
		return _callback !== null;
	},
};
