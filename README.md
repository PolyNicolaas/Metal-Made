# Metal Made

Turns a part designed in Shapr3D into checked gcode for a Pocket NC desktop mill. The web version comes first. A desktop app that talks to the mill directly will reuse the same modules.

**Status:** opens STEP, 3MF and STL files, shows the part in 3D and checks its size against the mill. Planning the cut and writing gcode come next.

**Limits:** a job uses one tool until a tool change has been tested on a real mill. The web version can't reach the mill, so it shows those parts grayed out.

## Run it

Needs Node 22.12 or later.

```sh
npm install
npm run dev     # open the app on your computer
npm run check   # types, tests and a full build
```

## Where things are

| Folder | What it holds |
| --- | --- |
| `catalog/` | Mills, holders, tools and materials, one JSON file each |
| `packages/catalog` | Reads and checks the catalog |
| `packages/import` | Turns a STEP, 3MF or STL file into one kind of part |
| `packages/advice` | Works out what suits a part, such as whether the mill can reach it |
| `packages/connections` | What an app must provide: storage, mill and camera |
| `apps/web` | The web app. Its name, links and on-screen text are in `src/config` |
| `checks/` | Tests that keep the rules below |

## Rules the checks enforce

- Names, limits and addresses of mills, tools and materials live in `catalog/`, not in code.
- Every catalog value has a unit and a source: published, measured or a guess.
- A package only uses what its `package.json` lists. Shared packages can't use browser features or depend on an app.

## Add a mill, tool or material

Copy a file in `catalog/`, change its values and name it after its `id`. The app picks it up by itself, and `npm test` says what is missing or wrong.

## STEP files

[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1) reads them. It is a separate 3 MB download that starts only when a STEP file is opened. `src/config/import.json` sets how closely curves are followed.
