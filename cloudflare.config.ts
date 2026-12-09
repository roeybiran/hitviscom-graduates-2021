import { defineConfig } from "cf/config";

// Assets-only Worker: `cf build` and `cf deploy` run the build and upload its static
// output with these settings. cf runs `npm run build`, so the prebuild image download runs too.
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
