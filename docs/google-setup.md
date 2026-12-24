# Setting up Google

English · [Nederlands](google-setup.nl.md)

Google only passes on camera video to an app you register yourself. This guide takes you from nothing to cameras in UniFi
Protect. It follows the five steps on NestUnifi's Setup page, so keep that page open beside it. Allow about half an hour.
You do this once.

Google changes its pages now and then. The names below were checked against Google's documentation in December 2026.

- [Before you start](#before-you-start)
- [Step 1: Google Cloud project and sign-in app](#step-1)
- [Step 2: Set up Google Cloud automatically](#step-2)
- [Step 3: Device Access project](#step-3)
- [Step 4: Link cameras](#step-4)
- [Step 5: Add cameras](#step-5)
- [Adopt the cameras in UniFi Protect](#protect)
- [Something went wrong?](#problems)
- [Later: another camera, repairing or ending the link](#later)

## Before you start

- **NestUnifi runs** and you're signed in to its admin page. Not yet? See [Installing](../README.en.md#installing).
- **Your cameras work in the Google Home app** and have permanent power. The bridge keeps their video running, so a battery
  runs down quickly. Is a camera still in the old Nest app? Move it to Google Home first. Google lists the
  [supported devices](https://developers.google.com/nest/device-access/supported-devices).
- **A regular Google account**, such as one ending in gmail.com: the one your cameras are in. Google Workspace accounts
  can't be used. Use this account for every step.
- **US$5** for Google Device Access. You pay Google once, and it isn't refunded.

Signed in to several Google accounts? Use a private window and sign in there with the right one only. That prevents most
problems.

Two things look alike but aren't the same:

| | Google Cloud project | Device Access project |
| --- | --- | --- |
| Made in | step 1, in Google Cloud | step 3, in the Device Access Console |
| For | your sign-in app and the event channel | permission to use your cameras |
| Its ID looks like | `my-nest-123456` | `1a2b3c4d-1234-5678-9abc-1a2b3c4d5e6f` |

<a id="step-1"></a>

## Step 1: Google Cloud project and sign-in app

1. **Create the project.** Open [Google Cloud](https://console.cloud.google.com/projectcreate), enter a name such as
   NestUnifi and choose **Create**. For everything that follows, check that this project is selected at the top of the page.
2. **Describe your app.** Open [Branding](https://console.cloud.google.com/auth/branding) and choose **Get started**. Enter
   an app name and your email address. Leave the logo and domains empty.
3. **Choose who may use it**, under **Audience**:
   - **Personal**, if Google offers it. Only the account that made the project can then use the app. Google doesn't let you
     change this later.
   - Otherwise **External**. Finish, open [Audience](https://console.cloud.google.com/auth/audience) and choose
     **Publish app**, so the status becomes **In production**. Don't skip this: with the status Testing, the link ends after
     7 days, every time. You don't have to have the app verified for your own use.
4. **Create the sign-in details.** Open [Clients](https://console.cloud.google.com/auth/clients), choose **Create client**
   and then **Web application**. Under **Authorized redirect URIs**, add the address the Setup page shows. Copy it exactly;
   it's usually `https://www.google.com`, without a slash at the end.
5. **Copy both values.** Choose **Create** and copy the **Client ID** and **Client secret** to the Setup page. Google shows
   the secret only now. Missed it? Add a new secret to the same client.
6. Choose **Save and continue** in NestUnifi.

> The client secret is a password. Don't put it in a message, screenshot or problem report.

<a id="step-2"></a>

## Step 2: Set up Google Cloud automatically

1. Choose **Connect to Google** and then **Open Google in a new tab**.
2. Choose the account from step 1. Does Google say it hasn't verified the app? It's your own app: choose **Advanced** and then
   **Go to NestUnifi (unsafe)**, with the name you gave it. Then allow access.
3. You end up on an ordinary Google page. That's right. **Copy the full address from the address bar** and paste it into
   NestUnifi. It starts with `https://www.google.com/?` and holds a code that works once and only briefly.
4. Choose **Continue** and wait about a minute.

Do you open NestUnifi over https with a host name of its own? Then Google brings you straight back and there's nothing to paste.

**What NestUnifi does here**, all in your own project:

- it turns on four Google APIs: Smart Device Management, Pub/Sub, IAM and Cloud Resource Manager;
- it creates the event channel `nestunifi-events` for motion and the doorbell, and lets Google's camera service write to it;
- it creates an account that can only read that channel, and keeps its key.

NestUnifi doesn't keep the access to your Cloud project that you give here.

<a id="step-3"></a>

## Step 3: Device Access project

1. Open the [Device Access Console](https://console.nest.google.com/device-access) with the same Google account. Accept the
   terms and pay the US$5.
2. Choose **Create project** and give it a name.
3. Under **OAuth client ID**, enter the client ID the Setup page shows.
4. Choose **Enable events** and create the project.
5. Open the project. Under **Pub/Sub topic**, choose **Enable events with PubSub topic** and enter the topic the Setup page
   shows. It looks like `projects/my-nest-123456/topics/nestunifi-events`. Without it you get video, but no motion and no
   doorbell.
6. Copy the **Project ID** to the Setup page and choose **Save and continue**.

<a id="step-4"></a>

## Step 4: Link cameras

1. Choose **Link cameras** and then **Open Google in a new tab**.
2. Choose your home and turn on each camera and doorbell you want to use. A device you leave off stays invisible to NestUnifi.
3. Choose the same Google account and allow access. The notice about an app that isn't verified can appear again.
4. Copy the full address of the page you end up on, paste it into NestUnifi and choose **Continue**, as in step 2.

<a id="step-5"></a>

## Step 5: Add cameras

1. NestUnifi lists the devices you shared. Leave the check mark at the ones you want, and change their names if you like.
2. Choose one password for these cameras. UniFi Protect asks for it soon. It's separate from the password of the admin page.
3. Choose **Add**. This takes about a minute per camera.

<a id="protect"></a>

## Adopt the cameras in UniFi Protect

1. In Protect, open the settings and then **Advanced**, and turn on **Discover 3rd-Party Cameras**. Protect 7.4 marks it as a
   Labs feature, so its name or place can change.
2. The cameras appear among the devices, ready to adopt. Use the username `nestunifi` and the password from step 5.
3. Look at NestUnifi's Cameras page. The line under each camera now runs from Nest through NestUnifi to Protect.

Want sound in Protect too? Turn it on in NestUnifi **before** you adopt the camera. See
[Sound in Protect](using.md#sound).

<a id="problems"></a>

## Something went wrong?

| What you see | What to do |
| --- | --- |
| Google: `redirect_uri_mismatch` | The address under Authorized redirect URIs differs from the one on the Setup page. Copy it again, without spaces or a slash at the end, and wait a few minutes. |
| Google: `access_denied` | The app has the status Testing. Under Audience, choose Publish app. It can also mean you chose Cancel. |
| Google: `client_user_mismatch` | The app is Personal, and you signed in with an account other than the one that made it. Use a private window with the right account. |
| Google: `org_internal` | The audience is Internal, which is for organizations only. Choose Personal or External. |
| "Google hasn't verified this app" | Normal for your own app. Choose Advanced, then Go to NestUnifi (unsafe). |
| "Google refused the link" with `invalid_client` | The client ID and secret don't belong together. Enter both again in step 1. |
| "Google refused the link" with `invalid_grant` | The code was used before or is too old. Start the step again and paste the new address right away. |
| "A Device Access project ID looks like…" | You entered the ID of the Google Cloud project. Copy the one from the Device Access Console. |
| "…failed. Google says: Permission denied" in step 2 | You allowed access with an account that doesn't own the Cloud project. Start step 2 again with the right one. |
| "Google isn't sharing any cameras with NestUnifi yet" | Open step 4 again and turn your cameras on. |
| The link ends after 7 days | The app has the status Testing. Under Audience, choose Publish app, then do step 4 again. |
| There's video, but no motion | Check the topic in step 3. Then choose Send test motion for the camera: if Protect shows that, do step 2 again. |
| Protect doesn't show the cameras | Turn on Discover 3rd-Party Cameras. The cameras and your UniFi recorder also need to reach each other on the network. |

The Health page tells you which step to repair. Still stuck?
[Report it](https://github.com/dschoepel/NestUnifi/issues), without passwords, codes, camera names or network addresses.

<a id="later"></a>

## Later

- **Another camera.** Open step 4 on the Setup page, link again and turn the new camera on as well. Then choose **Add device**
  on the Cameras page.
- **Repairing the link.** Open step 4 and link again. Your cameras stay, in NestUnifi and in Protect. Did you make a new
  client secret? Enter it in step 1 first.
- **Leaving NestUnifi off for a long time.** Google lets a link lapse when it isn't used for six months, and deletes sign-in
  apps that go unused that long.
- **Ending the link.** Remove the app from the [connections of your Google account](https://myaccount.google.com/permissions).
  Your cameras then give no more video in Protect. To clean up completely, also delete both projects.
