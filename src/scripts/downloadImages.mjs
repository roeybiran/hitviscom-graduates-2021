// Writes a web-sized WebP of every image attachment in Airtable into
// public/airtable/, and a manifest (public/airtable/manifest.json) that maps
// each attachment id to its local path, pixel size and a base64 blur
// placeholder.
//
// The site is a static export, so images are served exactly as written here:
// stills are capped at MAX_WIDTH, GIFs become animated WebP, and every file is
// kept under MAX_BYTES (Cloudflare Workers serves static files up to 25 MiB).
//
// Attachment ids never change, so an attachment whose WebP and manifest entry
// already exist is reused as is: only new attachments are downloaded, and the
// originals are encoded in memory, never kept. Delete a WebP to re-encode it.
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
const CONCURRENCY = 6;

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

async function download(url) {
	const resp = await fetchWithRetry(url);
	return {
		buffer: Buffer.from(await resp.arrayBuffer()),
		type: resp.headers.get('content-type')?.split(';')[0] ?? 'image/jpeg',
	};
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
	if (WEB_IMAGE.test(attachment.type)) return attachment.url;
	const thumb = attachment.thumbnails?.full ?? attachment.thumbnails?.large;
	return thumb?.url ?? null;
}

async function exists(file) {
	try {
		await fs.access(file);
		return true;
	} catch {
		return false;
	}
}

async function readManifest() {
	try {
		return JSON.parse(await fs.readFile(MANIFEST_PATH, 'utf-8'));
	} catch {
		return {};
	}
}

async function processAttachment(attachment, previous) {
	const fileName = `${attachment.id}.webp`;
	const outPath = path.join(OUT_DIR, fileName);
	if (previous?.src === `/airtable/${fileName}` && (await exists(outPath))) {
		return [attachment.id, previous];
	}

	try {
		await optimize((await download(pickSource(attachment))).buffer, outPath);
	} catch (error) {
		// Some uploads are mislabeled (Photoshop files named .jpg, say). Use the
		// preview Airtable rendered for them instead.
		const thumb = attachment.thumbnails?.full ?? attachment.thumbnails?.large;
		if (!thumb?.url) throw error;
		console.warn(`downloadImages: ${attachment.id} is unreadable (${error.message}); using Airtable's preview.`);
		await optimize((await download(thumb.url)).buffer, outPath);
	}
	const { width, pageHeight, height } = await sharp(outPath).metadata();

	let blurDataUrl = null;
	const smallUrl = attachment.thumbnails?.small?.url;
	if (smallUrl) {
		try {
			const { buffer, type } = await download(smallUrl);
			blurDataUrl = `data:${type};base64,${buffer.toString('base64')}`;
		} catch (error) {
			console.warn(`downloadImages: no blur for ${attachment.id}: ${error.message}`);
		}
	}

	console.log(`downloadImages: wrote ${fileName}`);
	return [
		attachment.id,
		{ src: `/airtable/${fileName}`, width, height: pageHeight ?? height, blurDataUrl },
	];
}

// Writes a WebP no wider than MAX_WIDTH and no larger than MAX_BYTES, keeping
// animation.
async function optimize(input, outPath) {
	const animated = ((await sharp(input).metadata()).pages ?? 1) > 1;
	for (let width = MAX_WIDTH; ; width = Math.round(width * 0.75)) {
		const buffer = await sharp(input, { animated, limitInputPixels: false })
			.rotate()
			.resize({ width, withoutEnlargement: true })
			.webp({ quality: animated ? 70 : 80, effort: 4 })
			.toBuffer();
		if (buffer.length <= MAX_BYTES || width <= 480) {
			await fs.writeFile(outPath, buffer);
			return;
		}
	}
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

await fs.mkdir(OUT_DIR, { recursive: true });
const previousManifest = await readManifest();
const entries = await runPool(attachments, (a) =>
	processAttachment(a, previousManifest[a.id])
);
await fs.writeFile(
	MANIFEST_PATH,
	JSON.stringify(Object.fromEntries(entries), null, '\t')
);

console.log(
	`downloadImages: ${entries.length} images from ${records.length} records in public/airtable/`
);
