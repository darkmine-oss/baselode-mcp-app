# Baselode MCP App

This MCP App exposes eight read-only Baselode tools at `/mcp`. Darkmine Pty Ltd runs the ChatGPT integration on Cloudflare Workers. Baselode owns the data loaders, plot defaults, ToolUI components, and controls. The wrapper handles file references, display settings, the host theme, and selection updates to ChatGPT.

## Baselode Local

Baselode Local is a separate skill for ChatGPT and Claude. Both packages use the same Baselode ToolUI components and data adapters as the MCP App. Neither package requires a remote server or a connection to Darkmine.

| Package | Install | Result |
| --- | --- | --- |
| ChatGPT | On the web, open **Plugins → Add ZIP file** where [ZIP uploads are available](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt). Choose the ChatGPT ZIP and use a chat with Python file processing. | Download the interactive HTML and open it in a browser. The viewer validates the data when you open it. |
| Claude | Open **Plugins → Add → Upload plugin**, choose the Claude ZIP, and enable code execution and file creation. | Open the HTML in the side panel or download it to use in a browser. |

Select **Baselode Local** in a fresh chat and ask “Show the built-in 3D block model coloured by Au_gpt.” For your own data, attach a drilling interval CSV and ask for a strip log. Block selections stay in the viewer. 3D requires WebGL 2.

**File privacy.** The chat provider processes the files you attach. The ChatGPT HTML contains a full copy of each input file, even when the view shows a subset. The Claude HTML contains the prepared viewer data, which can include additional columns. Share the HTML only with authorised recipients.

To keep files entirely on your device, extract the ChatGPT ZIP and run the following command from the extracted folder with Python 3. Substitute your own CSV path and grade column. Open `gold.html` locally. Each ZIP includes a README with instructions for running the bundled script directly.

```sh
python3 skills/baselode-local/scripts/render.py histogram-plot --file blocks.csv --options '{"prop":"Au_gpt"}' --output gold.html
```

## ChatGPT MCP attachment access

The Baselode viewer widget in your browser reads files directly from OpenAI and creates visualisations on your device. The [privacy policy](https://baselode.darkmine.workers.dev/privacy), [terms of use](https://baselode.darkmine.workers.dev/terms), and [support page](https://baselode.darkmine.workers.dev/support) are served by the same Worker.

ChatGPT sends the Baselode MCP Server temporary links, file IDs, optional names and MIME types, and view settings such as hole IDs and column names. The Baselode MCP Server forwards links and IDs in widget-only result metadata without downloading, reading, or storing the files. The viewer omits credentials and rejects redirects. Missing links and HTTP 401 or 403 responses can trigger a fresh link request. A failed request displays an error and never substitutes demo data.

The Worker has no attachment storage, application request logs, or enabled Workers observability. Keep raw MCP requests and widget metadata out of logs, traces, and support tickets. Anyone with an unexpired signed link may be able to read a file. OpenAI and Cloudflare policies apply. The widget reports load status and selected settings to ChatGPT. A successful tool response only confirms the handoff.

## Try the ChatGPT MCP tools

After deployment refresh the Baselode connection in ChatGPT, then start a new conversation. Ask for the **built-in demo** explicitly or attach the indicated files. The 3D scene needs WebGL 2. The 3D background and plot templates follow the host theme. The geophysics viewer retains its upstream palette and native control styling.

| Tool | Example prompt |
| --- | --- |
| show_strip_log | Show the DDH001 strip log from demo.csv with lithology, gold, and copper. |
| baselode_scatter_plot | Plot Au_gpt against Cu_pct in plots.csv coloured by lithology. |
| baselode_histogram_plot | Show a histogram of Au_gpt in plots.csv with 5 bins. |
| baselode_box_plot | Compare Au_gpt by lithology in a box plot using plots.csv. |
| baselode_violin_plot | Show Cu_pct by lithology as violins using plots.csv. |
| baselode_ternary_plot | Show Quartz, Feldspar, and Mica in a ternary plot using plots.csv. |
| baselode_3d_scene | Show traces.csv in 3D, coloured by Cu_pct from demo.csv. |
| baselode_geophysics_raster | Display the attached magnetics.json with the magnetic palette and hillshade. |

### Block selection

Ask “Show the built-in 3D block model demo coloured by Au_gpt.” Click a block to open Baselode’s **Block attributes** table. Leave it open and ask “What’s the gold grade of this block?” Click a different block to change the selection. Close the table, press Escape in the scene, or click empty space to clear it.

In clients supporting `ui/update-model-context`, the latest `selectedBlock` contains the block centre, dimensions, and attributes. `blockProperty` identifies the colour field. The model gets only the current row for follow-up questions. The widget does not send the selected block’s data to the Baselode MCP Server. Selection triggers no new chat message or file download. The row has an 8 KiB context budget. Fields that do not fit remain in the table and are counted in `omittedAttributes`. Clearing sets `selectedBlock` to `null` and leaves previous conversation messages intact.

### Fullscreen

All eight views start inline by default. In supported ChatGPT clients, choose **Fullscreen** above the view, then **Exit fullscreen** or use ChatGPT’s own close control to return. ChatGPT determines the space available. The same Baselode component stays mounted when the host resizes the widget. Switching modes requires no new tool call or file download. The standalone preview and inline-only hosts have no fullscreen button.

### Input formats

| View | Maximum file size | Maximum data rows | Maximum columns |
| --- | ---: | ---: | ---: |
| Histogram, box, violin, scatter, and ternary plots | 16 MiB | 50,000 | 40 |
| 3D block model | 16 MiB | 50,000 blocks | 40 |
| Strip logs, 3D traces, and collars | 512,000 bytes | 5,000 | 40 |
| 3D survey stations | 16 MiB | 50,000 | 40 |
| 3D assay intervals | 16 MiB | 50,000 | 256 |

The limits apply to each UTF-8 CSV separately. The header and empty lines do not count as data rows. All columns count, including unused ones. Baselode rejects oversized tables without sampling or truncating them. Export fewer columns or a smaller area if needed. Raster grids have separate limits below.

- Analytics can reuse a block model CSV. Ask for a histogram of `CU` if that is the exact copper header. Keep grouping and measurement fields on the same row. A histogram counts each measured row once, so sub-blocks of different sizes have equal weight.
- Strip logs need a hole ID and measured depth intervals in metres. The adapter recognises from_m and to_m.
- For desurveyed 3D traces use hole_id, x, y, and z in one projected coordinate system. Sorting uses order, then measured depth (md), then file order. Each hole needs at least two distinct points. Use holes to filter by exact ID. Ask for orbit or fly controls.
- For collar and survey pairs, attach both CSVs to the same chat message. Use collars.csv as file (hole_id, easting, northing, elevation) and surveys.csv as survey_file (hole_id, depth, azimuth, dip). Dips are negative down. Baselode uses minimum curvature at survey stations. Supply projected coordinates and elevation in metres. The viewer skips incomplete survey stations and omits holes without two distinct trace points. The subtitle reports omissions. If you request a specific hole without a usable trace, the viewer asks for a valid trace. The adapter does not invent directions or end depths.
- To colour 3D drillholes, attach an assay CSV alongside the traces or the collar and survey pair. Use `assay_file` for intervals with `hole_id`, `from`, `to`, and a numeric grade. The bounds are measured depths in metres. The viewer also accepts `from_m` and `to_m`. Set `assayProperty` to the exact grade header. Baselode applies its own colour scale to the intervals intersecting the displayed holes. Blank grades are skipped and zero is retained. The viewer reads only the interval keys and selected grade into the scene.
- For a 3D block model, use one CSV with centre coordinates x, y, z, positive sizes dx, dy, dz, and a populated attribute. For blocks.csv ask to colour by Au_gpt. The tool uses blockProperty for the exact column name. Scattered blocks expose more faces and can need considerably more memory than a solid grid.
- Geophysics accepts GeoTIFF bytes, Baselode raster JSON, a rectangular numeric CSV grid without headers, or an ER Mapper header in file with its binary in data_file. A grid CSV has pixel coordinates. Grid XYZ point samples before plotting. JSON can be an array, a Baselode raster payload, or an object containing raster. Band numbers start at one. The native viewer exposes palette, stretch, and hillshade controls. File types available for upload depend on the ChatGPT client.
- Each raster file is limited to 16 MiB. Inputs support up to 16 bands, 16 million cells total, and 16,384 cells per side. Baselode reduces larger grids to at most 160,000 displayed cells per band using area means. Display values can differ from full-resolution values.
- The demo trace, collar, survey, and block files are synthetic. magnetics.json is a snapshot of the synthetic example and preset from Baselode's demo-viewer-react/app/src/pages/GeophysicsRaster.jsx. The JSON attachment uses its raster only. Ask for display options explicitly.

### Verification

Run the automated tests and probe below. In ChatGPT, try a 3D demo and rotate the four holes. Ask for the geophysics demo, change the palette, and check the cursor values. Try the built-in 3D demo coloured by Au_gpt. Attach collars.csv, surveys.csv, and demo.csv together and request Cu_pct. Compare the result with the same grade on traces.csv and demo.csv. Switch to fullscreen and back with the palette changed and the 3D scene rotated. Check that both keep their settings. Repeat after refreshing a cached connection. The public Worker root previews a synthetic strip log. The URL fragments `#3d-scene` and `#geophysics-raster` preview the new examples without private data.

## Build from source

Use Node.js 24 or newer, Python 3, Git, and tar. The app needs a local [Baselode checkout](https://github.com/darkmine-oss/baselode) with its JavaScript dependencies installed. For a new setup, run these commands from the app directory.

```sh
git clone https://github.com/darkmine-oss/baselode.git ../baselode
export BASELODE_ROOT="$(cd ../baselode && pwd)"
npm ci --prefix "$BASELODE_ROOT"
npm ci
npm test
```

For an existing checkout, set `BASELODE_ROOT` to its absolute path. The default is `../../darkmine-oss/baselode`. All viewer builds read the revision pinned in `baselode-source.js` with `git archive` and leave the checkout untouched. Fetch the pinned commit if needed. The wrapper tests rebuild the app before running.

Git includes the synthetic CSV and raster inputs used by the demos and tests. The builds recreate bundles, output directories, and plugin archives locally. Keep private files in the ignored `outputs/` directory.

### Build Baselode Local

After installing the build dependencies, run the following command from the app directory to create both host-specific ZIPs in `outputs/`.

```sh
python3 package-local.py
```

For a single ZIP, use `python3 package-local.py chatgpt` or `python3 package-local.py claude`. Add `--output PATH` to choose the filename. The ChatGPT script uses only Python’s standard library. The Claude script runs with Node.js 18 or later. No Cloudflare deployment is needed.

### Edit the plugin descriptions

Edit [plugin-descriptions.json](plugin-descriptions.json) and rebuild the packages. All three listings share the overview, requirements, licence, and source link. Each adds the file-handling notice for its host. The local builder also generates the skill instructions and README for each host. Keep generated ZIPs out of Git.

## Deploy on your Cloudflare account

Older chats can request the exact JavaScript and CSS files from the release that opened the viewer. Before updating an existing Worker, copy any missing files listed in `releasedAssets` in `build.js` from the previous deployment into `dist/assets/`. Check each filename against the first 16 hexadecimal characters of the file’s SHA-384 digest. The build preserves those files. Build the app, check the account, and run a dry run.

```sh
npx wrangler login
npx wrangler whoami
npx wrangler deploy --dry-run
```

Check the account and Workers plan in the Cloudflare dashboard. If several accounts are available, set `CLOUDFLARE_ACCOUNT_ID` to the intended account ID in your shell. The configured name is `baselode`. Pick a different name in wrangler.jsonc if a Worker with that name already exists and must be preserved. Deployment creates or updates that Worker on workers.dev. No custom domain or existing DNS records are needed.

```sh
npx wrangler deploy
```

Append /mcp to the printed HTTPS URL. Substitute your actual hostname in the next command. The probe uses synthetic data and checks initialization, discovery, the widget, asset integrity, CORS, and simulated attachment references for all eight tools.

```sh
npm run probe -- https://YOUR-WORKER.workers.dev/mcp
```

In ChatGPT Plugins choose **Add custom MCP server**, enter that same URL including /mcp, and select **No authentication**. A GET to /mcp returns 405 by design. The root URL displays the demo. If an archive is preferred, run `python3 package-inline.py https://YOUR-WORKER.workers.dev/mcp` and upload the resulting baselode-inline.zip. The archive connects to the deployed Worker.

Choose **Upload plugin archive** to test the listing. The manifest names Darkmine Pty Ltd, links to [darkmine.ai](https://darkmine.ai), and sets **Data & Analytics**. A private install can still display the installing account. The archive and the MCP server share the logo from `assets/baselode.png`. Deploying the Worker does not edit an existing custom listing. For public submissions, [OpenAI uses the selected verified developer identity](https://developers.openai.com/plugins/deploy/submission) for the displayed name.

Start a new chat with the plugin selected. Ask “Use the synthetic demo to plot DDH001 with lithology, Au_gpt, and Cu_pct.” Then attach `demo.csv` and ask “Show DDH002 from the attached CSV.” Try a depth range of 0 to 10 metres with the same file.

## Prepare the ChatGPT directory package

Run the [OpenAI submission checks](https://developers.openai.com/plugins/deploy/submission) against the intended production HTTPS endpoint. Changing a connected server URL later can require support. The same origin serves the viewer, support and policy pages, and synthetic review CSVs.

```sh
mkdir -p outputs/submission
python3 package-inline.py https://baselode.darkmine.workers.dev/mcp --output outputs/submission/baselode-$(node -p "require('./package.json').version").zip
```

The ZIP contains only the root `plugin.json`, `mcp.json`, and the Baselode logo. OpenAI requires the server’s `extensions.com.openai.auth.type` to be `none` for this public endpoint. The base Agent Plugins schema does not describe this OpenAI extension. The [OpenAI authentication instructions](https://developers.openai.com/plugins/deploy/submission#configure-authentication-for-submission) apply when uploading.

1. Approve the policy and support copy, deploy the reviewed build, and check the public links, including the source repository, without signing in. Download the three synthetic CSVs linked from the packaged review cases and confirm the published content matches the reviewed build. No private data belongs in the ZIP or public assets.
2. Run `npm run probe -- https://baselode.darkmine.workers.dev/mcp`. Refresh the custom connection. In fresh ChatGPT conversations on desktop and mobile, run the prompts in `review-cases.json`. Confirm each expected tool and visible result, including the cases where no tool should run. Check both themes, fullscreen where offered, and block selection follow-up. Use only synthetic examples in the video.
3. In [OpenAI Plugins](https://platform.openai.com/plugins), choose the owning organisation and project and the verified Darkmine Pty Ltd identity. Upload the ZIP as a draft. Inspect the listing and the single remote server under MCPs. No reviewer account or login is needed.
4. In Connect, use the portal’s challenge for this host. Set the Worker binding `OPENAI_APPS_CHALLENGE` to the exact single token using the Cloudflare dashboard or the interactive `npx wrangler secret put OPENAI_APPS_CHALLENGE` prompt. [Cloudflare immediately deploys a new version](https://developers.cloudflare.com/workers/configuration/secrets/) when the command runs. The token is public at `/.well-known/openai-apps-challenge` and belongs outside source control and the archive. Confirm the plain-text response matches exactly and select Verify Domain.
5. Check the scan for all eight tools. All are read-only previews of the supplied data or packaged examples. They cannot modify files or contact arbitrary destinations. The viewer embeds no external frames. Resolve required findings before submitting.
6. In Review details, confirm the five positive and three negative cases and release notes. Imported cases are edited in the source package. Provide a reviewer-accessible walkthrough URL in the portal or pass `--recording-url` when building the ZIP. Check the recording without signing in. Review country availability and policy attestations before submitting. Publication is a separate action after approval.

## Rate limits

Cloudflare checks two counters for `/mcp`. Each applies within a Cloudflare location over a 60-second window.

| Counter | Default | Applies to |
| --- | --- | --- |
| `MCP_REQUESTS` | 120 | All requests from the connecting IP, including discovery and malformed requests. |
| `MCP_TOOL_CALLS` | 30 | Calls across all tools for the anonymous `openai/subject` value. Missing or invalid values use the connecting IP. |

The subject is a client hint. Every request also uses the IP counter, even when its subject changes. Clients behind shared network addresses can share the IP allowance. The Worker hashes identifiers before passing them to the counters. It reads one MCP message per POST, with a 65,536-byte limit. Static files and interactions inside an open view use neither counter.

The Worker returns HTTP 429 when a limit is reached and HTTP 503 if a required check is unavailable. Both include `Retry-After: 60`. [Cloudflare’s counters](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) are approximate. Blocked requests still invoke the Worker and count towards its request allowance.

Keep the public binding definitions and thresholds in `wrangler.jsonc`. Use distinct numeric namespace IDs for independent deployments in the same account. Keep deployment tokens in the CI secret store or use Wrangler login. Use [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) for sensitive runtime values. MCP viewing needs no runtime secret. The optional domain verification binding is used only by the challenge route.

## Free plan assessment

The public endpoint is unauthenticated. Check the current [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) and [static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) for your account. The MCP and verification routes run the Worker. The JavaScript, CSS, public information pages, and example files are static assets. The local benchmark cannot establish production CPU or billing. Check CPU time, request volume, and exceeded resources under Workers & Pages → baselode → Metrics.

## Rebuild and test

The checks cover the MCP wrapper, all three plugin packages, and both kinds of self-contained HTML. Baselode maintains the tests for rendering and domain logic.

```sh
npm test
npm run check:worker
python3 bench.py
npx wrangler check startup --outfile dist/startup.cpuprofile
npm start
```

Run `npm run probe` in a second terminal. The local benchmark needs a POSIX system with ps and an available loopback port 18790. It measures the dry-run bundle with workerd using test bindings that allow every request. Use Wrangler dev to test the actual limits. The output is an estimate for repeated requests. After any widget change, rebuild and refresh ChatGPT’s tool discovery so the new resource URI is used.

## Licence

See [LICENSE](LICENSE) for the GNU GPL v3 or later and the additional permission for Darkmine Pty Ltd under Section 7.

Copyright (C) 2026 Darkmine Pty Ltd
