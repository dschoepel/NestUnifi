# Using NestUnifi

English · [Nederlands](using.nl.md)

What you can do on the admin page, and what to know about UniFi Protect.

## Signing in

- **Signing in.** The admin page, live video and snapshots need your username and password. A browser stays
  signed in until you haven't used the page for 30 days, or until you sign out. The initial password from `.env`
  stops working once you've chosen your own. After five wrong attempts, everyone has to wait a minute.
- **Forgot your password?** Run `docker exec nestunifi python3 -IB /app/access.py reset` on the system NestUnifi
  runs on. That signs out every browser, and the username and initial password from `.env` work again for one
  sign-in. Your cameras and settings stay as they are.

## Cameras and motion in Protect

- **Protect doesn't show the cameras?** In Protect's settings, under Advanced, turn on Discover 3rd-Party Cameras.
  Protect 7.4 marks it as a Labs feature, so its name or place can change.
- **Motion doesn't reach Protect?** Choose Send test motion for the camera. If that does show in the Protect
  timeline, the problem is Google's event channel, and the admin page points to the step that fixes it.

<a id="sound"></a>

## Sound

- **Sound.** Watch on the admin page, and a TV you cast to, play the camera's sound too, if it gives any. On the
  page it starts muted: click the speaker. NestUnifi converts the sound only while someone is watching.
- **Sound in Protect.** Off for every camera until you turn it on: the camera's gear, then Sound in Protect. Protect
  only notices the sound when it adopts a camera, so remove an adopted camera in Protect and adopt it again; Protect
  7.4 kept the old recordings, but save anything important first. Then, in the camera's settings in Protect, set
  Stream Compatibility Mode to Improved and apply. Enable Audio appears: turn it on and apply again.

## Combining and pausing cameras

- **Combining cameras.** With Combine on the admin page you put two to four cameras side by side in one
  picture, with their sound in one track. Watch it first, or add it as a camera: it gets its own address on your
  network and you adopt it in Protect like any other camera. Combining costs processing power while someone is
  watching or Protect is recording; on a Raspberry Pi that's noticeable. If a camera drops out, its tile stays
  black until it's back.
- **Pausing.** A paused camera no longer asks Google for video and disappears from your network until you
  resume it. Its name, address and password are kept.

## Health and problems

- **Where is the problem?** Under each camera a line runs from Nest through NestUnifi to Protect. It breaks where the
  fault is, and the text below it says what is wrong. The page keeps itself up to date while it's open.
- **Health.** The menu shows how many things need a look. The Health page says what to do about each, and tells more:
  for each camera whether Google's video
  runs and how often Protect let go, and for NestUnifi itself its Google link, restarts and load. When
  Protect drops several cameras at once, the problem is most likely Protect. If that happens three times
  within an hour, the webhook's messages about problems tell you. The counts start over when the container does.
- **Reporting a problem.** At the bottom of the Health page you download a diagnostics file with the version, the state of
  each component and the latest log lines. It also counts, for the last 24 hours, how often Protect let go
  of each camera (`recorder`), and lists the moments it let go of several at once (`recorder_left_together`),
  which points to Protect itself. Passwords and keys aren't in it; your cameras' names and network
  addresses are.

## Notifications

- **Notifications.** Protect only knows about motion from these cameras. On the Setup page, enter the address
  of a webhook of your own, for example an automation in Home Assistant, and NestUnifi sends it a JSON message
  when the doorbell rings, when a person is seen, or when something goes wrong: the Google link, the event
  channel, or a camera that gives no video for five minutes. The message has the fields `title`, `message`,
  `event`, `camera` and `time`. Choose the language of the messages there too (see [Languages](#languages)).

## Languages

NestUnifi speaks English and Dutch. English is the default.

- **Admin page.** Choose English or Nederlands at the top of the page; your browser remembers it. On a first
  visit, a browser set to Dutch gets Dutch. Everything on the page follows the choice: the setup steps, the
  camera cards and dialogs, dates and times (US style in English), and the error messages NestUnifi sends back.
- **Webhook messages.** On the Setup page, choose the language of the messages separately from the page's
  language. Until you choose, they're in English. Only the readable text changes; the `event` and `camera`
  fields are the same in every language.
- **New cameras.** A device Google gives no name is suggested as Doorbell or Camera in the page's language, and
  a combined view is cast to a TV as Combined view. Names you've already saved never change.
- **Installer.** `install.sh`, the Docker Compose error about a missing network interface, and the page shown
  to visitors outside your network say everything in English, then in Dutch.
