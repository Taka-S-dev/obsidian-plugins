# Heading Levels

English | [日本語](README.ja.md)

An Obsidian plugin that shows how a note is organised under its headings. The text under each heading is indented by the heading's level, and each level's headings can be given their own size, weight, colour and underline. It works in the editor (Live Preview and Source mode) and in reading view.

The interface follows Obsidian's language: Japanese when Obsidian is in Japanese, English otherwise.

## Indent

- The text under a heading moves right one step per level; the heading itself sits one step to the left of its text.
- Each step has its own width, in pixels, under **Indent** in the settings. The steps add up, so text under an H2 moves by step 1 and step 2. **Make every step the same** sets them all to one width. 0 adds nothing.
- **Half as wide on a narrow screen** (on at first): on a phone, or in a window 600 px wide or less, every step is half as wide, so the text keeps its room.
- **Guide lines** (on at first) draw a thin vertical line in each step, so it shows which heading a line sits under.
- **Count from the highest heading in the note** (on at first): in a note whose headings start at H2, H2 counts as the first step, so its text is not pushed one empty step right.
- Lines before the first heading, and the front matter, are not indented. Lines in fenced code blocks that start with `#` are not taken for headings.
- Tables, callouts and embeds move with the text around them. A note embedded in another moves with the text around it, but is not indented again inside its frame.

## Settings

A sample at the top of the settings shows headings and text as they will look, and stays in view while the settings below it scroll, so each change is seen as it is made. Changes apply at once and are saved a moment after the last one.

## Heading styles

- For each of H1 to H6, in a table: size, weight, colour (the theme's, muted, or a colour picked) and underline (none, thin, thick). The button at the end of a row sets that level back to the theme's.
- Anything left on **Theme's** is drawn as the theme draws it, so installing the plugin changes nothing until a style is chosen.
- **Use the suggested styles** sets headings apart by size, weight and space, in the theme's colours: larger and heavier from H1 down, a thin line under H1, H5 and H6 a little muted. **Reset** sets every level back to the theme's.

## Turning it off

- **Turn indenting on or off** (command, or **Indent** in the settings): no line is moved and no guide is drawn; heading styles still apply. Handy when the window is narrow or the screen is shared.
- **Turn off for this note, or back on** (command): adds `heading-levels-off` to the note's `cssclasses` property, or takes it out, keeping any other classes there. A note with it is shown as without this plugin.

## Development

```bash
npm test -w heading-levels
npm run build -w heading-levels
```

Tests use `node --test` for the parts that do not depend on Obsidian: finding headings, working out how deep each line sits, reading the settings, the stylesheet built from them, the cssclasses property, and the interface text.
