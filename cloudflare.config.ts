import { defineConfig } from "cf/config";

// Assets-only Worker. `npm run deploy` runs `npm run build` (with the prebuild image download), then `cf deploy ./out` uploads
// its static output with these settings. Plain `cf deploy` can't find that output.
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
