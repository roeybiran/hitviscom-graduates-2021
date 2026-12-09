/** @type {import('next').NextConfig} */
const nextConfig = {
	output: 'export',
	// Served as static files from Cloudflare Workers, which has no Next.js
	// image optimizer. src/scripts/downloadImages.mjs writes web-sized images.
	images: {
		unoptimized: true,
	},
	reactStrictMode: true,
	compiler: {
		styledComponents: true,
	},
};

export default nextConfig;
