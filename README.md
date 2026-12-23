# MyChain Local

Local runs a MyChain root and its personal chains in a browser tab. The
browser executes the EVM and persists the databases in IndexedDB. The web
server only delivers static files.

## Chains and Explorer

**Create chain** adds an independent development root with a unique local
name and its own access code. It uses no deploy tokens. Each root has its
own database and user directory. One manager tab routes requests from the
shared broker to the approved root over a dedicated MessagePort.

Search **Chains** by name or ID, or filter by type. Select a row to open
Explorer. Bookmark the Local URL ending in `#<chain-id>` to return to that
chain in this browser profile. The fragment selects a chain and never grants
access. Use **Open Labs** to run Tutorial and Studio against a selected
chain. Review the origin and chain before approving access. Local sends
the welcome chain ID for personal chains when available. Access codes
stay in the app's sign-in form.

Explorer signs reads with the selected wallet. For a personal chain, select
the welcome chain that deployed it and enter that identity's code. The
sandboxed viewer follows the latest 100 blocks as they are saved. **Refresh**
checks the current head on demand. **Lock**, switching chains or leaving Explorer drops the signer
and closes the viewer.

Select the root to watch invitations. Select the user’s welcome chain to
watch profile and contact edits. Identity’s footer shows the handle and
permanent welcome chain URL.

## Standalone build

Use Bun 1.3.13. The build and unit tests work in a clean checkout with
no MyChain monorepo or sibling apps.

```sh
bun install --frozen-lockfile --ignore-scripts
bun test
bun run build
```

`bun run dev` (or `make local` from the MyChain workspace) serves Local
alone at http://127.0.0.1:5200. Start `make admin` and `make identity`
in their own terminals for browser-enabled clients on ports 5193 and 5194.
The development commands install the connector in the client builds.
The standalone static builds remain independent.

## Try Local, Admin and Identity together

From a MyChain workspace run `make browser-host`.
Alternatively, put installed Admin and Identity checkouts in sibling
directories named `admin` and `identity`, then run `bun run preview`
here. Access to Admin is required. Use one launch method at a time.

Open http://127.0.0.1:5200 in Chrome. The preview builds matching clients
and serves the three sites on ports 5200–5202. If installed, Labs runs on port 5203. No chain daemon is required.

1. Choose a disposable development seed, create the browser host and keep
   its tab open. Use **Open Admin**.
2. Enter the root access code and click **Log in**. Review the requesting
   origin and permissions in the Local popup and choose **Allow connection**.
3. In Admin use **Add +** to create a user. Save their access code separately.
   Open the invitation in the same browser profile. Enter the user’s code,
   click **Sign in** and approve Identity in Local. Browser-chain magic links
   fill in the code and still need a click on **Sign in** to open the popup.
   You can now close Admin. Under **Chains** in Local, use
   **Open Identity** or **Copy Identity link** to preselect that chain
   with the `chainURL` query parameter. **Copy chain URL** copies only
   the permanent address for pasting into http://127.0.0.1:5202. Neither
   link contains the access code. **Copy root URL** is for Admin.
   Older hosts show chain IDs until Admin refreshes the list. Approve
   the connection when prompted. The manager resolves an alias once per grant and pins the
   personal chain ID until you reconnect.
4. **Revoke** ends a connection. To reconnect, reload the app and approve
   again. **Stop host** disconnects all apps and keeps the root and personal
   chains in this browser. Enter the original root access code and click
   **Start host** to resume. Reloading a running host resumes automatically.
5. **Clear browser host** permanently deletes every root and all user
   chains after confirmation. Create a fresh root to set a new access code.
   Local stores the operator address and never saves the code. Stopping
   does not encrypt browser storage or rotate the signing key.

## Scope and limitations

Local runs the hosted service and root bootstrap used by d8a, with SQL.js
and IndexedDB. One manager tab holds a Web Lock. Storage belongs to the
Local origin in this browser profile and can be cleared by the browser.
Use only disposable data and trusted development builds.

The preview wraps the standalone builds. Each URL carries a synthetic
`https://<root-uuid>.browser.invalid/c/<chain-id>` in `chainURL`. This is a
routing identifier for these preview apps. It cannot serve public profile
URLs, work on a phone, or connect from the deployed apps. Send the invitation
link rather than opening that identifier directly. Opening a copied invitation
requires the same running Local host. Closing Local stops service.

The popup validates the opener and configured app origin. The manager
rechecks the origin and chain before granting a port. A same-origin
SharedWorker pairs the approval popup with the active manager. The preview
routes fetch for the exact virtual origin through the SDK's MessagePort
transport. The usual signed requests and contract checks still apply.
A grant is a transferable capability lasting up to 30 minutes. Admin gets
access to the selected root and its children. Identity gets its selected child, public directory reads,
onboarding and root contract reads, signed submissions and the selected
identity's deployment list. A successful signed reservation enables the
upload routes for that new chain ID on the same connection. The new chain
appears with a copy button. Only welcome chains have Identity links.
These permissions apply to routes. Never give
untrusted code either app origin.

This experiment requires popups, SharedWorker, Web Locks and IndexedDB.
It does not implement WebSocket forwarding, migration or cross-device sync.
The static site process serves only the preview. It does not modify the
standalone repositories' production bundles or publish any sites.

## Static hosting

The standalone build produces `dist/` with a CNAME for `local.mychain.dev`,
a static `/approve/` entry point and the two WebAssembly engines. Set
`LOCAL_ORIGIN`, `ADMIN_ORIGIN`, `LABS_ORIGIN` and `IDENTITY_ORIGIN` at build time to
override the default HTTPS origins at local, admin, try and use.mychain.dev.
Only use trusted, distinct origins.

The public app sites need the matching connector before they can use a
browser host. The preview's `buildPreview` shows the integration. Copy
`dist/connect.js` to each client's site root and replace its original module
script with the following markup, setting `data-app` to its original script URL.

```html
<meta name="mychain-browser-host" content="preview">
<script type="module" data-app="/app/identity-main.js" src="/connect.js"></script>
```

Pushes and pull requests run tests and build the static artifact. Manual
workflow dispatch on the default branch also deploys to GitHub Pages when
Pages and the domain are configured. Publishing the Local site alone does
not update the client sites.

## Development

`vendor/` contains bundled MyChain browser libraries. To regenerate them
from a compatible platform checkout with the pinned Explorer installed at
`workspace/.active/explorer`, run
`bun run refresh-sdk /path/to/mychain.dev`. The default path is `../..`.
Review the generated changes and run the build and tests again.

In the MyChain workspace, `make e2e-local` runs Chrome on ephemeral ports
with a fresh profile. It checks onboarding, profile persistence, connection
denial, revocation and clearing the host.
