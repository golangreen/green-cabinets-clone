# App Store Connect privacy answers for Green Cabinets 1.1

Enter these in App Store Connect, App Privacy, before you submit 1.1 for review. They match
`ios-native/GreenCabinets/Resources/PrivacyInfo.xcprivacy`.

## Do you or your third-party partners collect data from this app?

Yes.

## Data types to tick

For each one below, the answers are the same:

- Used for tracking: No
- Linked to the user's identity: Yes (it comes with their name, email or phone in a quote request)
- Purpose: App Functionality (only that one)

| Group in App Store Connect | Data type | Why we collect it |
| --- | --- | --- |
| Contact Info | Name | So we know who the quote is for |
| Contact Info | Email Address | So we can reply with the price |
| Contact Info | Phone Number | So we can text or call about the job |
| Contact Info | Physical Address | The home address of the job, for the quote |
| Photos or Videos | Photos or Videos | Photos of rooms and plan pages the person chooses to send |
| User Content | Other User Content | Plan files, room sizes and the design the person chooses to send |

## Do not tick

Health, Financial Info, Location (precise or coarse), Sensitive Info, Contacts, Browsing History,
Search History, Identifiers, Purchases, Usage Data, Diagnostics, Audio Data, Gameplay Content,
Customer Support, Other Data.

## Tracking

"Do you use data for tracking?" No. The app has no ads and no tracking domains.

## Extra notes

- Plan pages the person chooses to send may be read by Google's AI to find rooms and sizes. The app
  shows a consent line before that happens. This is still App Functionality, not tracking.
- The camera and photo permission texts are in `ios-native/Info.plist`.
- Required-reason APIs declared in the manifest: UserDefaults (CA92.1) and file timestamps
  (C617.1, a saved price table's age).
- Privacy policy link stays as it is today.
