# iOS Explain This: App Store privacy labels

Answers for App Store Connect → App Privacy, for the release that adds Explain This on iOS (paste, Share, text selection, screenshots, files and links). They cover only what Explain This adds; keep the app's existing answers for everything else, and where a data type below is already declared, add the purposes listed here to it.

## How Apple defines "collected"

Apple counts data as collected when it leaves the phone and is kept longer than it takes to answer the request. Two Explain This cases are therefore not collected:

- **Screenshots the phone can read itself.** iOS reads the text on the phone (Vision) and sends only the text.
- **Screenshots the phone cannot read.** The app asks first, and the image is uploaded only if the person taps Allow (and the server-side reading switch in admin settings is on). The server reads its text in memory and keeps only that text; the image is never stored. The text it yields is counted below as user content.

## Data types to declare

| App Store category → type | Example in Explain This | Linked to the user | Used for tracking | Purposes |
|---|---|---|---|---|
| User Content → Other User Content | Text the user pastes, shares, selects, or that is read from a screenshot or file; follow-up questions and answers | Yes: the read belongs to the account (encrypted, deleted after 24 hours unless saved to the Vault) | No | App Functionality |
| Browsing History → Browsing History | The website domain of a shared link or page | Yes: kept with the read | No | App Functionality, Analytics |
| Usage Data → Product Interaction | Daily counts of reads started, finished, failed and saved, by entry point and platform | No: the counts name no one | No | Analytics |

Notes for the form:

- **Browsing History** is the cautious choice: only the domain is kept, never the full address or the page. If the app does not already declare Browsing History, this release adds it.
- **Files** shared to Explain This are covered by Other User Content: only the extracted text is kept, not the file. A locked PDF's password is sent once with the file and never stored. If the user saves the read to the Vault, the existing Vault answers apply.
- **Not collected by Explain This:** Photos or Videos (see above), Contacts, Location, Contact Info, Identifiers, Purchases, Diagnostics. Explain This adds no tracking and no third-party advertising.
- **AI provider:** it receives anonymized text only to produce the explanation, on DocuIntelli's behalf. Apple treats such a processor as part of the app, not as third-party sharing, so it does not change the answers.

## Before submitting

- The app's generated privacy manifest (PrivacyInfo.xcprivacy) says no tracking and lists no data types, which is Expo's default. The App Store Connect answers above are what people see; listing the same types in the manifest is optional and would be set through `ios.privacyManifests` in app.json.
- The website privacy policy already describes Explain This (updated 14 December 2026), and the App Store listing links to it.
- App Review notes: "Explain This reads terms the user chooses to share or paste. Screenshots are read on the device; only text is sent unless the user allows a server read of one the phone cannot read, anonymized, and unsaved reads are deleted after 24 hours."
