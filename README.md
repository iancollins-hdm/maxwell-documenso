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

`patches/0003-source-code-link.patch`: a small "Source code" link at the foot of
every recipient page (signing included), pointing to the public copy of this
folder at https://github.com/iancollins-hdm/maxwell-documenso. That is how the
AGPL's section 13 offer reaches the people who sign. Keep that copy in step with
this folder whenever a patch is added or changed.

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
