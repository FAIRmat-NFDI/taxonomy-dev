# IAM: external Keycloak (NOMAD) — NOT AVAILABLE YET

> **Status:** planned, not available yet. The backend currently offers GitHub login only; these notes are kept
> for when the NOMAD Keycloak client (and Helmholtz ID) can be used. The settings below are commented out in
> `backend/core/.env.example`.

FAIRTaxonomy does **not** run its own Keycloak. Email/institutional login reuses the **NOMAD Keycloak**. This folder
holds only the notes for that integration. Core (`backend/core`) talks to Keycloak as a generic OIDC provider with the
id `keycloak`, so every setting is an `OIDC_KEYCLOAK_*` environment variable. No code change is needed.

## 1. Ask the NOMAD Keycloak administrators for a client

The client must be **confidential**. NOMAD's own `nomad_public` client is public, so it cannot be reused.

| Setting | Value |
| --- | --- |
| Realm | `fairdi_nomad_prod` (production) — or the test realm they give you |
| Client ID | e.g. `fairtaxonomy` |
| Client authentication | **on** (confidential, client secret) |
| Standard flow | **on** |
| Valid redirect URIs | `<PUBLIC_URL>/auth/keycloak/callback` (one per deployment, plus `http://localhost:4000/auth/keycloak/callback` for development) |
| PKCE | `S256` |
| Direct access grants | **off**, unless the email + password form in the app should be used (then `PASSWORD_PROVIDER=keycloak`) |
| Service account (`manage-users`) | **not needed**. Sign-up stays with NOMAD (`REGISTRATION_PROVIDER=off`). |

`<PUBLIC_URL>` is the URL core is reached at, e.g. `https://taxonomy.fairmat-nfdi.eu`.

Reference client definition (Keycloak import format), for the administrators:

```json
{
  "clientId": "fairtaxonomy",
  "name": "FAIRTaxonomy",
  "protocol": "openid-connect",
  "publicClient": false,
  "clientAuthenticatorType": "client-secret",
  "standardFlowEnabled": true,
  "directAccessGrantsEnabled": false,
  "implicitFlowEnabled": false,
  "serviceAccountsEnabled": false,
  "redirectUris": ["https://<PUBLIC_URL host>/auth/keycloak/callback"],
  "webOrigins": [],
  "attributes": { "pkce.code.challenge.method": "S256" }
}
```

## 2. Configure core

```dotenv
OIDC_PROVIDERS=keycloak                 # add helmholtz too if used: helmholtz,keycloak
OIDC_KEYCLOAK_LABEL=NOMAD
# Verify the exact issuer: <issuer>/.well-known/openid-configuration must answer with the same "issuer"
OIDC_KEYCLOAK_ISSUER=https://nomad-lab.eu/fairdi/keycloak/auth/realms/fairdi_nomad_prod
OIDC_KEYCLOAK_CLIENT_ID=fairtaxonomy
OIDC_KEYCLOAK_CLIENT_SECRET=<from the NOMAD admins — secret>
OIDC_KEYCLOAK_SCOPES=openid profile email
OIDC_KEYCLOAK_BUTTON=true               # "Sign in with NOMAD" button (redirect login)
PASSWORD_PROVIDER=off                   # keycloak only if direct access grants were granted
REGISTRATION_PROVIDER=off               # accounts are created in NOMAD, not here
```

Where these go:
- Locally: `backend/core/.env`.
- Helm: `env:` (OIDC_KEYCLOAK_*) and the Secret (OIDC_KEYCLOAK_CLIENT_SECRET), once the backend supports it again.
  See the root README (Production).

The provider is switched off automatically while the issuer or client ID is empty, so core starts without it.

## 3. Check

```bash
curl -s https://nomad-lab.eu/fairdi/keycloak/auth/realms/fairdi_nomad_prod/.well-known/openid-configuration | jq .issuer
curl -s <PUBLIC_URL>/auth/providers        # lists "keycloak" with the NOMAD label
```

Users signed in through NOMAD act on GitHub through the GitHub App (proxy mode). Issues they open carry an attribution line.
