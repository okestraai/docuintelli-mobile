# Android screen capture: Play Console answers

Text to paste into Play Console for the release that adds Android screen capture (Explain screen). The Data safety part covers only what Explain This adds; keep the rest of the existing form as it is.

## 1. Foreground service declaration

Play Console → App content → Foreground service permissions.

**Foreground service type:** Media projection (`FOREGROUND_SERVICE_MEDIA_PROJECTION`).

**Feature description:**

> DocuIntelli explains terms, contracts and policies in plain English. With "Explain screen", the user captures what is on their screen in another app (for example a membership agreement in a browser or an app that has no Share button) so DocuIntelli can explain it. The user starts it themselves from the "Explain screen" Quick Settings tile, the app shortcut, or the "Capture your screen" button in the app, and Android's screen-capture consent dialog is shown every time. While the session is open, an ongoing notification offers "Capture next", "Done" and "Cancel". A screen is captured only when the user taps Capture; the picture stays on the device, where its text is read on the device, and only that text is sent to DocuIntelli. The session ends when the user taps Done or Cancel, stops it from Android's own controls, or after 10 minutes without a tap.

**Why it must run as a foreground service:**

> Android requires a foreground service of type mediaProjection to hold a screen-capture session. The user leaves DocuIntelli to scroll through the document in the other app and taps "Capture next" for each part, so the session has to stay open while DocuIntelli is in the background.

**Impact if the task is deferred or interrupted:**

> The user would lose the screens captured so far and have to start again with a new consent dialog. If Android stops the session, the screens already captured are kept and shown the next time the user opens DocuIntelli.

**Video:** upload `docs/release/android-screen-capture-demo.mp4` (93 seconds; kept out of git) as an unlisted YouTube video and paste the link. It shows: a sample terms page in Chrome → Quick Settings → Explain screen tile → Android's consent dialog → Entire screen → first screen captured automatically → scroll → Capture next from the notification, twice → Done → the explanation in DocuIntelli.

The demo was recorded on the local test stack, so the result says "Local test summary". Re-record it on staging or a real phone if a polished result is wanted.

## 2. Data safety additions for Explain This

Play Console → App content → Data safety.

| Data type (Play's name) | Collected | Shared | Processed ephemerally | Required or optional | Purposes |
|---|---|---|---|---|---|
| App activity → Other user-generated content (text the user pastes, shares, selects, or that the phone reads from a capture) | Yes | No | No: an unsaved read is kept encrypted for 24 hours, a saved one in the Vault | Optional | App functionality |
| Files and docs (PDF, DOCX, RTF or text files the user shares) | Yes | No | No: only the text extracted from the file is kept, as above | Optional | App functionality |
| Photos and videos → Photos (a shared screenshot is uploaded only when the phone cannot read its text itself, and only after the person taps Allow) | Yes | No | Yes: the server reads the text in memory and does not store the image | Optional | App functionality |
| Web browsing → Web browsing history (the website domain of a shared link or page) | Yes | No | No | Optional | App functionality, Analytics |

Not collected:

- **Screen captures.** Captured screens never leave the phone; the phone reads the text and sends only the text, which is counted above as user-generated content.
- **Screenshots the phone can read itself.** Only their text is sent.
- **Screenshots the phone cannot read.** The app asks first; nothing is uploaded unless the person taps Allow, and the server-side reading switch in admin settings is on. Locked PDFs: the password is sent once with the file and never stored.

Answers to the general questions:

- **Encrypted in transit:** Yes.
- **Users can ask for data to be deleted:** Yes. Reads can be deleted one by one in the app, unsaved reads are deleted after 24 hours, and deleting the account deletes everything.
- **Shared with third parties:** No. The AI provider only processes anonymized text on DocuIntelli's behalf, which Play counts as a service provider, not sharing.

## 3. Before submitting

- The website privacy policy already describes Explain This and screen capture (updated 14 December 2026).
- Store listing: consider adding one screenshot of the Explain screen tile and one of a result.
- Release notes line: "Explain screen: capture terms from any app, even ones without Share, and get them explained in plain English."
