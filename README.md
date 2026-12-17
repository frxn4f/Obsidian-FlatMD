# FlatMD - Self-Contained Exporter

[Versión en español](README.es.md)

I publish the writeups of my machines on [my GitBook](https://frxn4fp.gitbook.io/). I used to upload every image on its own, and the paste came out in the wrong format. I got tired of that and built this plugin: with **Copy note** I can go straight to GitBook, paste, and the note is already in the right format, ready to publish.

Copy or export an Obsidian note as Markdown that carries its local images. Those images become data URIs. The open note and the rest of the vault stay unchanged.

It is meant for pasting a note somewhere else, or for saving a `.md` file that opens outside Obsidian without depending on vault paths. A whole folder can also be exported as a `.zip` of those same notes.

The GitHub repository is [`obsidian-flatmd`](https://github.com/frxn4f/Obsidian-FlatMD). The plugin id, and therefore the folder name inside the vault, is `self-contained-markdown-exporter`.

## Features

There are four commands:

- **Copy note.** Processes the active note and copies the Markdown to the clipboard.
- **Export note.** Processes the note and writes a new `.md` file.
- **Export folder.** Opens the folder of the active note and exports its Markdown notes to a `.zip`.
- **Export notes.** Opens the same dialog so you can pick the folder and uncheck notes.

The same action is on the file explorer: right-click a folder and choose **Exportar carpeta…**.

Processing does this:

- Finds wiki images (`![[foto.png]]`) and Markdown images (`![text](path)`).
- Resolves the path inside the vault, reads the file and encodes it as Base64.
- Replaces the reference with a data URI.
- Keeps the alt text. When the reference has no alt text, the file name (with its extension, without the folder) becomes the alt text, so it stays visible in the source.
- When the note already has alt text, that text stays and the file name goes in the title: `![Diagram](data:image/png;base64,... "diagram.png")`. An existing title stays after the file name.
- When the reference sets a size, the result is an `<img>` tag with `width` and `height`, and the file name in `alt` or `title` by the same rule.
- Leaves `http` and `https` images unchanged. It does not download them.
- When a local image is missing or cannot be read, keeps the original reference and continues with the rest.
- Does not touch images inside a code block, inline code, the frontmatter, or a closed HTML comment.
- Does not convert ordinary links or embeds of other notes.
- When the setting is on, reports detected, converted and skipped resources, errors and the approximate size.

The same image used several times in one note is read and encoded once. The same image used by several notes of one folder export is also read once. Base64 can still repeat in the result: each occurrence needs its own data URI.

A folder export only includes `.md` files, recursively. Canvases, PDFs and other files are left out. Wikilinks such as `[[Note]]` stay as they are. Empty folders are not written into the zip.

## Examples

A wiki image without alt text uses the file name. This PNG is 1×1 pixel so the data URI fits here; a real image produces the same kind of result, with a longer Base64 string.

```markdown
![[punto.png]]
```

```markdown
![punto.png](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==)
```

With alt text, the file name stays in the title:

```markdown
![[diagram.png|Diagram]]
```

```markdown
![Diagram](data:image/png;base64,... "diagram.png")
```

With a width, or a width and height (`640x480`), Markdown has nowhere to store the size. The plugin writes an `<img>`:

```markdown
![[diagram.png|Diagram|640]]
```

```html
<img src="data:image/png;base64,..." alt="Diagram" title="diagram.png" width="640">
```

A relative or encoded Markdown path is resolved and embedded the same way. The file name stays in the title:

```markdown
![Capture](attachments/screen%20shot.png)
```

```markdown
![Capture](data:image/png;base64,... "screen shot.png")
```

An external image stays as it is:

```markdown
![Capture](https://example.com/a.png)
```

## Installation

Once the plugin is in the community plugin directory, install it from Obsidian: Settings → Community plugins → turn on community plugins → search for **Self-Contained Markdown Exporter**.

Until then, installation is manual and uses the files from a GitHub release, not the source tree.

1. Open the releases of `obsidian-flatmd` and pick the version that matches `manifest.json`. This one is `1.0.0`.
2. Download `main.js` and `manifest.json`. They are loose release files. You do not need to unzip anything.
3. In the vault, create this folder:

   ```text
   <vault>/.obsidian/plugins/self-contained-markdown-exporter/
   ```

   The folder name is the plugin `id`. Do not use `obsidian-flatmd`.
4. Copy the two files directly into that folder.
5. In Obsidian, open Settings → Community plugins, turn off restricted mode and enable **Self-Contained Markdown Exporter**.
6. If it was already installed, disable it and enable it again after replacing `main.js`.

This plugin does not use `styles.css`.

## Usage

Open the note and the command palette. Obsidian prefixes the plugin name, so the commands appear as:

- `Self-Contained Markdown Exporter: Copy note`
- `Self-Contained Markdown Exporter: Export note`
- `Self-Contained Markdown Exporter: Export folder`
- `Self-Contained Markdown Exporter: Export notes`

**Copy note** copies the resulting Markdown. Local images are data URIs in the text, not clipboard files.

**Export note** opens a dialog for the file name and the vault folder. The initial name comes from the configured pattern. If you have not changed it, it is the note name. **Save in the vault** creates a new file in that folder. On the desktop app, **Save as…** opens the system dialog and can save outside the vault.

If the file already exists, you can overwrite it, save it with a suffix (`note-2.md`, `note-3.md`, …) or cancel. The plugin will not use the open note as the destination.

If there is no active Markdown note, a notice appears and nothing happens.

**Export folder** and **Export notes**, and the folder context menu, open one dialog. It lists the Markdown notes under the folder, all checked. You can uncheck notes, and you can change the zip layout and the file names for this export. Those two choices are saved as the new defaults.

Inside the zip, paths are relative to the chosen folder: exporting `Client` puts `Client/notes/meeting.md` at `notes/meeting.md`. The file is named `Client.zip`. Flattening puts every note in the zip root. If two names collide, the plugin uses the same suffix as a single export.

On desktop, the system save dialog asks where to put the `.zip`. On mobile there is no system dialog, so the zip is saved in the vault, in the configured export folder, with the same overwrite, suffix or cancel choice.

If an image is missing or over the size limit, the note is still exported and the original reference is kept. A review lists those cases. **Export anyway** writes the zip. **Cancel** writes nothing. Cancelling while notes are being processed also writes nothing.

## Settings

The settings are under Settings → Self-Contained Markdown Exporter.

| Setting | What it does | Initial |
| --- | --- | --- |
| Convert images | When off, copy and export keep the original references. | On |
| Export folder | Vault folder proposed when exporting one note, and the vault folder used for a zip on mobile. Empty to choose each time. | Empty |
| File name | Name pattern. Accepts `{{noteName}}`, `{{date}}` and `{{time}}`. | `{{noteName}}` |
| Zip layout | Keep subfolders, or flatten every note into the zip root. | Keep subfolders |
| Names inside the zip | Original note name, or the file name pattern above. | Original name |
| Maximum size per image | Megabytes of the original file. Above that size the image is not embedded. `0` disables the limit. | 8 |
| Maximum document size | Megabytes of the resulting Markdown. `0` disables the limit. | 30 |
| Missing resources | Keep the reference. The other option also adds an HTML comment. | Keep the reference |
| Keep external references | `http` and `https` images stay as they are. When off, they become links and are still not downloaded. | On |
| Show summary | Notice at the end with the counters and the size. Failures while copying or saving are reported anyway, and so is the notice that conversion is off. The saved zip path is always reported. | On |

`{{date}}` is the computer's local date, `YYYY-MM-DD`. `{{time}}` is the local time, `HHMM`. A folder export uses one timestamp for the whole zip.

Base64 is about a third larger than the binary file, plus the `data:` prefix. The document limit should be higher than the sum of the images.

The end of the settings tab links to the blog, LinkedIn and GitHub.

## Files and network

The plugin reads images that are already in the vault. It does not download internet resources and it does not send the note to any service. There is no account and no telemetry.

On desktop, **Save as…** writes a file at the path you choose. That path can be outside the vault. **Save in the vault** creates a new file inside the vault and does not modify the open note. A folder export creates one `.zip` and does not modify the source notes.

## Development

Node.js 22 or newer is required. Clone `obsidian-flatmd` and enter that folder:

```sh
cd obsidian-flatmd
npm ci
npm run dev
```

`npm run dev` rebuilds `main.js` when the code changes. `main.js` is not part of the repository: it is published only in releases.

Other scripts:

```sh
npm run build
npm run typecheck
npm run lint
npm test
npm run check
```

`npm run check` runs the linter, the type check, the tests, the build and a review of `main.js`.

The tests cover Markdown scanning, path resolution, data URI conversion, size limits, export names, zip entry names and the summary text. They do not launch Obsidian.

To try the plugin while developing, the repository folder can be linked inside `.obsidian/plugins/self-contained-markdown-exporter`. After each build, disable and enable the plugin, or reload Obsidian. Use a test vault, not the main vault.

## Project layout

```text
src/
  main.ts                         commands and coordination
  types.ts                        settings and conversion result
  summary.ts                      final notice text
  vaultPath.ts                    paths relative to the vault
  processors/
    scanMarkdown.ts               references, code and frontmatter
    markdownProcessor.ts          note conversion
    renderImage.ts                data URI, img and links
    resourceProcessor.ts          MIME, Base64 and size
  resolvers/
    referenceResolver.ts          path candidates, without Obsidian
    vaultLookup.ts                adapter for the vault API
  managers/
    clipboardManager.ts
    exportManager.ts
    exportPaths.ts
    folderExport.ts               folder dialog, review and zip save
    progressController.ts
    zipArchive.ts
    zipEntries.ts
  settings/
    settings.ts
    settingsTab.ts
tests/
```

`referenceResolver.ts` does not import Obsidian: it decides which paths are valid and stays inside the vault. `vaultLookup.ts` is the piece that calls `metadataCache` and `vault.readBinary`.

## Compatibility

`manifest.json` declares Obsidian 1.5.0 as the minimum version. The code is type-checked against the `obsidian` package pinned in `package-lock.json`.

Automated tests run on Node.js 22. They do not open Obsidian.

Copying and saving inside the vault are written for desktop and mobile. **Save as…** uses the Electron dialog and is offered only when `Platform.isDesktopApp` is true. On mobile, a folder zip is saved inside the vault instead.

## Known limitations

- It does not download external images. A scheme other than `http`, `https` or a data URI, for example `file://`, is not read.
- It does not embed PDFs, audio, video or other attachments. `![[Another note]]` is left unchanged. A folder zip contains only Markdown notes.
- An image without an extension is embedded only when Obsidian's wiki resolution finds an image file. In Markdown, a loose name is not searched in another folder when the written path does not exist: that avoids embedding a different image that happens to share the name.
- When several files share a name, a wiki reference uses the file returned by `getFirstLinkpathDest`.
- An alias that is only a number, or `widthxheight` with a lowercase `x`, is treated as a size. `![[photo.png|500]]` does not keep `500` as alt text.
- HTML `<img>` tags are not processed, and neither are paths that appear only in frontmatter properties.
- Code blocks indented with four spaces are not recognized. An unclosed fenced block protects the rest of the note. An HTML comment without `-->` is not protected.
- A reference definition is recognized at the start of the document, after a blank line, after a protected block, or next to another definition. The title has to be on the same line. The definition is kept; the image that uses it is replaced with a self-contained image.
- The MIME type comes from the extension. The plugin does not check that the bytes really are that format. HEIC, HEIF and SVG may not render in every Markdown viewer.
- The size limit is checked between images. So is cancel: if you cancel while a file is being read, that read finishes and then the whole operation is discarded.
- The progress notice for one note appears when the note has at least eight references that already look like images: a recognized extension, or external ones. A wiki reference without an extension does not count toward that threshold, even if it later resolves to an image. A folder export shows progress per note from the first note.
- The system clipboard can reject a very large text. The notice shows the size so you can see it beforehand.
- The image file name kept in the source is the file name with its extension, not the folder. It is visible in the Markdown source. It is not printed as a caption under the image.

## Credits

FRXN.

- Blog: https://frxn4fp.gitbook.io/
- LinkedIn: https://linkedin.com/in/frxn
- GitHub: https://github.com/frxn4f/Obsidian-FlatMD

## Contributing

Bug reports and feature requests use the GitHub templates. How to prepare a change is described in [CONTRIBUTING.md](CONTRIBUTING.md). The license is [MIT](LICENSE).
