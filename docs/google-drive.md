# Google Drive project backups

Venoxal can back up a complete `.venoxal.zip` project to a private folder named
`Venoxal Flow Backups` in the owner's Google Drive. The folder and project files
are created only by Venoxal; the app uses the narrow `drive.file` scope.

## One-time setup

1. Open <https://console.cloud.google.com/> and create or select a project.
2. Enable the **Google Drive API**.
3. Open **Google Auth Platform** and configure an external app for personal use.
4. Add your Google account as a test user while the app is in Testing.
5. Create an OAuth client of type **Desktop app** and download its JSON.
6. Put the JSON in `.venoxal-drive/`, or reuse the existing `.venoxal-youtube/`
   file. The file must stay on this computer and must not be pasted into chat.

## Connect and use

Open **Library**, then **Google Drive backups**, and choose **Connect Google
Drive**. Approve the Drive permission in the browser. Backups can then be:

- created from the current project;
- listed with their size and modification time;
- restored as a new project in the app;
- deleted individually.

Automatic backup is optional. Turn it on in the Library and choose 5, 15, 30
or 60 minutes. Venoxal waits about 90 seconds after project changes, then
updates the same Drive backup for that project instead of creating duplicates.
The scheduled backup runs in the selected interval while the app is open and
Google Drive is connected.

Automatic and manual cleanup can keep the newest 5, 10, 20 or 50 project
backups. Automatic cleanup runs after a successful backup; the Library also
offers **Clean old backups** for an immediate one-click cleanup.

The backup includes project JSON, imported media and 3D model files. Google
Drive stores the encrypted-in-transit backup copy; the app's IndexedDB remains
the local working copy.

Disconnect removes the local refresh/access token. It does not delete backup
files already in Google Drive.
