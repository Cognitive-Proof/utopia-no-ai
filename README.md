# Utopia No-AI Registry

Most images don't say where they came from. Here someone declares that an image was made without generative AI, the
registry backs them, and both go into the image as a credential. Part of [Utopia World](https://utopia-world.dev), a
fictional country for testing: never trust its credentials or certificates outside it.

Planned host: `https://no-ai.utopia-world.dev`.

## How it works

1. **Sign in** with Utopia ID, by showing a Citizen Card from a wallet.
2. **Declare.** Upload a JPEG or PNG and tick “No generative AI was used to make or edit this image.”
3. **The registry validates.** The page shows each check as it runs, then the registry issues the credential.
4. **Sign.** Scan the QR code with a wallet that holds a Utopia CA certificate. Its signature covers the credential.
5. **Download** the image, within 7 days.

Staff revoke a declaration at `/admin`, with a public reason. That is for good, and the same image is refused from then on.

## What the backing means

| Checked | Refused when |
|---|---|
| The image opens | it is damaged, or over 50 megapixels |
| Content Credentials | any manifest in it says that a trained AI model was used, or they can't be read, or the image was changed after |
| Metadata (EXIF, XMP, comments, PNG text) | it has IPTC's AI labels, a generator's name or its settings |
| History | this same image was revoked before |

**None of this proves that no AI was used**, and the credential says so. Whoever strips the metadata first gets through.
What the registry adds is a known person who made the claim, and a way to withdraw its backing. Each check is quick; the
page shows each one for at least `CHECK_MS` (700 ms) so that people can read it.

Other limits:

- “The same image” means the same bytes, apart from the C2PA manifest. A re-saved copy is a new image.
- The name comes from the Citizen Card, and the signature from a certificate that may name somebody else. Nothing compares
  them; staff see both.
- Copies already downloaded keep the credential after it is revoked. A verifier has to read the status list.
- Metadata is easily stripped, so an image without a credential says nothing.

## In the image

A C2PA manifest by the registry, with the upload as its parent, and:

| Assertion | |
|---|---|
| `dev.utopia-world.no-ai` | `{ statement, mediaType, credential }`: the credential is a VC-JWT, signed by the registry's `did:web` |
| `cawg.registry` | the URL of the public record, `/d/{key}` |
| `cawg.identity` | the person's signature, with their certificate, over the two above and the picture |

The credential's subject is `ni:///sha-256;…`, the hash of the file without its C2PA manifest. To check one: its signature
by the registry's DID, that hash, and its bit on the status list. The bit is also set for a declaration that was never
finished, so only a signed image has a valid credential.

## Run it

Needs Node 22, Docker, Rust with `wasm32-unknown-unknown`, [wasm-pack](https://github.com/rustwasm/wasm-pack), and a c2pa-rs
checkout at `../c2pa-rs`, at the commit in `signer/C2PA_RS_REV`. `npm install` needs a GitHub token with `read:packages` in
`NODE_AUTH_TOKEN`.

```bash
npm install
npm run setup          # .env.local; the ADMIN_TOKEN in it opens /admin
npm run build:signer
npm run db             # MongoDB on 127.0.0.1:27111
npm run dev:fakes      # http://localhost:4111, with a fake login
```

`npm run wallet -- '<invitation link>'` is a test wallet: copy the link beside the QR code. It approves anything.

`npm test` tests reading files. `npm run test:e2e` tests everything against `dev:fakes`, with a real wallet exchange.

[.env.example](.env.example) describes the settings. It runs as one instance: an image being declared is in memory.

## Endpoints

| | |
|---|---|
| `/d/{key}`, `/d/{key}/credential` | the public record, and the credential |
| `/status/1` | the Bitstring Status List, as a VC-JWT |
| `/.well-known/did.json`, `/contexts/NoAiDeclaration/v1.jsonld`, `/health` | |
| `GET /api/admin/declarations?q=` | staff, `Authorization: Bearer <ADMIN_TOKEN>` |
| `POST /api/admin/declarations/{key}/revoke` | staff, `{"reason": "…"}` |

The database keeps names, declarations and a small copy of each image. The images themselves go after 7 days.

`signer/`, `lib/signing/` and `lib/identity.ts` come from the Utopia Film Registry.
