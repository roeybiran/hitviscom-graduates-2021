import { AirtableImageAttachment } from 'src/airtable-api/airtableClient';
import placeholderBlurDataUrl from './placeholderBlurDataUrl';
import pickSource from './imageSource';
import prepareImage from './prepareImage';

/**
 * The first displayable attachment in `list` (pass the featured image first,
 * then the other images as fallbacks), or the grey placeholder.
 */
export default async function makeFeaturedImage(
	list: AirtableImageAttachment[],
	label = ''
) {
	const first = list.find((attachment) => pickSource(attachment));
	if (first) {
		return await prepareImage(first);
	}
	console.warn(
		`No displayable image for ${label || 'project'}; using grey placeholder. Attachment types: ${
			list.map((a) => a.type).join(', ') || 'none'
		}`
	);
	return {
		blurDataUrl: placeholderBlurDataUrl,
		width: 1,
		height: 1,
		type: 'image/jpeg',
		url: '/placeholder.jpg',
	};
}
