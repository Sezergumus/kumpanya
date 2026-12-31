# Kumpanya website

A static page without a build step or libraries. Serve this folder with any web server; opening `index.html` as a file does not work, because `main.js` is a module.

- `index.html`: the text and the five scenes. On a scene, `data-look` is the point of the painting in the middle and how much of its width is seen (x, y, width as parts of it), `data-near` is the same for phones and `data-tablet` for upright tablets. On a bubble or label, `data-at` is its place in the painting, `data-near-at` that on phones, and `data-when` how far into the scene it appears (0 to 1).
- `main.js`: the camera over the painting, the monsters in it, the speech scroll, the buttons between the scenes, the theme switcher and the crew picker.
- `style.css`: everything visual.

## At the release

1. Set `DOWNLOAD_URL` and `SOURCE_URL` at the top of `main.js`. Until then the download buttons do nothing and the GitHub links are hidden.
2. Make the address in `og:image` absolute.

## Sources

- Painting: Pieter Bruegel the Elder, The Tower of Babel, 1563, Kunsthistorisches Museum, Vienna. Public domain, from
  https://commons.wikimedia.org/wiki/File:Pieter_Bruegel_the_Elder_-_The_Tower_of_Babel_(Vienna)_-_Google_Art_Project_-_edited.jpg
  The sky above the frame is added, and so are the monsters. The scan has yellow lines at the left where rows lost their blue; they are repaired here. `art/tower.webp` is the tower alone, laid over the headline.
- `art/finished.webp`: the finished tower at the end. Built with a script from pieces of the same painting: its stone fronts bent around seven floors, its sky and hills, warmer colors. Flag and monsters are ours.
- `art/paper.webp` and `art/torn.webp`: made with a script, no source picture.
- `app/`: pictures of the real app, with a made-up project and a fake CLI.
- Fonts: Inknut Antiqua and Ysabeau, both under the SIL Open Font License.
