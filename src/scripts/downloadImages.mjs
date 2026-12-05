// Downloads every image attachment from Airtable into .airtable-cache/, writes
// a web-sized WebP of each into public/airtable/, and writes a manifest
// (public/airtable/manifest.json) that maps each attachment id to its local
// path and a base64 blur placeholder.
//
// The site is a static export, so images are served exactly as written here:
// stills are capped at MAX_WIDTH, GIFs become animated WebP, and every file is
// kept under MAX_BYTES (Cloudflare Workers serves static files up to 25 MiB).
//
// Airtable attachment URLs expire about 2 hours after they are served, so the
// statically generated pages must not point at them. Run this before
// `next build` (it is wired up as the `prebuild` npm script).

import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const BASE_ID = 'app76v8CXX0JPHUKP';
const TABLE_NAME = 'פרויקטים';
const IMAGE_FIELDS = ['תמונה מייצגת', 'תמונות נוספות']; // featuredImage, images
// Keep in sync with src/lib/imageSource.ts.
const WEB_IMAGE = /^image\/(jpe?g|png|webp|gif|avif)$/;
const EXTENSIONS = {
	'image/jpeg': '.jpg',
	'image/png': '.png',
	'image/webp': '.webp',
	'image/gif': '.gif',
	'image/avif': '.avif',
};
const CONCURRENCY = 6;

const CACHE_DIR = path.join(process.cwd(), '.airtable-cache');
const OUT_DIR = path.join(process.cwd(), 'public', 'airtable');
const MAX_WIDTH = 2400;
const MAX_BYTES = 20 * 1024 * 1024;
const MANIFEST_PATH = path.join(OUT_DIR, 'manifest.json');

const token = process.env.AIRTABLE_PERSONAL_ACCESS_TOKEN;
if (!token) {
	console.error('downloadImages: AIRTABLE_PERSONAL_ACCESS_TOKEN is not set.');
	process.exit(1);
}

async function fetchWithRetry(url, options = {}, attempts = 4) {
	const label = `GET ${String(url).split('?')[0]}`;
	for (let i = 1; ; i++) {
		let resp;
		try {
			resp = await fetch(url, options);
		} catch (error) {
			if (i >= attempts) throw new Error(`${label}: ${error.message}`);
		}
		if (resp?.ok) return resp;
		// 429 = Airtable rate limit; 5xx = transient. Anything else is final.
		if (resp && (i >= attempts || (resp.status !== 429 && resp.status < 500))) {
			throw new Error(`${label}: ${resp.status} ${resp.statusText}`);
		}
		await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
	}
}

async function fetchAllRecords() {
	const records = [];
	let offset;
	do {
		const url = new URL(
			`https://api.airtable.com/v0/${BASE_ID}/${encodeURIComponent(TABLE_NAME)}`
		);
		IMAGE_FIELDS.forEach((f) => url.searchParams.append('fields[]', f));
		if (offset) url.searchParams.set('offset', offset);
		const resp = await fetchWithRetry(url, {
			headers: { Authorization: `Bearer ${token}` },
		});
		const json = await resp.json();
		records.push(...json.records);
		offset = json.offset;
	} while (offset);
	return records;
}

// The original when browsers can show it, else Airtable's rendered thumbnail
// (Airtable renders HEIC, TIFF, PDF and similar as JPEG/PNG).
function pickSource(attachment) {
	if (WEB_IMAGE.test(attachment.type)) {
		return {
			url: attachment.url,
			width: attachment.width,
			height: attachment.height,
			type: attachment.type,
		};
	}
	const thumb = attachment.thumbnails?.full ?? attachment.thumbnails?.large;
	return thumb?.url
		? { url: thumb.url, width: thumb.width, height: thumb.height, type: null }
		: null;
}

async function exists(file) {
	try {
		await fs.access(file);
		return true;
	} catch {
		return false;
	}
}

async function processAttachment(attachment) {
	const source = pickSource(attachment);
	const resp = await fetchWithRetry(source.url);
	const type =
		source.type ?? resp.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg';
	const fileName = `${attachment.id}${EXTENSIONS[type] ?? '.jpg'}`;
	const filePath = path.join(CACHE_DIR, fileName);
	// Attachment ids are immutable, so a file that is already there is current.
	if (!(await exists(filePath))) {
		await fs.writeFile(filePath, Buffer.from(await resp.arrayBuffer()));
	} else {
		await resp.body?.cancel();
	}
	let optimized;
	try {
		optimized = await optimize(filePath, `${attachment.id}.webp`);
	} catch (error) {
		// Some uploads are mislabeled (Photoshop files named .jpg, say). Use the
		// preview Airtable rendered for them instead.
		const thumb = attachment.thumbnails?.full ?? attachment.thumbnails?.large;
		if (!thumb?.url) throw error;
		const thumbPath = path.join(CACHE_DIR, `${attachment.id}.thumbnail`);
		if (!(await exists(thumbPath))) {
			const thumbResp = await fetchWithRetry(thumb.url);
			await fs.writeFile(thumbPath, Buffer.from(await thumbResp.arrayBuffer()));
		}
		console.warn(`downloadImages: ${attachment.id} is unreadable (${error.message}); using Airtable's preview.`);
		optimized = await optimize(thumbPath, `${attachment.id}.webp`);
	}

	let blurDataUrl = null;
	const smallUrl = attachment.thumbnails?.small?.url;
	if (smallUrl) {
		try {
			const resp = await fetchWithRetry(smallUrl);
			const base64 = Buffer.from(await resp.arrayBuffer()).toString('base64');
			const blurType = resp.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg';
			blurDataUrl = `data:${blurType};base64,${base64}`;
		} catch (error) {
			console.warn(`downloadImages: no blur for ${attachment.id}: ${error.message}`);
		}
	}

	return [
		attachment.id,
		{
			src: `/airtable/${optimized.fileName}`,
			width: optimized.width,
			height: optimized.height,
			blurDataUrl,
		},
	];
}

// Writes a WebP no wider than MAX_WIDTH and no larger than MAX_BYTES, keeping
// animation. Returns its file name and pixel size.
async function optimize(inputPath, fileName) {
	const outPath = path.join(OUT_DIR, fileName);
	const animated = ((await sharp(inputPath).metadata()).pages ?? 1) > 1;
	let width = MAX_WIDTH;
	if (!(await exists(outPath))) {
		for (;;) {
			const buffer = await sharp(inputPath, { animated, limitInputPixels: false })
				.rotate()
				.resize({ width, withoutEnlargement: true })
				.webp({ quality: animated ? 70 : 80, effort: 4 })
				.toBuffer();
			if (buffer.length <= MAX_BYTES || width <= 480) {
				await fs.writeFile(outPath, buffer);
				break;
			}
			width = Math.round(width * 0.75);
		}
	}
	const { width: w, pageHeight, height } = await sharp(outPath).metadata();
	return { fileName, width: w, height: pageHeight ?? height };
}

async function runPool(items, worker) {
	const results = [];
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
			while (next < items.length) {
				const item = items[next++];
				results.push(await worker(item));
			}
		})
	);
	return results;
}

const records = await fetchAllRecords();
const attachments = records
	.flatMap((r) => IMAGE_FIELDS.flatMap((f) => r.fields[f] ?? []))
	.filter((a) => pickSource(a));

await fs.mkdir(CACHE_DIR, { recursive: true });
await fs.mkdir(OUT_DIR, { recursive: true });
const entries = await runPool(attachments, processAttachment);
await fs.writeFile(
	MANIFEST_PATH,
	JSON.stringify(Object.fromEntries(entries), null, '\t')
);

console.log(
	`downloadImages: ${entries.length} images from ${records.length} records saved to public/airtable/`
);
