import { defineConfig } from "cf/config";

// Assets-only Worker. `npm run deploy` runs `npm run build` (with the prebuild image
// download), then `cf deploy ./out` uploads its static output with these settings.
// Plain `cf deploy` can't find that output. Cloudflare Workers Builds runs this on every push to main, and a
// preview deploy for other branches. Its build settings hold the AIRTABLE_* values (the token as a secret).
export default defineConfig({
	accountId: "6fc42b450e6d95bc9d460a60ef81556a",
	worker: {
		name: "hitviscom-graduates-2021",
		compatibilityDate: "2026-12-01",
		domains: ["hitviscom-graduates-2021.roeybiran.com"],
		assets: {
			notFoundHandling: "404-page",
		},
		observability: {
			enabled: true,
		},
	},
});
