# Website-only releases
This proposed cutover retains Astro and GitHub Pages; it adds no service.
A push without a valid independent review cannot reach Pages. Remove the old raw article dispatch
route; a private draft or its media must never appear anywhere in this public repository.
The publisher shall verify the existing trusted review receipt *before* any remote write. This
Pages check is a second, separate barrier, not permission to stage a draft publicly.

Set repository variables once from an independently checked configuration:
- `BLOKNOTIK_AUDITED_BASE`: full site commit containing this verifier and the approved site baseline, with no release receipts.
- `BLOKNOTIK_AUDITOR_PUBLIC_KEY`: base64 Ed25519 SPKI DER public key (never the private key).
- `BLOKNOTIK_HELD_RSS_SHA256`: SHA-256 of exact reader-visible RSS captured during cutover. Synchronize the freeze allowlist with that feed; this snapshot expects zero real feed entries.

The audit principal, never Writer or Publisher, must bind `bloknotik/website-release/1` to the exact
normalized editorial digest, projected published JSON bytes, and two content-addressed image
files, after a trusted QA pass of that revision, source and rights evidence and release eligibility.
Do not hand the signer arbitrary strings from the editor or automate translation of mock verdicts.
A previously accepted receipt and its associated bytes cannot be removed or replaced by an
ordinary push; this launch policy only adds new articles. Updating already published copy or
upgrading this control-plane baseline requires a separately reviewed migration. Re-running the
same signed tree rebuilds the same public content; it is not another article.

Before enabling a writer credential, verify the live repository has no other means to deploy
Pages, restrict workflow edits and environment administration to the owner, and restrict release
writes to the approved publisher path; never give Writer (or reviewer) repository write rights.
GitHub `Contents: write` itself is repository-wide and does not enforce these four files. The
audited base prevents changed files from being built, but cannot undo a public Git write.
No installed secret or production verification is provided by this patch.
