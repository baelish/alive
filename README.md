# alive

A real-time status dashboard. Track the health of services, cron jobs,
or anything you can script a health check for — displayed as a live, auto-updating
grid of coloured tiles in a browser.

## How it works

Everything on the dashboard is a **box** — a coloured tile representing one thing
you want to monitor. External scripts post status updates to the REST API;
the dashboard updates instantly in any open browser via server-sent events (SSE),
with no polling or page refresh required.

### Box statuses

| Status | Meaning |
| :----: | :------ |
| `grey` | Unknown |
| `green` | OK |
| `amber` | Warning |
| `red` | Error |
| `noUpdate` | No update received within the configured time window |

### Box sizes

Boxes can be sized from smallest to largest:
`dot`, `micro`, `dmicro`, `small`, `dsmall`, `medium`, `dmedium`, `large`, `dlarge`, `xlarge`.

### Box details

Click a tile to open its details drawer. Status Details shows the box's current
settings; Latest update and Event log show only timing fields supplied with
each request. See [drawer behaviour](docs/dashboard-drawer.md) for examples,
the creation-history rationale, and verification notes.

### Filtering

The sliders button in the status bar opens the filter menu; press `/` to open
it with the search box focused. Search and status filters combine, and the
status counts only include boxes that match the search.

| Search | Shows boxes whose |
| --- | --- |
| `ferret` | name or display name contains "ferret" |
| `name:ferret` | name or display name contains "ferret" |
| `id:db-` | ID contains "db-" |
| `message:"disk full"` | latest message contains "disk full" |
| `team:platform` | `team` info label contains "platform" |
| `team:` | info has a `team` label |

Matching ignores case, quotes group words, and every term must match. Info
labels called `name`, `id` or `message` cannot be searched. The search is kept
in the address (`/?q=team:platform`) so a filtered view can be bookmarked.
Press Enter to close the menu, Escape to clear the search.

Shortcuts, when the search box is not focused: `g`, `e` (grey), `a` and `r`
show one status, Shift adds or removes one, `l` shows all statuses and `c`
clears every filter, search included. Press `?` (or use the link at the foot
of the filter menu) for a list of every shortcut.

### Display settings

The cog button in the status bar (or `s`) opens display settings.

**Theme** is Auto, Light or Dark. Auto follows the browser's or system's
dark mode preference, and is light when there is none; Light or Dark override
it. Add `?theme=light`, `?theme=dark` or `?theme=auto` to the address to
override the saved choice.

**Status signs** (on by default) mark amber, red and grey boxes with a shape
and symbol in the bottom-right corner (! in a triangle, a cross in a diamond,
? in a ring; dots show just the symbol), so status does not rely on colour
alone, which helps colour-blind viewers. Green boxes carry none. Add
`?signs=on` or `?signs=off` to the address to override the saved choice.

**Coloured boxes** fills each box with its status colour instead of only the
bar at the top, and the status bar with its connection state (green while
live, red when disconnected).
The choice is saved in the browser's local storage (no cookie, and nothing is
sent to the server), so it lasts across visits on that browser. To set it for
a shared screen without touching its storage, add `?boxes=filled` or
`?boxes=plain` to the address; that overrides the saved choice. With the menu
open, `t` changes the theme (`s` then `t`), `c` switches coloured boxes on
or off (`s` then `c`) and `i` switches status signs (`s` then `i`); with it
closed, `c` clears the filters.

## Running

```bash
alive [OPTIONS]
```

| Flag | Default | Description |
| :--: | :-----: | :---------- |
| `--port` / `-p` | `8080` | Dashboard port |
| `--api-port` | `8081` | API port |
| `--data-path` / `-d` | `$HOME/.alive/data` | Where box state is persisted |
| `--static-path` | `$HOME/.alive/static` | Where static files are served from |
| `--default-static` | | Use built-in CSS/JS instead of files on disk |
| `--run-demo` | | Run a self-contained demo using a temporary directory |
| `--debug` | | Enable debug logging |

### Docker

Build the image without reusing Docker build layers:

```bash
docker build --no-cache -t alive:latest .
```

Run it with a named volume for persisted box data. The `--rm` flag removes the
container automatically when it stops; it does not remove the image or the
named data volume.

```bash
docker run --rm --name alive \
  -p 8080:8080 \
  -p 8081:8081 \
  -v alive-data:/data \
  alive:latest
```

The Docker image enables `--default-static` by default, so the CSS and
JavaScript embedded during the image build are copied into the container's
static directory and current frontend changes are used after rebuilding.

Check the running container and endpoints:

```bash
docker ps
curl http://localhost:8081/health
curl http://localhost:8081/api/v1/boxes
```

To stop and remove an existing container before recreating it:

```bash
docker rm -f alive
```

To remove stopped containers and unused images later:

```bash
docker container prune
docker image prune
```

### Demo mode

```bash
alive --run-demo
```

Starts with example boxes pre-populated, using a temporary directory — no setup required.

## Releases

Start a release from **Actions → Release → Run workflow** on `master` and enter a
version such as `v1.2.3`. The workflow creates the tag, builds Linux, macOS, and
Windows archives for amd64 and arm64, generates SHA256 checksums, and prepares a
draft GitHub Release. Review and publish the draft when it is ready. See the
[release guide](docs/releases.md) for the full process and recovery details.

This phase publishes GitHub release artifacts only; container registry
publishing is not configured yet. The existing `create-new-version` script
remains available for the current Docker image release process.

Every pull request also runs zizmor against the GitHub Actions workflows and
Gitleaks against the repository history.

## API

See the [API reference](docs/api.md) for endpoint behavior, schemas, response
codes, and request examples. The dashboard and API each expose `/health` on
their own ports: dashboard `8080`, API `8081` by default.

## Go client

A Go client package is included:

```go
import "github.com/baelish/alive/client"

c := client.NewClient("http://localhost:8081")
c.CreateBox(box)
c.GetAllBoxes()
c.GetBox("my-service")
c.ReplaceBox(box)
c.DeleteBox("my-service")
```

## State persistence

Box state is saved to disk every minute and on shutdown. On startup,
state is restored from the data file so boxes survive restarts.

## Examples

The `examples/` directory contains shell scripts showing common usage patterns
including SSL certificate checks, DNS tests, connectivity checks, and ad-hoc job monitoring.
