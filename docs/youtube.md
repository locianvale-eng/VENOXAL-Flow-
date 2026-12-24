# Upload to YouTube (free, your own Google sign-in)

Claude can write the title, description and tags and upload a finished video to
your channel. It uses the free YouTube Data API with **your own** Google Cloud
project, so no one else holds your key, and nothing costs money.

Claude always shows you what it will post (file, title, description, tags,
privacy) and uploads only after you say yes in the chat. Never paste keys,
passwords or the client file's contents into the chat; the file stays on your
computer.

## One-time setup (about 10 minutes)

1. Open <https://console.cloud.google.com/> and sign in with the Google account
   of your YouTube channel.
2. At the top, click the project list, then **New project**. Name it
   "Venoxal Flow" and click **Create**. Make sure it is selected.
3. Search for **YouTube Data API v3**, open it, click **Enable**.
4. Open **Google Auth Platform** (APIs & Services → OAuth consent screen) and click
   **Get started**. App name "Venoxal Flow", your email as support email,
   audience **External**, your email as contact, then **Create**.
5. Under **Audience**, in **Test users**, click **Add users** and add your own
   Google email.
6. Under **Clients**, click **Create client**, type **Desktop app**, name
   "Venoxal Flow", **Create**. Click **Download JSON**.
7. Put that file (named `client_secret_….json`) in the `.venoxal-youtube` folder
   inside the Venoxal Flow folder (make the folder if it is not there).
8. In Claude, say "connect my YouTube". A Google page opens: choose your
   channel's account. Google says "Google hasn't verified this app"; that is your
   own app, so click **Advanced → Go to Venoxal Flow (unsafe)**, then allow.
   The page says "YouTube connected ✓".

That's it. Then: "export the video and upload it to YouTube" and answer yes when
Claude shows the preview.

## Good to know

- **Private only at first.** Google keeps videos uploaded through a new,
  unaudited Google Cloud project **private** (only you can see them), whatever
  privacy you pick. To post public videos through the API, the project needs
  Google's free API audit: fill in the YouTube API Services audit form
  (<https://support.google.com/youtube/contact/yt_api_form>). Until then, the
  upload is a private copy you can check in YouTube Studio.
- **Sign in again weekly.** While the Google app is in "Testing", Google ends the
  saved sign-in after 7 days. Claude tells you; just say "connect my YouTube"
  again.
- **Daily limit.** The free quota allows a handful of uploads per day per
  project. If it runs out, try again the next day.
- **Thumbnails** set by the API need a phone-verified channel
  (<https://www.youtube.com/verify>).
- Files: the client file and the sign-in token stay in `.venoxal-youtube/`
  (ignored by git). `youtube_disconnect` deletes the token.
