/**
 * Links into the Power Apps maker portal (#211): Power Fx commands are edited in the command
 * designer. Microsoft documents no direct link to it, but the maker portal opens it at
 * `…/n/<entity>/a/<app>/l/<location>/command` (checked live, #370); otherwise the modern app
 * designer opens it (Pages › a table's view › … › Edit command bar).
 */

/** Read once per connection: an environment's id never changes. */
const environmentIds = new Map<string, Promise<string | undefined>>();

/**
 * The connection's Power Platform environment id, from RetrieveCurrentOrganization. Undefined when
 * it can't be read; that's tried again next time.
 */
export function fetchEnvironmentId(connection: string): Promise<string | undefined> {
	const cached = environmentIds.get(connection);
	if (cached) return cached;
	const api = (window as Window & typeof globalThis).dataverseAPI;
	if (!api) return Promise.resolve(undefined);
	const read = api
		.queryData(
			"RetrieveCurrentOrganization(AccessType=Microsoft.Dynamics.CRM.EndpointAccessType'Default')",
		)
		.then((r) => {
			const detail = (r as { Detail?: { EnvironmentId?: unknown } }).Detail;
			const id = typeof detail?.EnvironmentId === "string" ? detail.EnvironmentId : undefined;
			if (!id) environmentIds.delete(connection);
			return id;
		})
		.catch(() => {
			environmentIds.delete(connection);
			return undefined;
		});
	environmentIds.set(connection, read);
	return read;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The maker portal's id for the Default solution, in its app designer links. */
const DEFAULT_SOLUTION = "00000001-0000-0000-0001-00000000009b";

/**
 * The maker portal for the connection's cloud (#211 review): Microsoft's sovereign clouds have
 * their own. Only the commercial one was checked live.
 */
export function makerPortalHost(connectionUrl = ""): string {
	let host = "";
	try {
		host = new URL(connectionUrl).hostname.toLowerCase();
	} catch {
		// Not a URL: the commercial portal.
	}
	if (host.endsWith(".crm9.dynamics.com")) return "make.gov.powerapps.us";
	if (host.endsWith(".crm.microsoftdynamics.us")) return "make.high.powerapps.us";
	if (host.endsWith(".crm.appsplatform.us")) return "make.apps.appsplatform.us";
	if (host.endsWith(".crm.dynamics.cn")) return "make.powerapps.cn";
	return "make.powerapps.com";
}

/**
 * The command designer's locations, by `appaction.location` (#370): the main form, main grid,
 * sub-grid and associated grid. It has none for the global header or a dashboard.
 */
const DESIGNER_LOCATIONS = new Set([0, 1, 2, 3]);

/** Where a command is: its entity, for a command of one entity, and its `appaction.location`. */
export interface CommandPlace {
	entity?: string;
	location?: number;
}

/**
 * Whether the command designer opens straight on a command (#370): it needs one entity, one app
 * and a location it has.
 */
export function opensInCommandDesigner(appModuleId: string | null, place?: CommandPlace): boolean {
	return (
		!!appModuleId &&
		GUID.test(appModuleId) &&
		!!place?.entity &&
		/^[a-z0-9_]+$/i.test(place.entity) &&
		place.location !== undefined &&
		DESIGNER_LOCATIONS.has(place.location)
	);
}

/**
 * The maker portal page to edit a Power Fx command from: the command designer on its entity, app
 * and location (#370); else the app's modern app designer, or the environment's apps when the
 * command belongs to no app. The app designer link is the one the maker portal's own Apps › Edit
 * opens (checked live, #211), by `appmoduleid`.
 */
export function commandDesignerUrl(
	environmentId: string,
	appModuleId: string | null,
	connectionUrl?: string,
	place?: CommandPlace,
): string {
	const env = encodeURIComponent(environmentId);
	const host = makerPortalHost(connectionUrl);
	if (opensInCommandDesigner(appModuleId, place))
		return `https://${host}/e/${env}/s/${DEFAULT_SOLUTION}/n/${place!.entity!.toLowerCase()}/a/${appModuleId}/l/${place!.location}/command`;
	return appModuleId && GUID.test(appModuleId)
		? `https://${host}/e/${env}/s/${DEFAULT_SOLUTION}/app/edit/${appModuleId}`
		: `https://${host}/environments/${env}/apps`;
}
