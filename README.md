# BlueGraph

A browser app for drawing graphs of functions, in 2D and 3D, that look like
coloured pencil on paper. Made for elementary and high school students: type
`y = x^2 - 2`, shade the area under it, turn a surface around in 3D, cut a cube
with a plane, and watch it all being sketched by hand.

Claude can draw with it too: BlueGraph runs a local MCP server, so Claude
Desktop or Claude Code can add functions, shade regions and explain what it
drew while you watch in the browser.

Status: 2D graphs, shading and the MCP server work; see
[docs/PLAN.md](docs/PLAN.md) for the roadmap.

Try it online: <https://bluedragon-ctrl.github.io/BlueGraph/> (the app on its
own; drawing with Claude needs the local setup below).

## Getting started

Node 20 or newer.

```sh
npm ci
npm run dev      # the app at http://localhost:5173
```

## Drawing with Claude

The MCP server runs locally over stdio. Build it once (and again after
pulling changes):

```sh
npm run build:mcp
```

- **Claude Code:** start `claude` in this folder. `.mcp.json` registers the
  `bluegraph` server; approve it when asked.
- **Claude Desktop:** `npm run mcp-config` prints the entry for Claude
  Desktop's config file; `npm run mcp-config -- --write` adds it for you
  (keeping a `.bak` of the old file). Restart Claude Desktop.

Then ask, for example, *"Shade the area between x^2 and x + 2."* Claude edits
the scene in maths coordinates (`add_function`, `add_region`, `set_view`, …)
and calls `get_graph` to look at the pencil picture. `export` saves the picture
as PNG or the scene as JSON.

The pencil engine comes from [Vanbot](https://github.com/bluedragon-ctrl/vanbot).

## License

MIT, see [LICENSE](LICENSE).
