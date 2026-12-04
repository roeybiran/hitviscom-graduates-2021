import fs from 'fs';
import path from 'path';
import { AirtableImageAttachment } from 'src/airtable-api/airtableClient';
import hitPlaceholderBlurDataUrl from './placeholderBlurDataUrl';
import pickSource from './imageSource';

type ManifestEntry = {
	src: string;
	width: number | null;
	height: number | null;
	blurDataUrl: string | null;
};

// Written by src/scripts/downloadImages.mjs (npm run download-images).
const MANIFEST_PATH = path.join(process.cwd(), 'public', 'airtable', 'manifest.json');

let manifest: Record<string, ManifestEntry> | undefined;

function getManifest() {
	if (!manifest) {
		try {
			manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
		} catch {
			console.warn(
				'prepareImage: public/airtable/manifest.json not found; using Airtable URLs, which expire after ~2 hours. Run `npm run download-images`.'
			);
			manifest = {};
		}
	}
	return manifest!;
}

export default async function prepareImage(image: AirtableImageAttachment) {
	const local = getManifest()[image.id];
	const remote = pickSource(image);
	return {
		height: local?.height ?? remote?.height ?? image.height,
		width: local?.width ?? remote?.width ?? image.width,
		url: local?.src ?? remote?.url ?? image.url,
		blurDataUrl: local?.blurDataUrl ?? hitPlaceholderBlurDataUrl,
		type: image.type,
	};
}
