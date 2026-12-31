# Kumpanya website

A static page without a build step or libraries. Serve this folder with any web server; opening `index.html` as a file does not work, because `main.js` is a module.

- `index.html`: the text and the five scenes. On a scene, `data-look` is the point of the painting in the middle and how much of its width is seen (x, y, width as parts of it), `data-near` is the same for phones. On a bubble or label, `data-at` is its place in the painting, `data-near-at` that on phones, and `data-when` how far into the scene it appears (0 to 1).
- `main.js`: the camera over the painting, the monsters in it, the speech scroll and the theme switcher.
- `style.css`: everything visual.

## At the release

1. Set `DOWNLOAD_URL` and `SOURCE_URL` at the top of `main.js`. Until then the page says "Coming soon for Windows" and hides the GitHub link.
2. Make the address in `og:image` absolute.

## Sources

- Painting: Pieter Bruegel the Elder, The Tower of Babel, 1563, Kunsthistorisches Museum, Vienna. Public domain, from
  https://commons.wikimedia.org/wiki/File:Pieter_Bruegel_the_Elder_-_The_Tower_of_Babel_(Vienna)_-_Google_Art_Project_-_edited.jpg
  The sky above the frame is added, and so are the monsters. The scan has yellow lines at the left where rows lost their blue; they are repaired here. `art/tower.webp` is the tower alone, laid over the headline.
- `app/`: pictures of the real app, with a made-up project and a fake CLI.
- Fonts: Inknut Antiqua and Ysabeau, both under the SIL Open Font License.
