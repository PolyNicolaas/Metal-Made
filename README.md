# Metal Made

Turns a part designed in Shapr3D into checked gcode for a Pocket NC desktop mill. It runs as a [web app](https://polynicolaas.github.io/Metal-Made/) and as a [desktop app](https://github.com/PolyNicolaas/Metal-Made/releases/tag/desktop) for Mac and Windows, which also talks to the mill.

**Status:** opens STEP, 3MF and STL files, checks the part's size against the mill, plans the cut for one or more tools, writes them into one gcode file and runs it in a simulator. A job without problems can be saved. A camera can check the blank against the hand measurements. Nothing has been cut on a real mill yet.

**Limits:** a job with several tools can be planned and simulated, but not saved until a tool change has been tested on that mill. The app makes a small program for that test, which cuts nothing. The web version can't reach the mill, so it shows those parts grayed out. The desktop app reads the mill's state and sends files to software version 4. It has only been tried with a pretend mill, and it can't start, pause or stop a cut yet.

## Run it

Needs Node 22.12 or later.

```sh
npm install
npm run dev     # open the app on your computer
npm run desktop # build everything and open the desktop app
npm run check   # types, tests and a full build
```

## Where things are

| Folder | What it holds |
| --- | --- |
| `catalog/` | Mills, holders, tools and materials, one JSON file each |
| `packages/catalog` | Reads and checks the catalog |
| `packages/import` | Turns a STEP, 3MF or STL file into one kind of part |
| `packages/advice` | Works out what suits a part, such as whether the mill can reach it |
| `packages/job` | The person's choices and measurements, and what follows from them |
| `packages/toolpath` | Plans the cuts. `rules.json` holds its clearances and tolerances |
| `packages/gcode` | Writes a plan as gcode, the way the mill's catalog file says |
| `packages/simulator` | Runs finished gcode on a simple copy of the mill and looks for collisions |
| `packages/camera` | Calibrates a camera, finds the blank in its pictures and compares it with the hand measurements, and the finished part with the design. `sheets.json` holds the printed markers, `rules.json` its tolerances |
| `packages/connections` | What an app must provide: storage, mill, camera and a place for pictures |
| `packages/mill-link` | Talks to a mill's own server: reads its state, sends a file and reads it back. The commands for each software version are in the mill's catalog file |
| `apps/desktop` | The web app in its own window, with the link to the mill |
| `apps/web` | The web app. Its name, links and on-screen text are in `src/config` |
| `licences/` | Licence texts of packages that don't bring their own |
| `checks/` | Tests that keep the rules below |

## Rules the checks enforce

- Names, limits and addresses of mills, tools and materials live in `catalog/`, not in code.
- Every catalog value has a unit and a source: published, measured or a guess.
- A package only uses what its `package.json` lists. Shared packages can't use browser features or depend on an app.
- A plan with a problem never becomes gcode.
- The simulator reads only the text of the gcode, never the plan. The gcode can be saved only when it finds no problem.
- The gcode stops for the person at every tool change and after every turn of the table, and applies the length of the new tool before it moves down.
- A later tool only cuts what the earlier ones left. A shank thicker than its cutter stays clear of the part.
- Only a job without guessed numbers can be sent to the mill, and only while the mill is idle. Nothing in `packages/mill-link` makes the mill move.

## Desktop app

Set `MILL_HOST` to connect to a mill at another address than those in its catalog file. The page inside has no access to the computer beyond watching the mill and sending it a file. Every merge to `main` builds new downloads.

## Camera check

Under Setup, "Check with a camera" has a practice mode with a pretend camera and mill. The camera only says when to measure again. It never changes a number in the job. Under Make, the same camera keeps pictures during the cut and compares the finished part with its design, which is a rough check that can miss a millimetre. Pictures stay in the browser. It has been tested on simulated pictures, not yet with a real camera.

[js-aruco2](https://github.com/damianofalcioni/js-aruco2) (MIT) finds the printed markers.

## Add a mill, tool or material

Copy a file in `catalog/`, change its values and name it after its `id`. The app picks it up by itself, and `npm test` says what is missing or wrong.

## STEP files

[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1) reads them. It is a separate 3 MB download that starts only when a STEP file is opened. `src/config/import.json` sets how closely curves are followed.
