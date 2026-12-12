# Changelog

## Unreleased

- Search above the chat list: contacts by name and messages by their words or file name, in every chat.
- Unblock people in Settings → Blocked people. They can then send a new request; your other devices unblock them too.
- Messages go out at once, even while another of your devices is offline or a contact is still receiving a large file (core update).
- Reputation: endorse a contact from their profile (after 3 days as contacts, with an optional reason), see who endorsed you and how many endorsements you have left in Settings, and pick or change your @@name there, with the rules shown as you type.
- Link a second computer to your account: on the new one choose **Link to an account I have** and it shows a code or a QR code; on a computer that has the account, **Settings → Your devices → Link a new device** takes it. Both show the same 4 pictures, and the account moves over only after you say yes. Your contacts and chats then copy over by themselves, and they stay the same on all your devices. Settings lists your devices.
- After restoring with the 24 words, older chats now come over from your other devices.
- Notifications: new messages and contact requests show as system notifications while the window is in the background (who wrote only, unless you allow the text in Settings → Notifications); the unread count shows on the app icon.
- Profiles: set your name and picture in Settings (cut to a square, location and camera details taken out); contacts' pictures show in the list, the chat and their profile. Open a contact's profile from the chat header to see their badges (Verified or Official check, Tester, Supporter, Contributor), reputation level, `@@name` and safety number.
- Read ticks drawn as icons: one check sent, a check on a line delivered, two checks read, also next to the time in the chat list; unread counts per chat. Reading a chat tells the contact, only while it is on screen and the window is in front.
- Forward a message or file to one or more contacts.
- A connection status line under the contact list: online or offline, messages waiting, and in plain words what that means.
- Contacts are found by their key through the relays, so ImCloud contacts whose card has no address (only a Mini LAN Agent) are reached.
- Add a contact three ways: an 8-digit pairing code (show one or type one), a QR code (show yours, scan theirs with the camera or from a picture), or a contact link.
- Jassica, a test contact who answers every message, is offered in the contact list.
- The official relays come from the signed relay list, so new accounts reach people outside the local network and get offline messages without any setup.
- Clearer layout: the welcome screen's buttons are full width with room between them, and every form has its buttons in one row under the fields.
- Test builds: a Release workflow makes the macOS (universal), Windows and Linux installers and publishes them on GitHub; a tag with a hyphen makes a pre-release.
- First working app: create an account and back up its 24 words (checked by typing two of them), or restore one; add contacts by link and accept or block requests; chat with replies, edits, deletes, reactions and delivered ticks; send files up to 64 MB and see pictures in the chat; choose relays and a relay that keeps messages while you're offline. The database key is kept in the system keychain. Light and dark mode, keyboard and screen reader friendly.
