# Crate

One scrolling feed of new records from Hard Wax, Honest Jon's, Decks.de, Yoyaku, Meditations, Rana Musica, Dubwise Vinyl, DNR Vinyl and your Bandcamp feed. Juno, Phonica, Boomkat and Sounds of the Universe turn away automatic requests, so the app links to them instead. Idle Hands is off because its website still shows stock from around 2022.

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
- **Filters**: *New since last visit*, *Unheard*, *Vinyl* or *Digital*, genres, and shops. Records a shop doesn't file by genre (Hard Wax's weekly list, for example) stay visible whichever genres you pick.
- **Digital**: a record shows *Digital* when a shop sells it as a download or the morning run found it on Bandcamp. *Find digital* opens searches at Bandcamp, 7digital, Juno Download, Beatport and Discogs.
- **Dubwise Vinyl** listings play through the YouTube videos the shop posts; **Bandcamp** listings play in Bandcamp's own player when the short clip has expired.
- **Crate**: grouped by the shop you'll buy from. Change the shop with *Buy from…* when a record is in more than one place. *Copy list* gives you a text list with links. Paste it to Claude if you want help filling the baskets.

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
