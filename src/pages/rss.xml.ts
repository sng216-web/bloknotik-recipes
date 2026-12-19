import { publishedRecipes } from '../lib/catalog.js';
import { selectRssRecipes } from '../lib/rss-selection.js';
import { rssXml } from '../lib/seo.js';
export function GET() {
  return new Response(rssXml(selectRssRecipes(publishedRecipes())), { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
