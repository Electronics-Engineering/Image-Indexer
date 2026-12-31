# Image Indexer

Makes PNG files smaller, and turns pictures into data for displays on microcontrollers. It is a web page that does everything in your browser, so your pictures never leave your computer.

**[Open Image Indexer](https://electronics-engineering.github.io/Image-Indexer/)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/page-dark.png">
  <img src="docs/page-light.png" width="1280" alt="The page with a landscape before and after, reduced to 32 colors. The file went from 2.24 MB to 207 KB.">
</picture>

- **See what you lose:** before and after stand side by side with a boundary that you can drag. You can move the picture, and zoom in to single pixels.
- **Lossless:** every pixel stays the same, only the file gets smaller.
- **Indexed:** 2 to 256 colors, chosen for the picture and compared as the eye sees them. You also choose their color depth, see below. Dithering hides the steps in gradual changes, and leaves even areas and sharp edges alone.
- **For displays:** LVGL 9 gets a C file or a binary one in the format that you choose, TouchGFX gets a PNG file that fits its own formats, and your own code gets a C header or the plain bytes. The page lists all formats with the memory that your picture needs in each, for displays with 16 or 24 bits.
- **In the right size:** for common displays from 128 × 64 to 1024 × 600, or any other. The picture fits in as a whole, or fills the display. An SVG drawing is painted in exactly that size, so an icon stays sharp in every size.
- **Transparency stays,** with soft edges and shadows too. What is opaque stays completely opaque, and what is transparent completely transparent, however few colors there are.
- **Many pictures at once:** drop them all, or whole folders. A list shows each one with its size before and after, and any of them can have its own settings. You get the results as one ZIP file, in the folders they came from. In Chrome and Edge, the page can also write them straight into a folder that you choose.
- **Nothing is sent anywhere:** the page isn't allowed to connect to any server, and the browser makes sure of that. Once it is open, it also works without a connection.

It opens every kind of picture that your browser can show. If a picture moves, it takes the first one. It works in Chrome and Edge from version 113 and in Firefox from version 121. Safari should work from version 16.4, but only its engine was tested, not Safari itself.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/list-dark.png">
  <img src="docs/list-light.png" width="1280" alt="Twelve icons in a list on the left, as I8 pictures for LVGL. On the right, all formats with the memory that each of them needs.">
</picture>

## Color depth

A PNG file with a palette always stores its colors with 24 bits. With a smaller color depth, only those colors are used that the format can store exactly. So a program that turns the file into that format loses nothing, and the page already shows what the display will show.

| Without transparency | With transparency | Colors | Steps of opacity |
|---|---|---|---|
| RGB888 | ARGB8888 | 16,777,216 | 256 |
| RGB666 | ARGB6666 | 262,144 | 64 |
| RGB565 | ARGB8565 | 65,536 | 256 |
| RGB555 | ARGB1555 | 32,768 | 2 |
| RGB444 | ARGB4444 | 4,096 | 16 |
| RGB332 | ARGB8332 | 256 | 256 |
| RGB222 | ARGB2222 | 64 | 4 |

## Formats for LVGL

| Format | What is stored | Transparency | 64 × 64 pixels |
|---|---|---|---|
| I1 | the number of a color, from a palette with 2 colors | yes | 520 bytes |
| I2 | the same with 4 colors | yes | 1,040 bytes |
| I4 | the same with 16 colors | yes | 2,112 bytes |
| I8 | the same with 256 colors | yes | 5,120 bytes |
| L8 | a gray | no | 4,096 bytes |
| AL88 | a gray and its opacity | yes | 8,192 bytes |
| A8 | only the opacity, like a stencil: black, or in the color that the program sets. It can also be made from the dark or the bright parts of a picture | yes | 4,096 bytes |
| RGB565 | a 16-bit color | no | 8,192 bytes |
| RGB565A8 | a 16-bit color and its opacity | yes | 12,288 bytes |
| RGB888, ARGB8888 | every color exactly | no, yes | 12,288 and 16,384 bytes |

- LVGL always stores the whole palette. So an icon with 20 colors needs as much memory as one with 256.
- L8 and AL88 need LVGL 9.2 or newer, and a C file: LVGL can't draw them from a binary one.
- TouchGFX has a format L8 as well, but that one has a palette with up to 256 colors.
- With several pictures as C files, there is also a header `images.h` that declares all of them. Pictures with the same name get that of their folder as well: `24/ok.png` and `48/ok.png` become `img_ok_24` and `img_ok_48`.
- Names in C begin with `img_`, because a variable called `time` or `exit` would take the place of a function.

## Use it on your own computer

```sh
git clone https://github.com/Electronics-Engineering/Image-Indexer.git
cd Image-Indexer
npm start
```

Then open <http://127.0.0.1:8565/>. This needs Node 22 or newer. There is nothing to install and nothing to build: the folder `site` is the complete page, and any other web server can show it as well.

## How it works

1. **Colors:** equal ones are counted, and everything after that works with the list of them.
2. **Palette:** all colors start in one box. The box where a cut helps most is cut in two, until there are enough boxes, and each one gives an entry. Each entry then moves to the middle of the colors that are closest to it. After that, entries are taken away and put somewhere else thousands of times, and stay there if the palette gets better. Opacity counts like a fourth color channel, so the same red with another opacity is another color. One large error counts more than many small ones, so a small yellow sun keeps its yellow. With up to four entries, the mixed pixels on edges and faint shadows count less, so the entries go to the main colors. If the format has fewer than eight bits for a channel, each entry is a color that it can store, picked by its looks and not by its numbers.
3. **Pixels:** each one gets the entry that looks most like it. The search never settles for one that is only nearly the best. In a format with grays, a pixel gets the one that looks as bright as its color. If nothing in the palette fits a mixed pixel on an edge, it gets the color of one side, not a third one.
4. **Dithering:** what a pixel gets too bright or too dark, its neighbors make up for. All of it is calculated for a screen that shows every pixel of the picture with one of its own: light is what adds up there, and every single pixel can be seen. So every pixel is considered a second time, with everything around it known, and gets the color that fits best in both ways. That takes longest, so for a large picture several workers share it. The result doesn't depend on how many there are. Soft changes stay soft, and even areas get no lonely dots. Colors that are far apart are only mixed where the picture itself changes softly from one to the other. What one can see through, such as a shadow, isn't mixed at all, in no format, so icons stay clean. Only if nothing closer exists, as with two colors for a photo or with RGB332, dots are everywhere.
5. **File:** the PNG writer tries several ways to arrange the bytes and keeps the smallest. libdeflate compresses them.

The image code knows nothing about the page, so it also runs in Node:

```js
import { finish, pictureFrom } from './site/reducer/picture.js';
import { reduce } from './site/reducer/reduce.js';
import { pngFrom } from './site/files/png-writer.js';

const picture = finish(pictureFrom(rgba, width, height)); // four bytes for each pixel
const reduced = finish(reduce(picture, { colors: 64 })); // reduce.js describes all settings
const file = pngFrom(reduced);
```

## Folders

| Folder | What is in it |
|---|---|
| `site` | The page, exactly as it is published |
| `site/brand.css` | The colors, typefaces and corners of the organization, a copy from its [brand guidelines](https://github.com/Electronics-Engineering/.github/tree/main/brand) |
| `site/app` | What you see and click |
| `site/reducer` | The image code: palette, dithering, size |
| `site/files` | PNG, C, LVGL and ZIP files |
| `site/vendor` | The compressor |
| `test` | The tests, the small web server behind `npm start`, and a script that measures the speed |
| `docs` | The pictures above |

## Tests

```sh
npm test                      # all tests, and three seconds of random pictures
SECONDS=60 SEED=5 npm test    # looks longer, and at other ones
node test/speed.js            # how long each step takes
```

## License

[MIT](LICENSE). The compressor is [libdeflate](https://github.com/ebiggers/libdeflate), and the typefaces are [Inter](https://github.com/rsms/inter), [Barlow](https://github.com/jpt/barlow) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono). Their licenses and the publications behind the methods are on the page under “About”.
