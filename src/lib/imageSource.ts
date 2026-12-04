import { AirtableImageAttachment } from 'src/airtable-api/airtableClient';

// Keep in sync with pickSource() in src/scripts/downloadImages.mjs.
const WEB_IMAGE = /^image\/(jpe?g|png|webp|gif|avif)$/;

/**
 * The image to show for an attachment: the original when browsers can display
 * it, otherwise Airtable's rendered thumbnail (Airtable renders HEIC, TIFF,
 * PDF and similar files as JPEG/PNG). Null when there is nothing to show.
 */
export default function pickSource(attachment: AirtableImageAttachment) {
	if (WEB_IMAGE.test(attachment.type)) {
		return {
			url: attachment.url,
			width: attachment.width,
			height: attachment.height,
		};
	}
	const thumb = attachment.thumbnails?.full ?? attachment.thumbnails?.large;
	if (thumb?.url) {
		return { url: thumb.url, width: thumb.width, height: thumb.height };
	}
	return null;
}
