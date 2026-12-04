import { AirtableImageAttachment } from 'src/airtable-api/airtableClient';
import pickSource from './imageSource';
import prepareImage from './prepareImage';

export default async function makeOtherImages(list: AirtableImageAttachment[]) {
	return await Promise.all(list.filter((a) => pickSource(a)).map(prepareImage));
}
