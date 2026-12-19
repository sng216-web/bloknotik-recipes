import currentHoldList from './rss-holds.json';

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validSlugList(input: unknown): input is string[] {
  return Array.isArray(input) && input.every(slug => typeof slug === 'string' && slugPattern.test(slug));
}

export function selectRssRecipes<T extends { slug: string }>(
  published: readonly T[], policy: unknown = currentHoldList,
): T[] {
  const freeze = !!policy && typeof policy === 'object' && !Array.isArray(policy) &&
    Object.keys(policy).length === 2 && 'mode' in policy && policy.mode === 'freeze' && 'existingSlugs' in policy;
  const slugs = freeze ? (policy as { existingSlugs: unknown }).existingSlugs : policy;
  if (!validSlugList(slugs)) throw new Error('RSS hold list must contain exact recipe slugs');
  const selected = new Set(slugs);
  if (selected.size !== slugs.length) throw new Error('Duplicate RSS hold slug');
  const current = new Set(published.map(recipe => recipe.slug));
  for (const slug of selected) {
    if (!current.has(slug)) throw new Error(`RSS hold is not a published recipe: ${slug}`);
  }
  // Existing feeds continue to work under the previous [] or list format.
  // Freeze is an explicit site policy: new releases stay out of RSS by default.
  return published.filter(recipe => freeze === selected.has(recipe.slug));
}
