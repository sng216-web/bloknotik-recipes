import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repo = 'sng216-web/bloknotik-recipes';
// Historical approval is immutable and retains its original, retired verification key.
// The current repository variable authorizes only approvals added after this migration.
const legacyReceiptPath = '.release/sup-pyure-iz-batata.json';
const legacyReceiptSha256 = 'd29c7a2cf8c353f2f9bf4922590b8d89c3a6ac119d60b2d641b77f87474ddfef';
const correctionDir = '.release-media-corrections/';
const archiveDir = '.release-originals/';
const copyDir = '.release-copy-corrections/';
const correctionSlugs = new Set(['limonnyy-keks-na-smetane','grecheskiy-salat-s-fetoy-i-maslinami']);
const legacyPublicKey64 = 'MCowBQYDK2VwAyEA/jpDIjxVsfRuefgKH3aKrdth0D++SkEPSFaSt9ny2EI=';
const digest = /^[a-f0-9]{64}$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const rev = /^[a-f0-9]{40}$/;
const imagePattern = /^public\/images\/[a-f0-9]{64}\.(webp|png|jpg|jpeg|avif)$/;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const die = (message) => { throw new Error(message); };
const keys = (value, wanted) => value && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).sort().join(',') === wanted;
const canonical = (value) => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
};
export const signedBytes = (approval) => Buffer.from(canonical(approval));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, maxBuffer: 8 * 1024 * 1024 });
function tree(cwd, commit) {
  const result = new Map();
  for (const entry of git(cwd, 'ls-tree', '-r', '-z', commit).toString('utf8').split('\0')) {
    if (!entry) continue;
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t([a-zA-Z0-9._/\[\]-]+)$/.exec(entry);
    if (!match || result.has(match[3])) die('Unsafe tracked tree entry');
    result.set(match[3], { mode: match[1], oid: match[2] });
  }
  return result;
}
const blob = (cwd, entry) => git(cwd, 'cat-file', 'blob', entry.oid);
const same = (a, b) => a && b && a.oid === b.oid && a.mode === b.mode;
const requireBlob = (cwd, tracked, pathname, hash) => {
  const entry = tracked.get(pathname);
  if (!entry || entry.mode !== '100644') die('Missing approved file: ' + pathname);
  const bytes = blob(cwd, entry);
  if (sha(bytes) !== hash) die('Approved bytes differ: ' + pathname);
  return bytes;
};
export function checkRelease({ cwd, base, current, key64, previous }) {
  if (!rev.test(base ?? '') || !rev.test(current ?? '') ||
      !/^[A-Za-z0-9+/]{59}=$/.test(key64 ?? '')) die('Release policy not configured');
  const key = createPublicKey({ key: Buffer.from(key64, 'base64'), type: 'spki', format: 'der' });
  if (key.asymmetricKeyType !== 'ed25519' || key.export({ type: 'spki', format: 'der' }).toString('base64') !== key64) die('Invalid auditor key');
  const legacyKey = createPublicKey({ key: Buffer.from(legacyPublicKey64, 'base64'), type: 'spki', format: 'der' });
  if (key.equals(legacyKey)) die('New independent auditor key required');
  git(cwd, 'merge-base', '--is-ancestor', base, current);
  if (git(cwd, 'rev-parse', 'HEAD').toString('utf8').trim() !== current ||
      git(cwd, 'status', '--porcelain', '--untracked-files=all').length) die('Checkout differs from release candidate');
  const before = tree(cwd, base);
  const after = tree(cwd, current);
  if (!rev.test(previous ?? '')) die('Previous published history is unknown');
  git(cwd, 'merge-base', '--is-ancestor', previous, current);
  for (const [file, entry] of tree(cwd, previous)) {
    if ((file.startsWith('.release/') || file.startsWith(correctionDir) || file.startsWith(archiveDir) || file.startsWith(copyDir)) && !before.has(file) && !same(entry, after.get(file))) die('Prior release receipt is immutable');
  }
  for (const [file, entry] of before) {
    if (file.startsWith('.release/') && file !== '.release/.gitkeep' && file !== legacyReceiptPath) die('Baseline must not absorb new approvals');
    if (!same(entry, after.get(file))) die('Trusted baseline was modified: ' + file);
  }
  requireBlob(cwd, before, legacyReceiptPath, legacyReceiptSha256);
  const allowed = new Set();
  const ids = new Set();
  const digests = new Set();
  for (const [file, entry] of after) {
    if (!file.startsWith('.release/') || file === '.release/.gitkeep') continue;
    const historical = file === legacyReceiptPath;
    if (historical && (!same(before.get(file), entry))) die('Legacy approval changed');
    if (!historical && before.has(file)) die('Unexpected baseline approval');
    const match = /^\.release\/([a-z0-9]+(?:-[a-z0-9]+)*)\.json$/.exec(file);
    if (!match || entry.mode !== '100644') die('Invalid release receipt location');
    const receiptBytes = blob(cwd, entry);
    if (receiptBytes.length > 10 * 1024) die('Oversized release receipt');
    if (historical && sha(receiptBytes) !== legacyReceiptSha256) die('Legacy receipt digest differs');
    const receipt = JSON.parse(receiptBytes.toString('utf8'));
    if (!keys(receipt, 'approval,signature') || !/^[a-f0-9]{128}$/.test(receipt.signature ?? '')) die('Invalid release receipt');
    const a = receipt.approval;
    if (!keys(a, 'articleId,articleSha256,contentDigest,images,repo,revision,slug,type,verdict') ||
        a.type !== 'bloknotik/website-release/1' || a.repo !== repo || a.verdict !== 'APPROVED' ||
        !slugPattern.test(a.slug ?? '') || a.slug !== match[1] ||
        !idPattern.test(a.articleId ?? '') || !Number.isSafeInteger(a.revision) || a.revision < 1 ||
        !digest.test(a.contentDigest ?? '') || !digest.test(a.articleSha256 ?? '') ||
        !Array.isArray(a.images) || a.images.length !== 2 ||
        !verify(null, signedBytes(a), historical ? legacyKey : key, Buffer.from(receipt.signature, 'hex'))) die('Untrusted independent approval');
    if (ids.has(a.articleId) || digests.has(a.contentDigest)) die('Duplicate article or approval digest');
    ids.add(a.articleId); digests.add(a.contentDigest);
    const articlePath = 'src/content/recipes/' + a.slug + '.json';
    if (historical ? !same(before.get(articlePath), after.get(articlePath)) : before.has(articlePath)) die('Baseline article scope differs');
    const correctionPath = correctionDir+a.slug+'.json', archivePath=archiveDir+a.slug+'.json';
    const amended = after.has(correctionPath);
    if (amended && (historical || !correctionSlugs.has(a.slug))) die('Media correction is outside explicit scope');
    const source = JSON.parse(requireBlob(cwd, after, amended?archivePath:articlePath, a.articleSha256).toString('utf8'));
    if (source.id !== a.articleId || source.revision !== a.revision || source.slug !== a.slug || source.status !== 'published' ||
        source.demo !== false || !Array.isArray(source.images) || source.images.length !== 2 ||
        source.editorial?.articleId !== a.articleId || source.editorial?.slug !== a.slug || source.editorial?.revision !== a.revision ||
        source.editorial?.facts?.verification?.status !== 'verified' || sha(signedBytes(source.editorial)) !== a.contentDigest ||
        !source.editorial.content?.introduction?.trim() || !source.editorial.content?.narrative?.some(p => typeof p === 'string' && p.trim()) ||
        !source.editorial.content?.conclusion?.trim()) die('Article identity, content or publication status differs');
    const approvedImages = new Set();
    for (const im of a.images) {
      if (!keys(im, 'path,sha256') || !imagePattern.test(im.path ?? '') || !digest.test(im.sha256 ?? '') ||
          !im.path.includes('/' + im.sha256 + '.') || approvedImages.has(im.path)) die('Invalid image approval');
      requireBlob(cwd, after, im.path, im.sha256);
      approvedImages.add(im.path); allowed.add(im.path);
    }
    const referenced = new Set(source.images.map(im => typeof im.src === 'string' ? 'public' + im.src : ''));
    if (referenced.size !== 2 || [...referenced].some(p => !approvedImages.has(p))) die('Article image references differ');
    if (amended) {
      const correctionEntry = after.get(correctionPath);
      if (correctionEntry.mode !== '100644') die('Invalid media correction mode');
      const raw = blob(cwd, correctionEntry);
      if (raw.length>10*1024) die('Oversized media correction receipt');
      const receipt2=JSON.parse(raw.toString('utf8')), c=receipt2.approval;
      if (!keys(receipt2,'approval,signature') || !/^[a-f0-9]{128}$/.test(receipt2.signature??'') ||
          !keys(c,'articleId,articleSha256,contentDigest,images,previousArticleSha256,previousReceiptSha256,repo,reviewEvidenceSha256,reviewKind,revision,slug,type,verdict') ||
          c.type!=='bloknotik/website-media-correction/1' || c.repo!==repo || c.verdict!=='APPROVED' ||
          c.articleId!==a.articleId || c.slug!==a.slug || c.revision!==a.revision+1 ||
          c.previousReceiptSha256!==sha(receiptBytes) || c.previousArticleSha256!==a.articleSha256 ||
          !digest.test(c.contentDigest??'') || !digest.test(c.articleSha256??'') || !digest.test(c.reviewEvidenceSha256??'') ||
          !['owner_visual_review','independent_visual_review'].includes(c.reviewKind) ||
          !Array.isArray(c.images) || c.images.length!==2 ||
          !verify(null,signedBytes(c),key,Buffer.from(receipt2.signature,'hex'))) die('Untrusted independent media correction');
      if(digests.has(c.contentDigest)) die('Duplicate correction digest');
      digests.add(c.contentDigest);
      const copyPath=copyDir+a.slug+'.json', revisionArchive=archiveDir+a.slug+'-r'+c.revision+'.json', hasCopy=after.has(copyPath);
      if(hasCopy && a.slug!=='limonnyy-keks-na-smetane') die('Copy correction outside explicit owner scope');
      const revised=JSON.parse(requireBlob(cwd,after,hasCopy?revisionArchive:articlePath,c.articleSha256).toString('utf8'));
      const immutable=(r)=>{
        const {revision,approval,images,dates,editorial,...rest}=r;
        const {updated,...fixedDates}=dates;
        const {revision:editorialRevision,media,...fixedEditorial}=editorial;
        return {...rest,dates:fixedDates,editorial:fixedEditorial,checks:approval?.checks};
      };
      if (revised.revision!==c.revision || revised.editorial?.revision!==c.revision ||
          revised.approval?.revision!==c.revision || revised.status!=='published' || revised.demo!==false ||
          canonical(immutable(source))!==canonical(immutable(revised)) ||
          sha(signedBytes(revised.editorial))!==c.contentDigest ||
          !Number.isFinite(Date.parse(revised.dates.updated)) ||
          Date.parse(revised.dates.updated)<Date.parse(source.dates.updated) ||
          Date.parse(revised.approval.approvedAt)>Date.parse(revised.dates.updated) ||
          !Array.isArray(revised.images) || revised.images.length!==2 || !Array.isArray(revised.editorial.media) || revised.editorial.media.length!==2) die('Media correction changed immutable editorial content');
      const newImages=new Set();
      for(const im of c.images){
        if(!keys(im,'path,sha256')||!imagePattern.test(im.path??'')||!digest.test(im.sha256??'')||
           !im.path.includes('/'+im.sha256+'.')||newImages.has(im.path)||approvedImages.has(im.path)) die('Invalid corrected image approval');
        requireBlob(cwd,after,im.path,im.sha256);newImages.add(im.path);allowed.add(im.path);
      }
      const topRef=new Set(revised.images.map(im=>'public'+im.src));
      const editorialRef=new Set(revised.editorial.media.map(im=>'public'+im.src));
      if(topRef.size!==2||editorialRef.size!==2||[...newImages].some(p=>!topRef.has(p)||!editorialRef.has(p))||
         revised.images.filter(im=>im.kind==='cover').length!==1||revised.images.filter(im=>im.kind==='clean').length!==1||
         revised.editorial.media.some(im=>im.rights!=='generated'||im.hasTextOverlay!==(im.kind==='cover'))) die('Corrected image references differ');
      if(hasCopy){
        const copyEntry=after.get(copyPath);
        if(copyEntry.mode!=='100644') die('Invalid copy correction mode');
        const copyRaw=blob(cwd,copyEntry);
        if(copyRaw.length>10*1024) die('Oversized copy correction');
        const receipt3=JSON.parse(copyRaw.toString('utf8')),v=receipt3.approval;
        if(!keys(receipt3,'approval,signature') || !/^[a-f0-9]{128}$/.test(receipt3.signature??'') ||
           !keys(v,'articleId,articleSha256,contentDigest,images,previousArticleSha256,previousReceiptSha256,repo,reviewEvidenceSha256,reviewKind,revision,slug,type,verdict') ||
           v.type!=='bloknotik/website-copy-correction/1' || v.repo!==repo || v.verdict!=='APPROVED' ||
           v.articleId!==c.articleId || v.slug!==c.slug || v.revision!==c.revision+1 ||
           v.previousReceiptSha256!==sha(raw) || v.previousArticleSha256!==c.articleSha256 ||
           !digest.test(v.contentDigest??'') || !digest.test(v.articleSha256??'') || !digest.test(v.reviewEvidenceSha256??'') ||
           v.reviewKind!=='owner_copy_correction' || canonical(v.images)!==canonical(c.images) ||
           !verify(null,signedBytes(v),key,Buffer.from(receipt3.signature,'hex'))) die('Untrusted copy correction');
        if(digests.has(v.contentDigest))die('Duplicate copy correction digest');digests.add(v.contentDigest);
        const finalRecipe=JSON.parse(requireBlob(cwd,after,articlePath,v.articleSha256).toString('utf8'));
        const allowedCopy=structuredClone(revised);
        const beforeText='Не ешь сырую муку или сырое тесто. После контакта с мукой и сырыми яйцами вымой руки, посуду и рабочую поверхность.';
        const afterText='Не ешь сырое тесто. После контакта с мукой и сырыми яйцами вымой руки, посуду и рабочую поверхность.';
        const safety=allowedCopy.editorial.facts.safety.filter(item=>item.value===beforeText);
        if(safety.length!==1)die('Expected exact safety wording missing');
        safety[0].value=afterText;
        const copyComparable=r=>{const {revision,approval,dates,editorial,...rest}=r;const {updated,...fixedDates}=dates;const {revision:editorialRevision,...fixedEditorial}=editorial;return {...rest,dates:fixedDates,editorial:fixedEditorial,checks:approval?.checks}};
        if(finalRecipe.revision!==v.revision||finalRecipe.editorial?.revision!==v.revision||finalRecipe.approval?.revision!==v.revision||
           finalRecipe.status!=='published'||finalRecipe.demo!==false||sha(signedBytes(finalRecipe.editorial))!==v.contentDigest||
           !Number.isFinite(Date.parse(finalRecipe.dates.updated))||Date.parse(finalRecipe.dates.updated)<Date.parse(revised.dates.updated)||
           Date.parse(finalRecipe.approval.approvedAt)>Date.parse(finalRecipe.dates.updated)||
           canonical(copyComparable(allowedCopy))!==canonical(copyComparable(finalRecipe)))die('Copy correction changed content outside owner-approved wording');
        allowed.add(revisionArchive);allowed.add(copyPath);
      }
      allowed.add(archivePath);allowed.add(correctionPath);
    }
    allowed.add(file); allowed.add(articlePath);
  }
  for (const file of after.keys()) {
    if (!before.has(file) && !allowed.has(file)) die('Unapproved additional path: ' + file);
  }
  return { approvedArticles: ids.size };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, base, current, key64, previous] = process.argv.slice(2);
  if (mode === '--rss') {
    if (!digest.test(base ?? '') || sha(readFileSync('dist/rss.xml')) !== base) die('RSS differs from held public feed');
    console.log('RSS bytes match held feed');
  } else if (mode === '--render') {
    checkReleaseRendered(process.cwd(),current);
  } else if (mode === '--tree') {
    console.log(JSON.stringify(checkRelease({ cwd: process.cwd(), base, current, key64, previous })));
  } else die('Missing release verification mode');
}

function checkReleaseRendered(cwd, commit) {
  if (!rev.test(commit ?? '')) die('Missing verified commit');
  const tracked = tree(cwd, commit);
  for (const [name, entry] of tracked) {
    if (!/^\.release\/[a-z0-9-]+\.json$/.test(name)) continue;
    let { approval } = JSON.parse(blob(cwd, entry).toString('utf8'));
    const correction=tracked.get(correctionDir+approval.slug+'.json');
    if(correction) approval=JSON.parse(blob(cwd,correction).toString('utf8')).approval;
    const copy=tracked.get(copyDir+approval.slug+'.json');if(copy) approval=JSON.parse(blob(cwd,copy).toString('utf8')).approval;
    const recipe = JSON.parse(requireBlob(cwd, tracked, 'src/content/recipes/' + approval.slug + '.json', approval.articleSha256));
    const html = readFileSync('dist/recipes/' + approval.slug + '/index.html', 'utf8');
    const schemas = Array.from(html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs), m => JSON.parse(m[1]));
    if (!schemas.some(item => item['@type'] === 'Recipe' && item.name === recipe.title)) die('Rendered recipe mismatch');
    for (const image of approval.images) {
      const relative = image.path.slice('public'.length);
      if (!html.includes(relative) || sha(readFileSync('dist'+relative)) !== image.sha256) die('Rendered image mismatch');
    }
  }
}
