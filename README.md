# Will’s Diggly Digs

(The code still lives in the `Crate` repository and at crate-wh.vercel.app; only the name in the app changed.)

One scrolling feed of new records from Hard Wax, Honest Jon's, Decks.de, Yoyaku, Rana Musica, T.E.Q, Dubwise Vinyl, Rubadub, DNR Vinyl, One Eye Witness and your Bandcamp feed. Meditations is switched off in `config.json`. Juno, Phonica, Boomkat, Sounds of the Universe and Idle Hands turn away automatic requests, so the app links to them instead.

To try a new shop before adding it, run the *Check shop pages* workflow with its address, then *Try shops* with its name once it has a reader: neither saves anything. Tap a track to hear the shop's clip, save what you like to your crate, and buy from the crate shop by shop.

- **Every morning** GitHub runs a small program that reads each shop's new-releases pages and your Bandcamp feed, merges records that more than one shop sells, and looks on Bandcamp for a digital version of vinyl-only releases.
- **The app** lives at https://crate-wh.vercel.app (its own Vercel project, separate from your website). Vercel republishes it whenever the morning run saves a new feed. Add it to your iPhone's home screen and it opens like an app. It isn't linked from anywhere and search engines are asked not to list it.
- **Your crate** (saved records, skipped records, what you've heard) is kept on your phone. Use *Back up / restore* in the Crate tab to move it to another device.

## Set up (about 10 minutes, once)

1. **Make the repository.** On github.com, create a new repository called `Crate`. Make it **Public**: free GitHub Pages hosting needs that. Then either let Claude push the code (connect GitHub in Claude's settings first), or upload everything in this folder with *Add file → Upload files*.
2. **Turn on the website.** In the repository, open *Settings → Pages*. Under *Build and deployment*, choose *Deploy from a branch*, then branch `main` and folder `/docs`, and save. Your app will be at `https://willhofbauer.github.io/Crate/`.
3. **Connect your Bandcamp feed** (optional, but it's half the point):
   1. On a computer, log in at bandcamp.com.
   2. Open the browser's developer tools. In Chrome that's *View → Developer → Developer Tools*, then *Application → Cookies → https://bandcamp.com*. In Safari it's *Develop → Show Web Inspector → Storage → Cookies*.
   3. Copy the **value** of the cookie named `identity`.
   4. In the GitHub repository, open *Settings → Secrets and variables → Actions → New repository secret*. Name it `BANDCAMP_IDENTITY`, paste the value, and save.

   This cookie is a login for your Bandcamp account, so only paste it into GitHub's secrets, which are never shown publicly. If you log out of Bandcamp everywhere, it stops working and the app will tell you. Repeat these steps with the new cookie to fix it.
4. **Run it the first time.** Open the *Actions* tab, enable workflows if GitHub asks, choose *Collect new releases*, and press *Run workflow*. It takes 10–20 minutes. After that it runs every morning by itself.
5. **On your iPhone**, open the app address in Safari, tap *Share → Add to Home Screen*.

## Using it

- **Feed**: newest first, mixed across shops. Tap a cover or a track to play the shop's clip. The player at the bottom moves through each record's tracks, then on to the next record. It also works from the lock screen. The skip-record button jumps straight to the next record.
- **Filters**: *New since last visit*, *Unheard*, *Vinyl* or *Digital*, then a row of genres and a row of shops. Everything is on to start with: tap a genre or shop to drop it, tap again to bring it back, or hold it to see only that one. Changing genres keeps your place in the feed.
- **Crossovers**: many records carry more than one genre, so dropping *Techno* also drops House / Techno and dub techno. *Crossovers*, at the end of the genre row, brings those back. *Other* holds records whose shop gives no genre, or one outside the list (soul, hip hop, world).
- **Digital**: a record shows *Digital* when a shop sells it as a download or the morning run found it on Bandcamp. *Find digital* opens searches at Bandcamp, 7digital, Beatport and Discogs.
- **T.E.Q** (Tokyo) has no sound clips on its website, so its records play when another shop has the same record, or through the Bandcamp player when the morning run finds a digital version. Otherwise tap through to the shop or use *Find digital*.
- **Dubwise Vinyl** listings play through the YouTube videos the shop posts; **Bandcamp** listings play in Bandcamp's own player when the short clip has expired.
- **Crate**: grouped by the shop you'll buy from. Change the shop with *Buy from…* when a record is in more than one place. *Copy list* gives you a text list with links. Paste it to Claude if you want help filling the baskets.

## Dig: every Discogs release, one at a time

The **Dig** tab goes through everything Discogs has for a style and year (or a label, an artist or someone's list), one record at a time, playing the videos people attached on Discogs.

- **Connect once per device.** On discogs.com, go to *Settings → Developers → Generate new token*, and paste the token into Dig. It stays on that device and only lets Dig read Discogs.
- **Start a dig.** Pick a style (Discogs' own names, like *UK Garage* or *Drum n Bass*), a genre, years, and optionally a label, artist, country or format. A range of years makes one dig per year unless you untick that. Discogs only lets apps page through 10,000 results per search, so a bigger dig is split by format and then by country automatically. The count shows "≈" when a few records might still slip through.
- **Decide.** *Keep*, *Bin* or *Later*, with the buttons, a swipe on the record (right keeps, left bins), or keys on a computer: **K** keep, **X** bin, **L** later, **U** undo, **Space** play, **← →** 10 seconds (with Shift, 30), **1–9** jump 10–90% into the track, **↑ ↓** previous or next video, **A**/**F** favourite the artist or label.
- **Nothing comes back.** Whatever you keep, bin or save for later is skipped in every other dig, list and label too. Represses and other versions of a record count as the same record (switch that off in Settings if you want every pressing).
- **No video?** Records nobody has attached a working video to go into **No clips** (under *Kept*) with links to YouTube, Bandcamp, Juno and Spotify searches, so nothing is lost. Settings can show them in the dig instead.
- **Kept** holds Keep, Later and No clips. *Find digital* searches Bandcamp, 7digital, Beatport and Qobuz; *Copy list* gives a text list with Discogs links to paste to Claude.
- **Favourites**: tap ☆ by a label or artist on any record. Digging a favourite goes through its whole catalogue.
- **Lists**: paste a Discogs list link, or look up someone's lists by username. Discogs doesn't let apps look up which lists a record is on, so tap *In lists* on a record to see them on Discogs, then paste one in.
- **rekordbox**: in rekordbox, *File → Export Collection in xml format*, then choose that file in Dig. Records by artists and labels you already play are marked and come first, and Dig lists the labels and artists you play most, ready to dig.
- **Sync**: if Sync is on in the Crate tab, your digs, piles, favourites and rekordbox names follow you to your other devices with the same code. Changes are uploaded in batches (every 15 minutes, on leaving the app, or Sync now), at most 20 automatic uploads a day per device, to stay inside Vercel's free 2,000 a month: see `docs/syncgate.js`.
- **Speed**: Discogs allows 60 lookups a minute and each record takes one or two, so Dig paces itself at about a record a second when you're binning quickly. When it's going fast it fetches the next few records ahead.
- **YouTube** plays inside Dig as an embedded player. YouTube may show ads on some videos. On an iPhone you may need to tap the first video once before the rest play by themselves.

## Games: every soundtrack on Zophar's Domain

The **Games** tab goes through the game music on [Zophar's Domain](https://www.zophar.net/music), one game at a time, like Dig does for Discogs.

- Pick consoles (and computers or arcade), years, a developer or words in the title, and an order (oldest first, newest first, A to Z or shuffled). *Random game* starts a shuffled run.
- Each game shows its cover, console, release date, developer and publisher, and plays its tracks straight from Zophar, one after another. Keep, bin or save for later with the buttons or K, X, L; the heart on a track keeps just that track. Whatever you decide never comes back.
- **Kept** holds Games, Tracks and Later, with links to Zophar (including its MP3 zip where there is one) and Copy list.
- The lists of games come from Zophar's listing pages once a week in the nightly run (`scraper/zophar.py`, `docs/data/games/`). A game's tracks are read when it comes up (`docs/api/zophar.js`) and cached by Vercel for a month. Zophar doesn't list genres, so there's no genre filter.

## Changing what it collects

Everything lives in `config.json`: which shops are on, which genre sections to read at Juno, Phonica and Hard Wax, and how long records stay in the feed (`keep_days`). Ask Claude to add a shop or a genre. Each shop has its own small reader in the `scraper/` folder.

When a shop changes its website, that shop's reader may stop finding records. The other shops keep working, and the app's status line says *1 shop needs a look*. The run also keeps a copy of the page it couldn't read, under *Actions → the run → Artifacts → debug-pages*, which is what's needed to fix it.

## Privacy

The repository is public, so the collected feed is too. It only holds shop listings and your Bandcamp feed: what's new from artists and labels you follow, and, only if you switch it on, what fans you follow bought. Fan purchases are switched off (`include_fan_purchases` in `config.json`); turn them on if you want them. Your crate and listening history never leave your phone. Your Bandcamp cookie stays in GitHub's secret store.

## Running it on a computer

```
pip install -r requirements.txt
python -m playwright install chromium
BANDCAMP_IDENTITY=... python -m scraper            # all shops
python -m scraper hardwax juno                     # just some
cd docs && python -m http.server                   # then open http://localhost:8000
```
