# Signal K Symbol Manager

Create and manage a library of symbols for your charts. Waypoints, note markers, etc.

Symbol Manager is a plugin for your Signal K server that acts as both a "symbol resource provider" as well as a web app for building and managing a library of
custom SVG symbols — note markers, waypoints, map pins, flags, status icons —
that symbol-aware Signal K apps (like Freeboard-SK) can display on your charts
and dashboards.

You can:

- start from a built-in template (POI / Flag / Waypoint / Circle / Blank) or
  upload an existing SVG file,
- edit the symbol in a lightweight visual editor — shapes, text, colors,
  outlines, opacity, layering,
- set the anchor point and display scale that map apps use to place the
  symbol on a chart,
- preview the symbol against a sample chart background at the size it will
  actually appear,
- add your own icons to the note and waypoint icon pickers in Freeboard-SK,
- **replace** the built-in icons in consumer apps by giving your symbol an
  alias that names the icon to replace, such as `fsk:marina` for Freeboard-SK's
  marina icon.

## Requirements

- Signal K Server 2.x with the resource provider API.
- Node.js 22.13 or newer (the plugin uses Node's built-in SQLite).
- A symbol-aware consumer app.
  [**Freeboard-SK**](https://www.npmjs.com/package/@signalk/freeboard-sk) is
  the reference consumer app. What this guide says about Freeboard-SK matches
  version 3.6.

## Installing

1. In the Signal K admin UI, open **Apps & Plugins → Store**, search for
   *Symbol Manager* and install **Chart Symbol Manager**.
2. Restart the server. The plugin is on from then on; there is nothing to enable.

If you had installed an earlier version and never saved its settings, updating
turns the plugin on after the next restart. If you had switched it off yourself, it
stays off. To turn it on or off, open **Apps & Plugins → Configuration** and select
**Symbol Manager**.

On servers older than 2.28, these menu items are called **Appstore** and
**Plugin Config**. Before 2.27, **Plugin Config** is in the **Server** menu.

The plugin works without any configuration. It has two optional settings on the
same screen:

- **Default symbol namespace** - the namespace given to new symbols. Leave it at
  `custom`: that is the namespace Freeboard-SK looks in for your own icons.
- **Maximum SVG size (KB)** - larger SVG files are rejected. The default is 256.

## Opening the Symbol Manager

In the Signal K admin UI, choose
**Webapps → Chart Symbol Manager**. You need to be logged in as an admin. The
library is empty the first time you open it.

## The library list

The main screen lists every symbol in your library, with its thumbnail,
name, aliases, roles, tags, description, and per-row actions:

| Action      | What it does                                                                |
|-------------|-----------------------------------------------------------------------------|
| **Edit**    | Open the visual editor on this symbol.                                      |
| **Duplicate** | Copy the symbol. A dialog asks for the copy's **namespace** and **id**, which must not already be in use. The copy starts with that one alias, whatever aliases the original has, and opens in the editor. |
| **Delete**  | Remove the symbol from the library, after a confirmation. This cannot be undone. |

Across the top:

- **Refresh** — re-fetch the list from the server.
- **Upload SVG** — see *Direct upload* below.
- **New** — start a new symbol from a template.

## Creating a symbol from a template

**New** opens the template picker:

| Template     | What it gives you                                                        |
|--------------|--------------------------------------------------------------------------|
| **POI**      | A "Point of Interest" symbol: a colored note marker in the style Freeboard-SK uses. The fill color of the body is editable. Has a defined "body area" — any SVG you import drops into it automatically. |
| **Flag**     | A flag-on-a-staff marker. The anchor sits at the base of the staff.       |
| **Waypoint** | A classic map-pin teardrop with a center dot. The anchor sits at the tip. |
| **Circle**   | A plain circle with an editable fill color, anchored at its center. Like POI, it has a "body area" that imported SVGs drop into. |
| **Blank**    | An empty 48×48 canvas — build a symbol from scratch.                     |

Pick one and the editor opens with the template's default shape, default
roles, and (for map-marker templates) a sensible default scale and anchor.
To pick a symbol for notes or waypoints it needs the `note` or `waypoint` role.
**POI** and **Circle** start with both. **Waypoint** has no `note` role, **Flag**
has neither, and **Blank** has no roles and no scale, so tick the roles and set the
scale yourself (see [Symbol-wide properties](#symbol-wide-properties)).

## The editor

The editor is laid out in two columns:

```
┌──────────────────────────┬─────────────────────┐
│         toolbar          │      Preview        │
├──────────────────────────┤   (chart sample)    │
│                          │                     │
│         canvas           ├─────────────────────┤
│   (drawing area, with    │  Roles, tags &      │
│    chequerboard back-    │  map-marker         │
│    ground showing the    │                     │
│    SVG bounds)           │  - or -             │
│                          │                     │
├──────────────────────────┤  Shape (when a      │
│    Symbol properties     │  shape is selected) │
│    (aliases, name...)    │                     │
└──────────────────────────┴─────────────────────┘
```

In a narrow window the columns stack into one. While a shape is selected, its
properties replace the symbol-wide ones.

### Toolbar

| Button | What it does                                                       |
|--------|--------------------------------------------------------------------|
| ▭      | Adds a rectangle                                                   |
| ◯      | Adds a circle                                                      |
| ╱      | Adds a line                                                        |
| →      | Adds an arrow                                                      |
| T      | Adds a text box                                                    |
| ⬠      | Polygon / polyline (see *Drawing polygons*).                       |
| Import | Add another SVG file as a shape inside the symbol.                 |
| ↶ Undo | Undo the last change (also Cmd/Ctrl-Z).                            |
| Zoom   | Slider — zooms the editor view only (does not change the symbol).  |

### Selecting and editing shapes

- **Click** a shape to select it. Its properties appear on the right.
- **Click again** in the same spot to cycle through shapes stacked on top of
  each other — useful when one shape is hidden behind another.
- **Drag** a selected shape to move it; drag its handles to resize or
  rotate.
- **Backspace** / **Delete** removes the selected shape.
- **Cmd/Ctrl-Z** undoes the last change.

### Drawing polygons

Click **⬠** button, then:

1. Click each vertex on the canvas. A dashed rubber-band line follows the
   cursor.
2. **Double-click** to finish as an open polyline (good for tracks /
   strokes).
3. Or **click the start point** (highlighted with a small circle) to close
   the shape — a closed polygon takes a fill color.
4. **Esc** cancels the drawing.

### Setting the anchor

The blue ⊕ marker on the canvas is the **anchor point** — the pixel that
consumer apps will place at the actual chart location. Drag the marker to
move the anchor; the **Anchor X** / **Anchor Y** fields update as you drag. They
are in pixels of the source image, measured from its top-left corner. The marker
is editor-only and is not written into the saved SVG. Instead, it is saved in the
symbol's "Map-marker metadata".

For a pin or a flag, put the anchor at the tip that marks the spot. For a symbol
the app rotates, such as a vessel, put it at the point the symbol should turn
about, usually the center.

### Importing another SVG into the symbol

**Import** prompts for an SVG file, sanitizes it, and drops it onto the
canvas as a new shape group. When you're creating a symbol from the **POI** or
**Circle** template, the import is automatically scaled and centered into the
template's "body area". Otherwise, the import drops in centered, at half the
size of the symbol.
After import you can move and scale it like any other shape.

For POI and Circle, a **Fit into body** button in the right-hand panel re-runs
the auto-fit on the selected shape. The body area is only known while you are
creating the symbol: once you have saved it and opened it again with **Edit**,
imports are centered and the button is gone.

### Zooming and panning

- The **Zoom** slider shows the view percentage. The minimum zoom is the
  size at which the whole symbol fills the editor (typically a few hundred
  percent); the maximum is 3000%.
- When zoomed in, scrollbars appear inside the canvas frame. Drag them to
  pan.
- **Shift + click-drag** anywhere on the canvas pans the view.
- **Mouse wheel / two-finger trackpad scroll** also pans (vertical wheel by
  default, **Shift + wheel** to pan horizontally).
- Zoom changes only how the editor *looks*. The saved symbol is unaffected.

### Shape properties

Selecting a shape shows controls for that shape:

- **Text** field and **Font** picker (for text shapes).
- **X / Y / W / H** in source pixels.
- **Fill** and **Outline** color pickers (with a *none* button for
  transparent fill), and **Outline width**.
- **Opacity** slider, 0–100 %.
- **Bring forward** / **Send backward** for stacking order.
- **Fit into body** (only while creating a symbol from the POI or Circle
  template).
- **Delete shape**.

### Symbol-wide properties

With nothing selected, the editor shows whole-symbol metadata. If a shape is
selected, click an empty part of the canvas to get back to it:

- **Aliases** - the names apps use to find this symbol, one per row, each made of
  a **Namespace** and an **Id**. Every symbol needs at least one. Use **+ add
  alias** to give the symbol another name, and **remove** to take one away. As
  you type, the table suggests the icon names it knows for Freeboard-SK (`fsk`)
  and Binnacle (`binnacle`); picking one fills in both boxes. See
  [Aliases and replacing built-in icons](#aliases-and-replacing-built-in-icons).
- **Name** - Human readable name
- **Description** - Human readable description
- **Roles** - checkboxes describing what the symbol is *for*. The ones
  tagged with a **chart** badge (`note`, `waypoint`, `map-marker`) mean the
  symbol will be placed on a chart, which makes **Scale** and **Anchor**
  required. Freeboard-SK offers your `custom` symbols in its note icon picker if
  they have the `note` role, and in its waypoint icon picker if they have the
  `waypoint` role.
- **Tags** - free-form keywords for search / filtering.
- **Map-marker metadata** - **Scale**, **Anchor X** and **Anchor Y**. The box
  turns amber and is labelled *required* when any chart-role checkbox is
  ticked.
- **GPX mapping** - optional **GPX Type** and **GPX Sym** free-form text.
  These record how the symbol maps to the `<type>` and `<sym>` fields of a
  GPX waypoint, so a symbol-aware app can pick this symbol when importing a
  GPX file (or write these values back when exporting). Leave them blank if
  the symbol has no GPX equivalent.

### Preview

The preview pane shows the symbol against a sample nautical chart
background, at the displayed size a consumer app will normally use:

```
displayed width  = source SVG width  × scale
displayed height = source SVG height × scale
```

The **Scale** slider edits the symbol's scale metadata directly (it's not
just a preview zoom). The *reset* link puts it back to the default (0.65,
matching Freeboard's POI scale).

Freeboard-SK sets the size of a few symbols itself and ignores their scale: your
own vessel, and the ocean and tidal current arrows.

### View / edit SVG source

The **View / edit SVG source** link drops down a textarea with the raw SVG
for the current canvas. You can hand-edit and click **Sanitize & apply to
canvas** to push your edits back into the editor. The text is sanitized
first, so any script / external reference / disallowed element is stripped
before it lands on the canvas.

The `width` and `height` in the source set the size of the symbol. When they change,
the anchor keeps its place relative to the image: in the center it stays in the
center, and on the bottom edge it stays there. If you only add room around the
drawing, or change its proportions, check that the anchor is still where you want it.

### Saving

**Save** sanitizes the SVG, checks that no other symbol uses the same aliases and
that map-marker symbols have a scale and anchor, and writes the symbol to the
library. Reload Freeboard-SK in your browser to see new and changed symbols: it
reads the library when it starts.

## Direct upload (bypassing the editor)

The visual editor handles a focused set of SVG features. If you have a
complex SVG (gradients, filters, intricate paths) that the editor would
normalize away, use **Upload SVG** from the library list to add the file
directly. You'll be asked to fill in the metadata in a small form. The file is
sanitized and its drawing is stored as it is, with no editor round-trip. If the file
doesn't give its size in pixels, the size is added.

- The alias and name are filled in from the file name. No roles are ticked, so
  tick `note` or `waypoint` if you want to pick the symbol in Freeboard-SK.
- The scale starts at 1 and the anchor at the center of the image. Change the
  anchor if another point should sit on the position, such as the tip of a pin.
  If the preview is too big, type a smaller scale, such as 0.1.
- Symbols uploaded with version 1.3 or earlier may have no anchor, and are then
  drawn off their position. To fix one, open it with **Edit**, which fills in the
  center, check the scale (its size on the chart can change), and **Save**. If it is
  a complex SVG, delete it and upload it again instead.
- Sanitizing removes scripts, links to other websites, and embedded fonts, so
  convert text that needs a special font to paths first. Pictures the SVG links to
  as separate files are not shown; embed them in the SVG instead.
- **Edit** always opens the visual editor, even for an uploaded symbol, and saving
  there rewrites the SVG. Set all the aliases and other metadata in the upload
  form. To change a complex symbol later, delete it and upload it again.

## Aliases and replacing built-in icons

Apps find a symbol by its **aliases**. An alias is a **namespace** and an **id**,
written `namespace:id`, for example `custom:dive-flag`. The namespace decides
what an app does with the symbol. Freeboard-SK uses two:

| Alias         | Example            | What Freeboard-SK does                                      |
|---------------|--------------------|-------------------------------------------------------------|
| `custom:<id>` | `custom:dive-flag` | **Adds** your symbol to the note and waypoint icon pickers. |
| `fsk:<id>`    | `fsk:dive-site`    | **Replaces** its built-in icon that has that id.            |

New symbols get a `custom` alias. That alone never replaces a built-in icon, even
if the ids match: `custom:marina` is an extra icon in the pickers, and
Freeboard-SK's own marina icon stays as it was. To replace it, the symbol needs
the alias `fsk:marina`.

One symbol can have several aliases. With both `custom:dive-flag` and
`fsk:dive-site`, it is an extra icon and a replacement at once.

**To replace a built-in Freeboard-SK icon:**

1. Find the id of the icon in the table below, for example `marina`.
2. In the Symbol Manager, create a symbol, or **Edit** one you already have. For a
   detailed SVG you uploaded, delete it and upload it again with the new alias
   instead, because saving in the editor rewrites the drawing.
3. In the **Aliases** table, click **+ add alias** and type the id in the new
   row's **Id** box. Pick the `fsk` entry from the suggestions, or type `fsk` in
   the **Namespace** box yourself. If you don't also want the symbol as an extra
   icon, remove its `custom` alias.
4. Check the **Scale** and **Anchor**, then **Save**.
5. Reload Freeboard-SK in your browser.

Your symbol now replaces that icon on the chart and in the icon pickers,
including on notes and waypoints you already have. Turn on **Show all symbols** in
Freeboard-SK's icon picker if you want to use the original icon for a particular
note or waypoint.

These are some of the icons you can replace:

| Icon                     | Ids                                                          |
|--------------------------|--------------------------------------------------------------|
| Notes and waypoints      | `anchorage`, `boatramp`, `bridge`, `dive-site`, `dock`, `fuel`, `hazard`, `marina`, ... |
| Default waypoint marker  | `waypoint`                                                   |
| Your own vessel          | `vessel-self`                                                |
| AIS vessels              | `ais_active`, `ais_cargo`, `ais_fishing`, `ais_passenger`, `ais_tanker`, ... |
| Aids to navigation       | `real-port`, `virtual-port`, `real-starboard`, `virtual-starboard`, ... |
| Routes                   | `route-start`, `route-waypoint`, `route-end`                 |
| Wind and current arrows  | `windIndicator-arrow`, `oceanCurrentIndicator-arrow`, `tidalCurrentIndicator-arrow` |

Freeboard-SK's
[custom map symbol guide](https://github.com/SignalK/freeboard-sk/blob/master/docs/freeboard/freeboard-symbol-support.md#overridable-id-reference)
has the full list, and explains how to draw the ones with special rules, such as
your own vessel and the current arrows.

A few notes:

- An alias can belong to only one symbol. If another symbol already has
  `fsk:marina`, **Save** tells you so; remove the alias from that symbol first.
- Ids are case-sensitive, and must match the app's id exactly.
- Namespaces and ids can use letters, digits, underscores and dashes. An id must
  start with a letter or digit. The namespace `default` is reserved.
- `vessel-self` is used when Freeboard-SK's **Vessel icon** setting is **From vessel
  hull type** (the default) or **Default vessel symbol**. If you picked a specific
  shape there, such as **Catamaran**, Freeboard-SK draws that shape instead.
- Changing a symbol's aliases later can affect notes and waypoints that use it. A
  note saved with `custom:dive-flag` needs a symbol that still has that alias.
- Other apps have their own namespaces. Check the app's documentation for the
  aliases it looks for.
- Symbols made with version 0.5 have a `user` alias, such as `user:dive-flag`, and
  Freeboard-SK does not offer those in its pickers. Add a `custom` alias to each
  one you want to pick, and check that the plugin's **Default symbol namespace**
  setting says `custom`.

## Where things are stored

Symbols and the SQLite metadata index live under your Signal K plugin data
directory:

```
<signalk-data-dir>/plugin-config-data/signalk-symbol-manager/
   symbols.sqlite       # names, aliases and other metadata
   assets/<uuid>.svg    # the SVG files themselves
```

Each SVG file is named after an internal identifier that never changes, so
editing a symbol's aliases does not rename its file.

To back up your library, stop the server and copy that whole directory. To start
fresh, stop the server, delete it, and restart.

## Limitations

- The visual editor is intentionally small and focused on map-marker
  symbols. For anything that would tax it, use **Upload SVG**.
- Symbol creation, edits, and deletes go through the manager UI and require
  Signal K **admin** access. Reading symbols is public if your server
  allows read-only resource access.
- The plugin does not generate native S-57 / ENC chart-portrayal catalogs —
  that's a future enhancement.

## License

Apache-2.0 — see [LICENSE](LICENSE).
