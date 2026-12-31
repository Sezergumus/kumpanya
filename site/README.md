# Kumpanya website

A static page without a build step or libraries. Serve this folder with any web server; opening `index.html` as a file does not work, because `main.js` is a module.

- `index.html`: the text and the five stops. `data-look` on a stop is the point of the painting to show (x, y, width as parts of it).
- `main.js`: the camera over the painting, the monsters in it and the theme switcher.
- `style.css`: everything visual.

## At the release

1. Set `DOWNLOAD_URL` and `SOURCE_URL` at the top of `main.js`. Until then the page says "Coming soon for Windows" and hides the GitHub link.
2. Make the address in `og:image` absolute.

## Sources

- Painting: Pieter Bruegel the Elder, The Tower of Babel, 1563, Kunsthistorisches Museum, Vienna. Public domain, from
  https://commons.wikimedia.org/wiki/File:Pieter_Bruegel_the_Elder_-_The_Tower_of_Babel_(Vienna)_-_Google_Art_Project_-_edited.jpg
  The sky above the frame is added, and so are the monsters. `art/tower.webp` is the tower alone, laid over the headline.
- `app/`: pictures of the real app, with a made-up project and a fake CLI.
- Fonts: Inknut Antiqua and Ysabeau, both under the SIL Open Font License.
