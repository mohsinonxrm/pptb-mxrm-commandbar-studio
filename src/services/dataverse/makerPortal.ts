/**
 * Links into the Power Apps maker portal (#211): Power Fx commands are edited in the command
 * designer, which the modern app designer opens (Pages › a table's view › … › Edit command bar).
 * Microsoft documents no direct link to the command designer itself.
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
 * The maker portal page to edit a Power Fx command from: the app's modern app designer, or the
 * environment's apps when the command belongs to no app. The app designer link is the one the
 * maker portal's own Apps › Edit opens (checked live, #211), by `appmoduleid`.
 */
export function commandDesignerUrl(
	environmentId: string,
	appModuleId: string | null,
	connectionUrl?: string,
): string {
	const env = encodeURIComponent(environmentId);
	const host = makerPortalHost(connectionUrl);
	return appModuleId && GUID.test(appModuleId)
		? `https://${host}/e/${env}/s/${DEFAULT_SOLUTION}/app/edit/${appModuleId}`
		: `https://${host}/environments/${env}/apps`;
}
