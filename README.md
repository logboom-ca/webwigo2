# webwigo
webwigo - the online Wherigo (c) cartridge emulator

## Acknowledgments & Upstream Attribution

This project is a fork of the original **webwigo** Wherigo cartridge emulator created by **Nicolas Bertin** ([https://github.com/nbertin/webwigo](https://github.com/nbertin/webwigo), Copyright © 2019 Nicolas Bertin).

Key modifications and additions in this fork include:
- **In-Game Audio Playback & `.gwz`/`.gwz.zip` Support**: Fixed `WIGInternal.MediaEvent` argument routing and `ZMedia` refresh in Lua, added extension-based audio/image MIME type resolution and case-insensitive zip lookup in `m_gwz.js`, added `.gwz.zip` archive loading, added browser autoplay-policy unlock/retry, and added Stop Audio controls in the header bar and Emulator titlebar.
- **Developer Map & Movement Tools**: Added a toggleable Click-to-Move (teleport) map control, a collapsible Zones Quick-Jump drawer with live distances, a right-popout Leaflet base-layer selector, persistent map view state, and fixed cartridge start-location centering.
- **Inspector & Event Log**: Added a draggable floating Inspector & Event Log dialog displaying live zones, player coordinates, tasks/inventory/items, JSON diagnostic snapshots, and a bounded, filterable runtime event and console log stream.
- **UI & Emulator Usability**: Made the Emulator dialog resizable, vertically scrollable, and viewport-clamped, added full-window drag-and-drop cartridge loading, fixed RequireJS bootstrap ordering, and added a lightweight PWA service worker and Node/Express server.

## License

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See the [`LICENSE`](LICENSE) file for the full license text.

- **Original Work**: Copyright © 2019 Nicolas Bertin
- **Modifications**: Copyright © 2026 Michael Sweet (with AI-assisted code generation)
