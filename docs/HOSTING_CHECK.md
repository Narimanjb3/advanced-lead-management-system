# v0.1.0-alpha.1 — hosting and migration baseline

On 2026-12-21 both authoritative servers answered for the apex. The apex and www resolved to the hosting node. HTTPS displayed the default hosting page. DNS does not import SQL or deploy PHP.

Run `node tests/hosting.mjs` from a network permitting DNS queries to the authoritative servers. After deploying, use `node tests/hosting.mjs --require-app` to reject the default page and check the health endpoint. This does not verify login or CRM behavior.

Keep the schema, backups and credentials outside public_html and out of public release assets. Rotate exposed credentials before setup. Only deploy public files after the PHP APIs, role checks, spreadsheet round trips and database restore have passed staging. Verify HTTPS redirects, login and access boundaries before importing real records. Never commit customer data.
