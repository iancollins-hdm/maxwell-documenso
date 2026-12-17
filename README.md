# Maxwell Power's Documenso

The signing page customers use (esign.maxwellpower.com) is Documenso. This folder
builds it with Maxwell's changes on top of an exact upstream release.

## What is changed

`patches/0001-esign-consent-popup.patch`: before a signer sees the document, a
popup shows the sender's ESIGN Act consumer disclosure (paper copies, withdrawing
consent, what you need) with an "I agree" box and an "I do not agree" button.

- It shows only when IQSign put a consent box on the document for that signer: a
  required checkbox whose `fieldMeta.placeholder` is JSON starting
  `{"esignConsent":` (`src/services/esign/consent-page.ts`,
  `consentPopupPayload()`). The words travel in that JSON, so the patch holds no
  disclosure text. With IQSign's consent switched off, nothing changes.
- "I agree" ticks that same box through Documenso's ordinary sign-field call, so
  the audit log records it (`DOCUMENT_FIELD_INSERTED`, with time, IP and browser),
  and the ticked box is sealed into the PDF beside the printed disclosure.
- "I do not agree" opens Documenso's own Reject dialog.
- The popup cannot be dismissed any other way, and does not return once the box
  is ticked.

`patches/0002-deal-name-in-email-subjects.patch`: the emails Documenso sends
on its own name the document in the subject, so two deals' emails in one inbox
can be told apart (Katie, 2026-12-03: "Waiting for others to complete signing"
was the same for every deal). The document's title is the agreement's name,
which ends in the deal name ("Maxwell Power - Power Purchase Agreement - <deal>").

| Email | Was | Now |
| --- | --- | --- |
| After a signer signs, others still to sign | Waiting for others to complete signing | Waiting for others to complete signing: "<title>" |
| Everyone has signed (signers and owner) | Signing Complete! | Signing Complete: "<title>" |
| Envelope voided or deleted after sending | Document Cancelled | Document Cancelled: "<title>" |
| Owner deleted a document | Document Deleted! | Document Deleted: "<title>" |
| A signer was removed | You have been removed from a document | You have been removed from "<title>" |
| Owner told a signer was removed by an admin | A recipient has been removed from your document | A recipient has been removed from "<title>" |

The invitation and reminders already carry the subject IQSign sends, and the
signed, rejected, cancelled and expired notices already named the document. The
build's `npm run translate` extracts the new strings into the English catalogue;
other languages fall back to English, which Maxwell does not use anyway.

`patches/0003-source-code-link.patch`: a small "Open-source notices" link at the
foot of every recipient page (signing included), opening
`/articles/open-source` on the signing site. That page says in plain words that
the service is built on Documenso under the AGPL-3.0 and links to the public copy
of this folder (https://github.com/iancollins-hdm/maxwell-documenso), to upstream
and to the licence. That is how the AGPL's section 13 offer reaches the people
who sign. (Until 2026-12-16 the link read "Source code" and went straight to
GitHub; Ian found that out of place on a consumer signing page.) Keep the link on
every recipient page, and keep the public copy in step with this folder whenever
a patch is added or changed.

`patches/0004-real-client-ip.patch`: the IP address recorded for a signer is the
one Google's load balancer saw, not one the signer's browser chose. Upstream takes
the first `X-Forwarded-For` entry, which any browser can set (checked on
esign.maxwellpower.com on 2026-12-15: each made-up `X-Forwarded-For` value was
treated as a new address). That address is printed on the signing certificate,
written to every audit-log row, and keys the per-address rate limits, the login
limit included. With `NEXT_PRIVATE_TRUSTED_PROXIES` set, the address is the
right-most `X-Forwarded-For` entry that is not a listed proxy, and the headers a
client can set freely (`X-Real-IP` and the like) are ignored. A setting that is
present but cannot be read, or names nothing, records no address rather than a
chosen one, and logs an error once: the rate limits would then count every request
as one unknown address. Unset, upstream's behaviour is unchanged, with a warning in
the log. Its tests are in the patch (`packages/lib/universal/get-ip-address.test.ts`).

`patches/0005-no-signing-card-sharing.patch`: nobody can share a signing card. Upstream
shows a "Share" button on the page a signer sees after signing (and "Share Signing Card"
in the document menus), which makes a public `/share/<slug>` link and offers to post it
on X; that link's preview image is the signer's name and handwritten signature. Calvin,
2026-12-15: we do not want customers doing that. The patch removes the three buttons,
makes the server refuse every request to create a share link (a signer's token or a
signed-in user), and answers 404 for every `/share/<slug>` page and preview image that
is not a certificate QR link (`qr_…`, kept), so links made before this build show
nothing either. The share-link rows stay in the database, unused.

## Settings on Cloud Run

Service `documenso`, project `maxwell-esign`, beside the usual Documenso settings:

| Setting | Value | Why |
| --- | --- | --- |
| `NEXT_PRIVATE_TRUSTED_PROXIES` | `136.81.144.47,35.191.0.0/16,130.211.0.0/22` | The load balancer's address (static address `esign-ip`, forwarding rules `esign-https-fr` and `esign-http-fr`) and the ranges Google's front ends connect from. Read by patch 0004. If the load balancer's address changes, change this with it, or every signer is recorded as the load balancer. |
| `NEXT_PRIVATE_SIGNING_TIMESTAMP_AUTHORITY` | `http://timestamp.digicert.com,http://ts.ssl.com` | Upstream's own setting. Each sealed PDF then carries an RFC 3161 timestamp from one of these services, long-term-validation data and an archival document timestamp (PAdES B-LTA), which proves from outside Maxwell when it was sealed. One service is picked at random per attempt and a failed seal is retried three times, so two services means one being down does not stop sealing. Unset, a sealed PDF carries only Maxwell's own clock. |

To check the address handling after a deploy, read `x-ratelimit-remaining` on
`https://esign.maxwellpower.com/api/v1/documents` (it counts requests per address
per minute):

1. From one network, send requests with no `X-Forwarded-For`, with made-up ones
   (`-H "X-Forwarded-For: 203.0.113.7"`, then `203.0.113.8`), and with two header
   lines at once. Every request should count down the same counter.
2. At the same time, from a second network (another machine, Cloud Shell, a Cloud
   Run job), send a request. It must start its own counter. If it continues the
   first network's counter, every client is being recorded as one address (a proxy
   missing from the setting): fix the setting before anyone signs.
3. The next audit-log row (Documenso's document history) should show the signer's
   own address, never 136.81.144.47 or a 35.191.x.x / 130.211.x.x address.

## Building

    docker build -t documenso-maxwell documenso/

The result runs exactly like `documenso/documenso:v2.21.1`. To move to a new
Documenso release, change `DOCUMENSO_VERSION`, rebuild, and fix the patch if it
no longer applies.

Before installing dependencies, the build checks the exact versions in the
upstream npm lockfile against publication dates from the npm registry. Every
registry version must be at least seven days old. Missing publication dates
and dependencies from outside the npm registry stop the build.

## Licence

Documenso is AGPL-3.0. A modified copy that the public uses over a network must
offer them its source (section 13). The source is upstream at the version named
in the Dockerfile plus the patches here, so this folder (or a public copy of it)
must be reachable from the signing page before the modified build goes live.
