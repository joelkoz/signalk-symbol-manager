# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.5.0]

### Security
- The visual editor now uses Fabric.js 7.4, which fixes two vulnerabilities in the
  SVG it writes (GHSA-hfvx-25r5-qc3w, high, and GHSA-w22m-hvvm-xmwx, moderate). In
  earlier versions a specially made SVG could put a script into the editor's
  output. In our tests it never ran, and saving removed it or was refused. Symbols
  already in the library do not need to be saved again.

### Changed
- Typing on the canvas to edit a text label now keeps the label's left edge in
  place. It used to grow in both directions from the center, as it still does when
  you use the **Text** field.
- Gradient colors in a saved symbol are now written as `rgba(...)`, instead of a
  color and a separate opacity. Browsers draw them the same way.

### Fixed
- A text label no longer moves when you open a symbol in the editor and save it. It
  used to move right by half its width, and up a little, on every save, even if you
  changed nothing. This also applies to a file you import and to edited SVG source.
  **Labels that earlier saves have already moved stay where they are now; you have to
  put them back by hand.**
- A label with several lines keeps its lines when it is opened again. They used to be
  joined into one. Spaces at the start or end of a label, and double spaces, are kept
  too.
- Underlines no longer get thicker with every save.
- **View / edit SVG source** now uses the size in the source you apply. The editor
  used to keep the old size, so a drawing that was made bigger was cut off. The
  anchor keeps its place relative to the image: in the center it stays in the center,
  and on an edge it stays on that edge. Undo brings the old size back.
- **Fit into body** works after you apply edited SVG source to a POI symbol. It used
  to make the shape far too small, even if you had changed nothing in the source.
- Dragging a box around shapes no longer selects the anchor marker with them. Moving
  such a selection moved the marker on the canvas but not the saved anchor, and Undo
  could then put the anchor in the wrong place.
- SVG source that can't be loaded, or has no shapes, no longer empties the canvas.
- Alias suggestions now match the icons Freeboard-SK can replace: `fsk:ais_fishing`,
  `fsk:default` (notes that have no icon), `fsk:vessel-self-right` and
  `fsk:vessel-self-left` are added. `fsk:diver-down`, which isn't a Freeboard-SK
  icon, is removed.
- A symbol with a clip path that refers to itself no longer freezes the editor. Nor does
  one that uses the same clip path on a shape and on the group around it.
- A clip path inside another one is kept when you save. Saving used to drop the inner one
  without a warning, and a symbol in which the shape inside a clip path has a clip path
  of its own gave an error instead of opening.
  Fabric.js can't show a few rare combinations, such as a clip path with several shapes
  that is clipped itself; those symbols still can't be edited.
- Text used as a clip path keeps its position when you save.
- If a symbol can't be loaded into the editor, because its file is damaged for example,
  **Save** and the drawing tools are now turned off. Saving used to replace the symbol
  with an empty one.

## [1.4.1]

### Security
- Updating the plugin no longer leaves it using dependency versions with known
  vulnerabilities. An update to 1.4.0 kept older copies of `proxy-addr`
  (critical), `body-parser`, `qs` and `@xmldom/xmldom` that were already
  installed. The plugin no longer depends on Express, which brought in the first
  three, because Signal K Server provides what it was used for. `@xmldom/xmldom`
  must now be 0.9.12 or newer. Another installed plugin that uses Express may
  still keep its own copies.

## [1.4.0]

### Added
- Alias suggestions for six more Binnacle icons: `binnacle:waypoint` (its default
  waypoint marker), `binnacle:services`, `binnacle:ramp`, `binnacle:navaid`,
  `binnacle:structure` and `binnacle:generic`.

### Changed
- The plugin is now enabled by default, so a new install works after the server
  restart with no visit to the plugin configuration screen. An existing install
  whose settings were never saved is also turned on; one that was switched off
  stays off.
- README brought up to date with the current plugin and Freeboard-SK 3.6. The
  instructions for replacing a built-in icon now use an `fsk:<id>` alias (the old
  ones did not work), and the Aliases table, the Circle template, the `custom`
  default namespace and the storage paths are documented.
- The declared Node.js requirement is now 22.13 instead of 22.5. The plugin
  cannot load on 22.5 to 22.12, where Node's built-in SQLite is behind a flag.

### Fixed
- Symbols no longer disappear from Freeboard-SK and other apps after the
  plugin's settings are saved, or after it is switched off and on again.
  Previously they stayed missing until the server was restarted.
- **Upload SVG** now fills in the center of the image as the anchor, and a scale
  of 1. The anchor used to be left empty, so the symbol was drawn off its
  position. The example numbers in the empty Scale and Anchor boxes, which looked
  like real values, are gone. To fix a symbol uploaded earlier, open it with
  **Edit**, check its scale and save it, or delete it and upload it again.
- An uploaded SVG that doesn't give its size in pixels now gets one, so it has the
  same size in the preview, the editor and on the chart.
- Saving with only one of the two Anchor boxes filled in now shows an error. The
  empty one used to be saved as 0.
- SVG sanitizing now also removes links to outside files that are written without
  `https:` (such as `//example.com/a.png`) or with unusual spelling. Symbols
  already in the library are not changed until they are saved again.

## [1.3.0]

### Changed
- Declare the `signalk-category-plotter-extensions` App Store category, so the
  plugin is listed under "Plotter Extensions" and is discoverable by plotter
  hosts that search npm for installable extensions. No code change.
- Replace the unrecognized `signalk-category-chart-utility` keyword with the
  App Store's `signalk-category-utility` category.

## [1.2.1]

### Fixed
- Packaging: the `prepare` build no longer writes to stdout, which had corrupted
  the JSON emitted by `npm pack` under npm 10 (Node 22) and caused a false
  "entry point missing from the package" CI failure. No runtime change — the
  1.2.0 package itself was complete and installable.

## [1.2.0]

### Added
- Alias autocomplete now suggests the Freeboard-SK meteo wind-barb symbol names
  (`fsk:real-weatherStation-5` … `-75` and their `virtual-` counterparts), so a
  user can override an individual barb glyph. The base `weatherStation` windsock
  aliases remain listed for the calm / no-wind symbol.
- Alias autocomplete now suggests the Freeboard-SK wind-direction and
  ocean/tidal current flow arrow names (`fsk:windIndicator-arrow`,
  `fsk:oceanCurrentIndicator-arrow`, `fsk:tidalCurrentIndicator-arrow`), so
  those overridable map-marker symbols can be picked instead of typed.

### Fixed
- `package-lock.json` is back in sync with the declared `express` dependency,
  so `npm ci` (and therefore CI) succeeds again.

## [1.0.0]

### Added
- Alias autocomplete: typing in a symbol's `namespace:id` alias field now
  suggests known vendor aliases (Freeboard-SK and Binnacle symbol names),
  making it easier to align managed symbols with the consumers that look them
  up.

## [0.6.3]

### Added
- "Circle" starter template: a Binnacle-style circle marker with a white fill,
  blue outline, and a center anchor. Editable fill color, and imported SVGs are
  sized to fit inside the circle (like the POI body box).
- SignalK plugin-CI workflow (`.github/workflows/signalk-ci.yml`) that runs the
  shared cross-platform test matrix.
- This changelog.

### Changed
- The editor's "Fit into POI body" action is now "Fit into body" — it applies to
  any template with an import body box (POI and Circle).

### Fixed
- Importing an SVG no longer auto-selects the added object, so the symbol
  metadata panel (aliases, roles, tags) stays visible after import.
- Declare `express` as a runtime dependency. The plugin requires `express` to
  register its HTTP API/asset routes; it was previously resolved only
  transitively from signalk-server, so the plugin failed to load when installed
  standalone (for example in the Signal K plugin registry, which installs
  plugins on their own).

## [0.6.2]

### Changed
- Symbol references support multiple `namespace:id` value pairs and allow
  hyphens in the namespace.
- Symbols refactored to a UUID + alias model; symbol-resolution strategy
  clarified.

## [0.5.0]

### Added
- Initial public release: create and manage chart symbols (icons for waypoints,
  notes, etc.). Registers a read-only `symbols` resource provider and ships a
  Signal K WebApp SVG editor served at `/signalk-symbol-manager/`.
- App-store screenshots and admin-styled UI.
