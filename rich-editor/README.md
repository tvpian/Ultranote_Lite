# Shared visual editor

The app and Chrome extension both use the committed bundle in `chrome-extension-agent-capture/blocks.js`. The bundle runs locally without a CDN. The block styles live alongside it in `blocks.css`. A normal UltraNote install does not require a separate build.

To change the editor, edit `index.js` here and run the following from the repository root.

```sh
npm ci --prefix rich-editor
npm run build --prefix rich-editor
npm test
python3 tests/panel-browser.py
python3 tests/workspace.py
```

The build includes dependency notices. Commit the generated bundle with its sources. The authenticated asset allowlist in server.js and the Chrome ZIP allowlist in extension-download.js must both include the bundle and its stylesheet.

ProseMirror handles transactions, selection and history. Each line maps to a block. The inline parser uses a restricted set of Markdown rules. If a parsed line would serialize differently, the editor keeps its literal syntax. It never executes raw HTML or fetches arbitrary image URLs. Inline images use the existing authenticated attachment routes. The browser app adapter in visual-editor.js passes changes to each original field. The sidebar uses its existing session draft, save and revision checks.
