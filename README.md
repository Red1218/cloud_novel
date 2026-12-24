# Cloud Novel

An offline PDF novel reader for Android. Import PDFs, arrange them on shelves, and it remembers your page, zoom and bookmarks. Everything stays on the phone: there is no account and no server.

React, TypeScript and Vite, wrapped with Capacitor. PDF.js draws the pages and IndexedDB stores the books.

## Run

```bash
npm install
npm run dev
```

## Check

```bash
npm run build        # type check and build
npm run lint
node <file>          # each src/**/*.check.ts is a small self-check
```

## Put it on a phone

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Release builds are signed with `android/cloud-novel-release.jks` and `android/keystore.properties`. Neither is in git, so back up both, with the password: without them the installed app can't be updated in place. `android/make-release-key.ps1` creates a new key.

Uninstalling the app deletes the library. If only the WebView's storage is cleared, importing the same PDFs again brings back each book's page, bookmarks and shelf (`src/services/readingBackup.ts`).

## Where things are

- `src/pages`: Home, Library, Collection, Reader, Settings, Profile
- `src/features/reader`: opening, drawing and turning pages, search, bookmarks, reading settings
- `src/features/library`: shelves, collections and sorting
- `src/repositories/BookRepository.ts`, `src/services/db.ts`: stored books
- `src/styles/elevenlabs.css`: the app's look, loaded after every component's own styles

Google Drive sign-in on the Profile page doesn't work yet; `src/features/sync` holds a stand-in.
