# Code signing policy

**Status:** we are applying to the [SignPath Foundation](https://signpath.org/) program for open
source projects. Until it is approved, the Windows installer is not signed.

Once approved, for the Windows installer: free code signing provided by
[SignPath.io](https://signpath.io/), certificate by
[SignPath Foundation](https://signpath.org/). Windows then shows "SignPath Foundation" as the
publisher.

The macOS app is signed and notarized with the maintainer's own Apple Developer ID. The Linux
packages are not signed.

## What gets signed

- Only Veasna Lite's own Windows files, built from the source in this repository by the
  [Release workflow](.github/workflows/release.yml) on a GitHub-hosted runner.
- Only releases built from `main`. Test and development builds are never signed.
- Libraries from other open source projects are part of the app under their own licences. We don't
  sign other projects' files separately.

## Roles

| Role | Who |
|---|---|
| Committers and reviewers | [@inmean](https://github.com/inmean) |
| Approvers | [@inmean](https://github.com/inmean) |

Changes from anyone else come in as pull requests, and a reviewer reads them before they are
merged. An approver approves every signing request by hand. Everyone with one of these roles must
use multi-factor authentication on GitHub and SignPath.

## Privacy

Read the [privacy policy](https://im.khs.biz/download/privacy/veasna.html). Veasna Lite has no
account server, ads, tracking or analytics. As a messenger, it does use the network:

- **Your contacts' devices and relays.** Messages are end-to-end encrypted. When two devices can't
  reach each other directly, a relay passes the encrypted data on or holds it until the other
  device is online. A relay can see which devices connect and when, never what they say. The app
  uses the Veasna relays in the signed relay list, or the
  [public iroh relays](https://www.iroh.computer/) when none of those can be reached.
- **Link previews.** A link to a site on a short built-in list (big ones such as YouTube, Wikipedia
  and GitHub, and the maintainer's own inmean.org and khs.biz) loads its preview by itself, so that
  site sees your internet address. Settings → *Link previews* says so and turns this off. Other
  sites are contacted only when you press Preview.

## Uninstalling

On Windows, open Settings → Apps → Installed apps, find **Veasna Lite** and choose Uninstall.

## Reporting a problem

If a signed file looks wrong or harmful, report it privately under
[veasna-core → Security](https://github.com/veasna-im/veasna-core/security), as its
[security policy](https://github.com/veasna-im/veasna-core/blob/main/SECURITY.md) describes. You
can also write to SignPath at support@signpath.io.
