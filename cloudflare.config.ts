import { defineConfig } from "cf/config";

// Assets-only Worker: `next build` writes the static site to ./out, and
// `cf deploy ./out` uploads it with these settings.
export default defineConfig({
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
