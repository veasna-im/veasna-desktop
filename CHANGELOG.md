# Changelog

## Unreleased

### New

- **Shake in Nearby.** Press *Shake to find* in Nearby at the same moment as someone else: people who shook at the same time are marked and come first in the list. Thanks to @rickyzhang555 (#72).

### Improved

- **A new device gets your whole chat history.** Messages written on a phone you lost and removed, or on a contact's removed device, no longer go missing on a device you link later. The same goes for messages more than a year old (veasna-core #107).
- **Your devices stay accepted after their first year.** A device's security certificate lasts a year. The app now renews it by itself, also when the device was off for long (veasna-core #105).
- **No emoji in your own name.** If the name you type has emoji, the app says so and keeps what you typed. Letters of every language, digits, ™ and © are fine. A name that already has emoji stays until you change it, and your contacts' names are shown as they are.

## 0.0.36 — 2026-12-25

### New

- **Remove a lost device.** Settings → Your devices lists your devices; Remove stops your contacts, groups and other devices from writing to it. Veasna Lite closes on it when it is next online, says why, and offers to erase the account there. If someone may have used it unlocked, make a new account instead: a linked device holds your account's main secret (veasna-core #98).

### Improved

- **Links to inmean.org and khs.biz show their preview by themselves**, subdomains included, like YouTube and GitHub links. Settings → *Link previews* names them and still turns automatic previews off. Those sites, like the others on the list, see the computer that loads the preview.
- **Less clutter in your relay mailbox.** Your devices no longer leave a new copy of the same security record there every 6 hours (veasna-core #103).

### Fixed

- **Messages to people who are offline are no longer lost.** In earlier versions, a message waiting for someone offline could be deleted before it was sent, without a warning. Everyone should update. Messages lost before the update don't come back, so send them again if they matter (veasna-core #100).
- **A message that is still waiting no longer shows as read** (veasna-core #101).
- **Wikipedia links show their picture again** when the preview loads by itself. Wikipedia moved its pictures to a new address.
- **GitHub links show the picture a project chose for itself** when the preview loads by itself. Until now only GitHub's own standard picture appeared.
- **No crash when you quit while messages are still being saved.** Signing out or switching accounts now also stops the old account's background work (veasna-core #95).

## 0.0.30 — 2026-12-23

### New

- **More than one account on this computer.** Settings → Accounts adds an account, switches between them and signs out of the current one. Only the current account is online; messages to the others arrive when you switch to them. If an account can't be opened, the others still can (#69, #70).
- **Save your 24 words.** Save them to a text file or copy them, from the backup screen or Settings. Anyone with these words can use your account, so Settings warns you first (#69, #70).

### Improved

- **Pairing with a code connects you both at once.** Nobody has to approve afterwards. If a contact is stuck on "waiting", pair again with a new code (veasna-core #92).
- **You stay connected when your relays are down.** After about a minute without a working relay, the app switches to the public iroh relays, and goes back once one of yours works again. Messages stay end-to-end encrypted. While you are on a public relay, its operator can see which devices connect and when. Public relays don't hold messages for people who are offline, and pairing codes don't work there (veasna-core #90).
- **Builds from source connect right away**, with no relay setup, and can link a computer (veasna-core #90).

### Contributors

- @rickyzhang555: several accounts on one computer, and saving the 24 words (#69)
- @inmean

## 0.0.25 — 2026-12-21

- Early Bird badge now shows for the people who have it: the app uses veasna-core with badge bit 5 (veasna-core #88). An Early Bird badge alone does not let someone endorse others.
- Mute a chat: the 🔔 Mute button at the top of a chat silences its notifications for 1 hour, 8 hours, 2 days or until you turn them back on; 🔕 Muted shows until when and has Unmute. A muted chat shows 🔕 in the list with a grey unread count, and doesn't count on the app icon. Your other devices (Veasna Lite and Nokor IM) follow.
- Groups show each person's picture (or initials) beside their messages, once per run of messages, and their name in their own colour with an owner or admin label. Click the name or the picture to see their profile; Back returns to the group (nokor-im/nokor #406).
- Recording a voice message is easy to see: next to the blinking red dot and the time, a red mic glows with your voice and sound bars scroll in as you speak. In the player you can now drag along the waveform to move through a voice message.
- Chat wallpapers show the moment you switch chats instead of popping in a moment later: the app reads every chat's wallpaper ahead of time, keeps it, and gets picture wallpapers ready to draw (nokor-im/nokor #400).
- Link previews: pressing Preview on a YouTube link now shows its title, channel and thumbnail with a play button. Before, it found nothing when automatic previews were off: the app read only the first 256 KB of a page, and YouTube puts its title and picture about 840 KB into its page. Pages are now read up to the end of their header (2 MB at most), and YouTube links always use YouTube's own preview answer.
- Group owner: each group has one owner, the earliest admin unless the owner hands it on. Only the owner removes admins or makes someone else owner; other admins can step down. When the owner has been away for 30 days, the members' apps agree by themselves on the next one, and the old owner can claim the group back within 6 months. These tools show once everyone in the group has an app that knows them (#61, nokor-im/nokor #323).

## 0.0.17 — 2026-12-20

- Sticker maker on a Mac (macOS 14 or later): "Cut out the subject" lifts the subject out of each new picture on your computer, on by default; a picture where nothing stands out is used whole. Windows and Linux have no cut-out.
- Groups have admins: whoever makes a group is its admin, and only admins change its name and people. Admins can make others admins, and people they add get an invite in the chat list (Join or Decline) instead of joining at once. A group with no admin shows "Become admin". Someone taken out of a group sees that an admin removed them. A member on an older app can't change the group: the change is undone for everyone, with a note saying who should update.
- Make your own sticker packs: "Make a sticker pack" in the sticker panel. Pick pictures (PNG, JPEG, GIF or WebP); the app makes each one a 512 px sticker. Give each an emoji and, if you like, search words, then publish. Your relays keep the pack without any server, and anyone you send its stickers to can see them and add the pack. Your packs show in the panel, where you can edit them or take them down. A pack whose stickers were first published by someone else shows ⚠ on them and a note.
- Stickers: the 🙂 button by the message box opens a sticker panel with your recent and favourite stickers, the built-in Fluent 3D pack and packs you added from a Nokor IM server, with search by word or emoji. Typing one emoji alone suggests matching stickers. A sticker shows as a large picture, opens its pack when selected, and shows its emoji until its file is here and checked. Settings → About lists the pack's licence.
- Videos are sent smaller: the app turns them into 720p H.264 MP4 (2 Mbit/s, AAC sound) with your computer's own video encoder before sending, keeps phone videos upright and drops their tags, and shows "Preparing the video… 40 %" while it works. Tick "Send the original file" to send a video as it is; a video this computer can't convert goes as a file, with a note.
- Videos play in the app: Play opens a player that starts while the video is still downloading, and a jump ahead fetches that part first. Any received file now has Open, which opens it with your computer's usual app.
- Photos and videos show at their real size straight away, with a blurred picture of themselves until the file has arrived, so the chat no longer jumps when they open. Photos you send carry that small preview for the other side (Nokor IM shows them as before).
- A photo sent smaller keeps its colours: the picture's colour profile now goes with it, so wide-colour photos from an iPhone or Mac no longer look dull on the other side.
- A file you save from a chat is marked as downloaded, the way a browser marks one, so your computer checks an app or script in it before it runs. The chat's Open link opens only files you saved from a chat.
- Pictures are sent smaller: at most 2048 px on the long side, as JPEG, without their tags (so without a location). Tick "Send the original file" under an attached picture to send it as it is.
- Chat wallpapers: choose a default for this computer, or one for a single chat, which your other devices follow too. Only you see it. Settings also has light or dark mode, an accent colour and the message size (#46).
- After you save a file from a chat, the chat offers to open it with its usual app.
- Appearance has two ready-made looks, Day Classic and Night Accent, that set light or dark mode and the accent colour together.
- The time under a message now grows with the message size setting, together with the message text.
- On a chat with a picture as its background, the note of an empty chat sits on its own soft card, so it stays readable.
- A picture that cannot become a background says why, on a line under the tiles. A background that could not be loaded or saved says so too.
- Link previews: a link to a well-known site (YouTube, Wikipedia, GitHub, X, Facebook, Instagram, TikTok, and Google search and Maps pages) now shows its card by itself, with a picture and, for a video, a play button. Any other link still waits for Preview, and Settings → *Link previews* turns the automatic ones off. Only a site's own picture hosts are asked for a picture, and a site that sends the link on to another site gets no preview. This also repairs the Preview button, which could not load anything because the app's web request lacked its security settings (#42).
- The Mac app is now signed with the project's Apple Developer ID and notarized by Apple, so it opens without the "unidentified developer" warning or any Terminal command.

## 0.0.3 — 2026-12-17

- The Mac app is available: 0.0.1 and 0.0.2 had only Windows and Linux installers, because the disk image waited for Finder on the build Mac (#40, #41).

## 0.0.2 — 2026-12-17

- No change in the app. A first try at the missing Mac installer, which came with 0.0.3 (#40).

## 0.0.1 — 2026-12-17

The first numbered release, with everything since the first test builds. It has no Mac installer.

- Pinned messages: pin a message from its menu, and see the pinned ones in a bar at the top of the chat (#37).
- Attach several files at once, by dragging, pasting or picking them, with a caption or as a reply. A file on its way shows its progress and speed, and can be cancelled or tried again (#37).
- Text formatting in messages: bold, italic, struck out, spoiler and code (#37).
- Groups stand out from people: rounded square pictures, a group icon, and the sender's name in the chat list (#38).
- Versions are now plain numbers, 0.0.1, 0.0.2 and on: the last number goes up by 1 with every change merged. Settings → About shows which version you have. The old test pre-releases are gone.
- Release builds of the Mac app run on a Mac the project owns, so they no longer wait for GitHub's busy Mac machines.
- No size limit on files any more: a file is read, sent and saved a part at a time, so even a very large one never has to fit in memory. Forwarding a file no longer makes a second copy of it (veasna-core #66).
- Big files: you can now send files up to 2 GB (was 64 MB). Files over 32 MB go in parts and carry on from where they stopped; a file on its way shows how many parts are here.
- A large file (10 MB and up) shows a small red note while it travels: it goes straight between your two devices, not through a server, so it can take a while and may stop on a slow or unstable internet, and it carries on by itself while you're both online.
- The ticks of a file message are honest now: delivered and read show only once the whole file arrived. A file sent while the other person was offline now arrives when they come back (veasna-core #65).
- Contact badges in the chat header now sit inline next to the contact's name instead of beside the name and status block.
- A contact request sent while offline no longer stays on "waiting": it goes again as soon as you're online (veasna-core 3bb0c6f, issue veasna-core#62).
- A copy of Veasna Lite built without a relay list now says "Offline · no relays" and what to do, instead of "Connecting…" for ever. The Inspect test build gets the release relay list (the repository variable, read with gh, or a git-ignored relay-list.local), so it goes online; `--no-relays` builds one without it.
- Replies, reactions, edits and deletes now reach Nokor IM and come back from it: a reply shows its quote on both sides (veasna-core #58).
- Online and last seen: a chat shows "online", "last seen 5 min ago" or "last seen recently" under the contact's name, checked every minute while it is open. Settings → *Last seen & online* sets who can see yours (Everybody, My contacts, Nobody; with Nobody you see nobody's). Quitting tells your relays you went offline, so contacts see it at once.
- A group's line in the chat list says "You: hi" for your own last message, not "You: You: hi".
- A photo or file that comes with a caption shows the caption under it. Before, only albums did, so a caption from Nokor IM on a single photo was lost from view.
- Long chats with many photos stay light: a picture is opened only when it scrolls near the screen, at the size it is shown (not full size), a few at a time, and pictures you scrolled past are skipped. The same photo in several chats is shrunk once. Nothing new is written to disk, and the chat no longer jumps when a picture above finishes opening.
- Albums: photos and videos someone sent together show as one grid with the caption under it, as in Nokor IM; click a tile to save it, and Delete album removes them all. With the new engine, long messages over 4,096 characters go as several messages, and Nearby finds iPhones and iPads.
- Add from a link (🔗 next to ＋ in the sidebar): paste a Veasna link or scan its QR code, and see what it is before anything happens: a contact (with their identity to compare, and a request to send), a relay admin invite (link the relay), or a new device asking to join. Pairing codes stay under Add a contact.
- Relays you run appears in Settings only once a relay is linked, and there is no invite box there any more: paste the invite in Add from a link. When one of your devices links a relay, your other devices get access by themselves, each with a key of its own.
- A relay's Overview shows devices online now, with the day's and month's highest, and a Devices online chart (relays from this version on).
- Relays you run (Settings → Relays you run): paste the admin invite your relay printed (`veasna-relay admin invite`) to link it, then see how it is doing (uptime, connections, traffic, mailboxes, mail waiting, a day or a month of history, refused mail), who uses how much mail space (you, your contacts and @@names by name), its admins and log. Clear or remove an account's mailbox, block or unblock an account, reload, remove expired mail, invite or remove another admin, and unlink. It never shows what messages say or who sent them.
- Quick Drop: drag files or folders from the Finder or Explorer onto one of your devices to send them (with one device nearby, anywhere on the page works).
- Nearby: a dot on the 📡 button when someone waved, and a notification when the window is in the background.
- Nearby (📡 in the sidebar): chat with people on the same Wi-Fi who have Nearby open, in Veasna Lite or Nokor IM, with no account shared and nothing kept. Choose a name and emoji, be visible while the page is open (or 30 minutes more), wave to someone, accept, ignore or block a wave, chat, and Add as contact when both of you tap it. The sidebar buttons move under the title so all five fit.
- Quick Drop is now only between your own devices, as in Nokor IM, and its page is simpler: your devices nearby with Send files / Send a folder, recent drops, and where files are saved. Anyone else's drop is declined (send files to other people in a chat). The "Take these files?" question is gone; a notification says when files from your other device are saved.
- Quick Drop: the ⇪ button opens a page that lists your own devices and contacts on the same network (Veasna Lite or Nokor IM). Send files or a whole folder straight to them, with no internet and no size limit, and see each drop's progress. Your own devices' drops are saved at once in Downloads → Veasna Quick Drop (or a folder you choose); a contact's drop asks you first and is declined after 60 seconds without an answer.
- Quantum-safe signatures: every message this app sends is also signed with ML-DSA, as Nokor IM does, and contacts whose app signs this way are checked (core update).
- Group chats of up to 50 people that work with ImCloud and Nokor IM groups: a New group button, a group page to rename it, add or remove people and leave, the sender's name above each message, and notifications that say who wrote in which group.
- Quantum-safe keys: messages to a contact whose app publishes a quantum-safe key are wrapped with it too, and their profile says in words whether they are quantum-safe, partly or not yet (under the safety number).
- Voice messages: the 🎤 button (shown while the message box is empty) records; Send or Cancel (Esc). Voice messages play in the chat with a waveform you can click or move through with the arrow keys, 1×/1.5×/2× speed, and a dot until they are played. The other side sees when theirs was played. The app asks for the microphone only when you record.
- Fix: contacts found through a relay's online list are reached even when the relay gives its address ending in /relay (core update).
- Member directory: find people by @@name (or, from Trusted, by part of a name) under Add a contact → Directory, and choose in Settings whether people can also find you by your name and see your picture. Your @@name and contacts' names show who vouches for them, and you can save the certificate as a .veasna-cert file. This computer also takes care of your account's daily reputation tasks when it is the best device for them.
- Faster delivery: the app tells its relays it is online, asks where a contact is online when it can't reach them, and your link names two relays (home and backup).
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

### Contributors

- @rickyzhang555: pinned messages, several attachments with captions, transfer progress with cancel and retry, text formatting, a clearer look for groups, and badges beside the name (#33, #37, #38, veasna-core #68)
- @inmean
