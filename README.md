# sultan-family-heritage

A private, authentication-gated family heritage album. The static application is hosted separately from its private Supabase records. This repository contains only frontend code and a pinned Supabase JavaScript client (v2.121.0, MIT license). It intentionally contains no family member records, private images, passwords, service-role keys, or database exports.

Deployment: GitHub Pages, main branch, repository root. Configure the actual HTTPS Pages URL in Supabase Auth URL Configuration, and configure an email provider before enabling real family signups. An initial administrator must be granted through the private database after verifying their account. The application checks authorization in the database, not solely in the interface.
