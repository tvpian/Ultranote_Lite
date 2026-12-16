# Reading in UltraNote

Open **Themes** and select one preset. The checkmark shows what you are previewing. The line above the sample describes its colors and type. For example, **Deep Focus** includes Black gold, Clear, 20 px and Short lines. Those are all parts of the same preset. Press **Apply** to save or **Cancel** to go back.

| Preset | Palette | Reading style | Useful for |
|---|---|---|---|
| Deep Focus | Black gold | Clear, 20 px, short lines | Studying with fewer words per line |
| Midnight | True black | Clear, 18 px | Neutral white text on black |
| Precision | Glacier | Clear, 16 px | Compact technical notes |
| Paper | Ink | Clear, 18 px | Proofreading on a bright page |
| Book | Folio | Book, 20 px | Long reads on a warm page |

## Keep one look or switch automatically

Leave **Follow system** off to use the same preset throughout the day. For automatic switching, turn it on, select **Paper** and then **Deep Focus**. The Light and Dark buttons show your two saved choices. Tap either to preview it. **In use** marks the mode your device currently requests, and **System now** shows the preset you will see after applying. Only one preset is active at a time.

![Phone with Paper saved for light mode and Deep Focus in use for dark mode](screenshots/appearance-system.png)

## Customize a preset

Updating keeps your existing settings under **Custom**. Select **Custom** to return to the last manual choice for the previewed light or dark mode. To adjust a preset from its starting values, choose the preset and expand **Customize appearance**. Changing a setting moves the checkmark to **Custom** and leaves the built-in preset available. Each palette remembers its manual reading style, size, line width and accent. The first accent swatch restores the palette default. All five presets hide the landscape on Today.

## Find your settings

1. Read the sample above **Customize appearance**. Try **Clear** for sans serif or **Book** for serif. Start at the default size and adjust with **A−** or **A+**. Use **Short lines** if you lose your place moving between lines. A narrow phone may already use less than the selected width.
2. Try the change with one of your own saved links. Open **Today** or **Reading**, then **Notes → Preview → Focus**. **Write** returns to the same draft. **Exit focus** or **Escape** returns to the preview. **Done** closes the sheet.
3. For a useful comparison, read two similar passages in different settings. Close each one and recall its main claim, evidence and limitation. Compare missed details and how often you reread a line. Swap the order another day before settling on a preference.

The reading styles cover note previews, link notes in Preview, Reading summaries, briefing picks and Ask answers. **Standard** keeps the earlier typography. Editing still uses your existing **Aa** settings. External websites, YouTube and the browser PDF viewer control their own appearance.

[Desktop picker](screenshots/appearance.png) · [Phone picker](screenshots/appearance-phone.png) · [Focus on a phone](screenshots/reading-focus-phone.png)

![Ink in Focus with a sample robotics note](screenshots/reading-focus.png)

## What the measurements mean

Each ratio below is the lowest contrast for that default color against the theme’s canvas, header and card backgrounds. Higher ratios indicate a larger luminance difference. The values are rounded for display. They do not predict comprehension or comfort.

| Theme | Main text | Secondary text | Default accent | Starting style |
|---|---:|---:|---:|---|
| Ink | 17.35:1 | 8.62:1 | 9.03:1 | Clear, 18 px |
| Folio | 14.34:1 | 8.07:1 | 7.96:1 | Book, 20 px |
| Black gold | 20.24:1 | 14.81:1 | 16.07:1 | Clear, 18 px |
| Black rose | 20.07:1 | 14.00:1 | 10.69:1 | Clear, 18 px |

The nominal size range is 16–40 px at the browser’s default 16 px root size. Text scales with the browser’s font setting. Clear and Book use 1.65 line spacing. Full-width previews use a column of about 56 ch or 46 ch with Short lines enabled. One ch is the width of a zero in the selected typeface. The number of letters on a line varies by font, language and content.

## What informed the design

| Evidence | Decision |
|---|---|
| [Piepenbrock and colleagues, Ergonomics, 2013](https://pubmed.ncbi.nlm.nih.gov/23654206/) found better acuity and proofreading with dark text on a light background in both age groups. [A follow-up experiment](https://doi.org/10.1177/0018720813515509) found a larger advantage with smaller characters. | Try Ink first for finding errors. Keep black themes available for readers who prefer them. These experiments did not compare the UltraNote palettes. |
| [Wallace and colleagues, 2022](https://research.adobe.com/publication/towards-individuated-reading-experiences-different-fonts-increase-reading-speed-for-different-individuals/) found meaningful individual differences across fonts. [Rello and colleagues, 2016](https://doi.org/10.1145/2858036.2858204) tested size and spacing in a Wikipedia eye-tracking study. Larger text improved some outcomes. | Offer a choice of typeface and size. The study used points and a particular font. The CSS sizes here are starting settings. |
| [A screen reading study, 2001](https://www.sciencedirect.com/science/article/pii/S1071581901904586) found good comprehension around 55 characters per line in its tasks. [W3C visual presentation guidance](https://www.w3.org/WAI/WCAG22/Understanding/visual-presentation.html) recommends a way to avoid long lines and tight spacing. | Limit line width on wide screens, allow shorter lines and leave room between paragraphs. |
| [Li and colleagues, CHI 2019](https://doi.org/10.1145/3290605.3300754) compared Firefox Reader View with standard websites in a 391-person study. Reader View improved perceived readability and average speed. | Provide an optional view that hides unrelated controls while reading a link note. Its effect on UltraNote users has not been measured. |

## Verification

The browser tests use synthetic data. Run the following with dependencies installed, Python Playwright and Chromium available.

- **python tests/palette.py** checks the rendered preview text, accent, size caption and Apply button at 7:1 or higher, and the size control edge at 3:1 or higher, across four themes and six accent choices. It also tests the focused preview at 320, 375 and 1280 CSS pixels with a doubled root font size and increased word and letter spacing.
- **python tests/workspace.py** checks the base colors, single selection, keyboard navigation, live preview, cancel, saved custom preferences, system switching, editor separation, focus exit and capture workflows against an isolated server.
- **npm test** covers the underlying data and workflow logic.

These checks target [enhanced text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-enhanced.html), [control contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html). They cover selected surfaces and do not establish WCAG conformance for the whole application.
