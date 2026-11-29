// fonts.mjs: the font pairs a site can choose in data/theme.json ("fontPreset").
// All files are self-hosted in assets/fonts/ (SIL Open Font License, see OFL.txt): no Google Fonts,
// no third party sees the visitor. Every pair covers Greek and Latin.
// build.mjs writes the @font-face rules for the chosen pair into css/theme.css and preloads the
// two files that appear above the fold.

const GREEK = 'U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF';
const LATIN = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

const MANROPE = {
  family: 'Manrope',
  faces: [
    { file: 'manrope-greek-400-normal.woff2', weight: 400, range: GREEK },
    { file: 'manrope-latin-400-normal.woff2', weight: 400, range: LATIN },
    { file: 'manrope-greek-700-normal.woff2', weight: 700, range: GREEK },
    { file: 'manrope-latin-700-normal.woff2', weight: 700, range: LATIN },
  ],
  preload: ['manrope-greek-400-normal.woff2'],
};

export const FONT_PRESETS = {
  // Elegant serif headings: calm, upscale, classic barber.
  editorial: {
    displayStack: '"Noto Serif Display", "Didot", "Bodoni MT", Georgia, "Times New Roman", serif',
    displayWeight: 500,
    displayTransform: 'none',
    display: {
      family: 'Noto Serif Display',
      faces: [
        { file: 'noto-serif-display-greek-500-normal.woff2', weight: 500, range: GREEK },
        { file: 'noto-serif-display-latin-500-normal.woff2', weight: 500, range: LATIN },
      ],
      preload: ['noto-serif-display-greek-500-normal.woff2', 'noto-serif-display-latin-500-normal.woff2'],
    },
    text: MANROPE,
  },
  // Old-style serif: heritage, traditional barber shop.
  heritage: {
    displayStack: '"EB Garamond", Garamond, Georgia, "Times New Roman", serif',
    displayWeight: 600,
    displayTransform: 'none',
    display: {
      family: 'EB Garamond',
      faces: [
        { file: 'eb-garamond-greek-600-normal.woff2', weight: 600, range: GREEK },
        { file: 'eb-garamond-latin-600-normal.woff2', weight: 600, range: LATIN },
      ],
      preload: ['eb-garamond-greek-600-normal.woff2', 'eb-garamond-latin-600-normal.woff2'],
    },
    text: MANROPE,
  },
  // Heavy condensed capitals: street, bold, young.
  street: {
    displayStack: '"Fira Sans Extra Condensed", "Arial Narrow", Impact, sans-serif',
    displayWeight: 800,
    displayTransform: 'uppercase',
    display: {
      family: 'Fira Sans Extra Condensed',
      faces: [
        { file: 'fira-sans-extra-condensed-greek-800-normal.woff2', weight: 800, range: GREEK },
        { file: 'fira-sans-extra-condensed-latin-800-normal.woff2', weight: 800, range: LATIN },
      ],
      preload: ['fira-sans-extra-condensed-greek-800-normal.woff2', 'fira-sans-extra-condensed-latin-800-normal.woff2'],
    },
    text: MANROPE,
  },
};

// The @font-face rules of one family, ready to paste into css/theme.css.
export function fontFaceCss(family) {
  return family.faces.map(face =>
    '@font-face {\n' +
    '  font-family: "' + family.family + '";\n' +
    '  font-style: normal;\n' +
    '  font-weight: ' + face.weight + ';\n' +
    '  font-display: swap;\n' +
    '  src: url("../assets/fonts/' + face.file + '") format("woff2");\n' +
    '  unicode-range: ' + face.range + ';\n' +
    '}').join('\n');
}
