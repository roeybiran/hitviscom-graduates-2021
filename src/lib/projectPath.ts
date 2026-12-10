// Airtable stores each slug percent-encoded. A static page's path can't hold an
// encoded ? or #: Next.js writes it into the file name as-is, but the server
// decodes the request first, so the page is never found. Both are dropped.
const pathSlug = (slug: string) => slug.replace(/%3F|%23/gi, '');

// The [project] route param: the decoded path segment.
export const projectParam = (slug: string) => decodeURIComponent(pathSlug(slug));

// The link to a project's page.
export const projectHref = (slug: string) => '/' + pathSlug(slug);
