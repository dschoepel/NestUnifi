# Changelog

Version numbers have three parts. The first goes up when an update needs something from you, the second for new features,
the third for fixes. The Release workflow takes the text of a release from this file.

## 1.0.0

The first numbered release of this version of [rvbcrs/NestUnifi](https://github.com/rvbcrs/NestUnifi). Compared with the
original project:

**New**

- The admin page, live video and snapshots ask for a username and password.
- English beside Dutch, on the page and in the webhook messages.
- Sound in UniFi Protect, switched on per camera, and sound when watching on the page or casting to a TV.
- A Health page: what needs a look and what to do about it, and for each camera how its video goes from Nest through
  NestUnifi to Protect.
- A webhook message when Protect drops several cameras at once three times within an hour.
- A new design for the whole page, for phones too, with a guide for the first setup.
- A step-by-step [guide for Google](https://github.com/dschoepel/NestUnifi/blob/main/docs/google-setup.md), in English and Dutch, linked from each setup step.
- The diagnostics file counts how often Protect let go of each camera, restarts and the load.

**Fixed**

- Extra header fields in Google's video packets, which crashed the media server in Protect and dropped every camera,
  are now left out.

**Coming from the original project or a test build**

- Replace `compose.yaml` and `install.sh` with the ones from this release and run `sh install.sh`. It adds an initial
  password to `.env` for your first sign-in. Your cameras and settings stay.
- A test build, with a date as its version, doesn't announce this release.
