# Metal Made

Turns a part designed in Shapr3D into checked gcode for a desktop mill, starting with the Pocket NC V2-10. The web version comes first. A desktop app that talks to the mill directly will reuse the same modules.

**Status:** opens STEP, 3MF and STL files, checks the part's size against the mill, plans the cut for one or more tools, writes them into one gcode file and runs it in a simulator. A job without problems can be saved. A camera can check the blank against the hand measurements. Nothing has been cut on a real mill yet.

**Limits:** a job with several tools can be planned and simulated, but not saved until a tool change has been tested on that mill. The app makes a small program for that test, which cuts nothing. The web version can't reach the mill, so it shows those parts grayed out.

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
| `catalog/` | Mills, tool holders, fixtures for round bar, tools and materials, one JSON file each |
| `packages/catalog` | Reads and checks the catalog |
| `packages/import` | Turns a STEP, 3MF or STL file into one kind of part. `rules.json` holds its limits |
| `packages/advice` | Works out what suits a part: whether the mill can reach it, how to lay it, which sides and tool to use, and which details the tools can't make. `rules.json` says when it speaks up |
| `packages/job` | The person's choices and measurements, and what follows from them. `rules.json` holds its limits |
| `packages/toolpath` | Plans the cuts. `rules.json` holds its clearances and tolerances |
| `packages/gcode` | Writes a plan as gcode, the way the mill's catalog file says. `rules.json` holds its own limits |
| `packages/simulator` | Runs finished gcode on a simple copy of the mill, looks for collisions and overloaded tools, and compares the result with the design. `rules.json` holds what it accepts |
| `packages/camera` | Calibrates a camera, finds the blank in its pictures and compares it with the hand measurements, and the finished part with the design. `sheets.json` holds the printed markers, `rules.json` its tolerances |
| `packages/connections` | What an app must provide: storage, mill, camera and places for the part and pictures |
| `apps/web` | The web app. Its name, links and on-screen text are in `src/config` |
| `licences/` | Licence texts of packages that don't bring their own |
| `checks/` | Tests that keep the rules below |

Where to start reading in the larger packages:

- `packages/job/src/settle.ts` turns the person's choices into one settled job.
- `packages/toolpath/src/plan.ts` plans all sides, and `side.ts` one side with one tool.
- `packages/gcode/src/files.ts` divides a plan over files, and `program.ts` writes one.
- `packages/simulator/src/simulate.ts` runs a job, `read-line.ts` reads the gcode, `mover.ts` makes the moves and `judge.ts` says what was wrong.

## Rules the checks enforce

- Names, limits and addresses of mills, tools and materials live in `catalog/`, not in code.
- Every other limit, tolerance and starting value lives in a settings file: `rules.json` in the package that uses it, or `src/config` in the web app. Code only names units, geometry and file layouts itself (`checks/settings.test.ts`). The simulator keeps its own numbers, even where the planner has the same ones, so that one mistake can't hide in both.
- Every catalog value has a unit and a source: published, measured or a guess.
- A package only uses what its `package.json` lists. Shared packages can't use browser features or depend on an app.
- A part with a hole in its surface isn't opened, because the app would cut another shape than the design (`packages/import/src/gaps.ts`). The STEP reader sometimes leaves out a face without saying so.
- A plan with a problem never becomes gcode.
- The simulator reads only the text of the gcode, never the plan. The gcode can be saved only when it finds no problem, every number is measured, none of them looks wrong, and the person has looked for anything outside the vise.
- The gcode stops for the person at every tool change and after every turn to a chosen side, and applies the length of the new tool before it moves down.
- Before each tool cuts, the gcode has the mill compare its own position with Setup, so a leftover work offset or a wrong tool length stops the program. The tool then comes down slowly with the spindle off, over a corner of the blank where the mill can reach one, and the program waits for the person to look. `packages/gcode/src/rules.json` holds the numbers.
- A part can be planned at once, but its gcode can be saved only after the person has said that the opened part looks right, going by its width, depth, height and volume (`Confirm.tsx`). Another file or another unit asks again.
- What could break the tool or move the part is a problem, not a warning: working it harder than `MAX_LOAD` times what is advised, a smooth shank that rubs, a cut into the post, or a part that could bend more than twice `mostBend`, on its post or in a thin place of its own. A smaller bend only warns, because the estimate is rough.
- The simulator warns when the holder or spindle passes within 2 mm of the vise, a clamp, the table or the mill, or the tool within 1 mm. The planner keeps `holderGap` and `gripGap` (`packages/toolpath/src/rules.json`), which are larger. Without a post, a cut low on the side of a part can still come nearer.
- Where an earlier pass couldn't come, the planner takes what still stands in passes, instead of going straight down or cutting it all at once.
- A later tool only cuts what the earlier ones left. A shank thicker than its cutter stays clear of the part.

## Improvements

Under Plan, each of these can be turned on or off. None changes the design.

- When a part is opened, the app looks at its shape and turns on the sides, the post and the small steps that it needs. Safety and a clean match to the design come before cutting time, so no advice leaves more on the part to save time.
- **Standoff post**: leaves a square post between the part and the vise, so the holder stays clear of the jaws. The app sizes it from the tool's push and the material's `stiffness` and `cuttingForce`. The simulator measures what is really left of the post, and warns when the part could move too much. These are rough estimates.
  Under a part that is hollow in the middle, such as a ring, the post is round and closes the hole from below, so that the whole rim stands on it. It is always as wide as fits. A post thinner than `thinnestPost` is not advised, and Plan warns about it.
  Under a tilted part, the post stands under one slanted flat face, clear of its edges and as near to under the middle of the part's weight as it can. One saw cut along that face takes it off (`packages/toolpath/src/post-face.ts`). Where no face has room, or on a round side, the post grows into the part until it is wide enough, but never through more than `postIntoPart` of its height or out of its top. That spot has to be finished by hand. The simulator counts the lowest bit of the part as part of what holds it, so a job that leaves a part standing on a corner alone is stopped.
- **Thin places in the part**: the simulator also works out, for every cut, how far the part itself gives way under the tool (`packages/simulator/src/flex.ts`). It cuts what is left of the blank into thin level slices (`slices.ts`), and goes by what was still uncut at that moment. More than `mostBend` warns, and more than twice that stops the job. Simulate says how thick and how high the thinnest place is, and a ring shows it.
  - A switch under Plan (`thin`) turns this off, and it is on again for each new part. The post, and a part that comes loose, are always checked. Simulate and Make then say that thin places aren't checked.
  - The push comes from the gcode alone: how deep and how wide each cut is, and how far the tool moves per tooth.
  - A push counts on what is left a little later, so a thin place never looks stiffer than it was.
  - `frame.ts` sees the slices as a frame of short beams. So prongs bend each by themselves, but legs that are joined at both ends brace each other, as far as the slab that joins them is thick enough. A pillar that leans, such as in a spiral, counts as longer and thinner than its level slices. Compared with finite elements outside the app, finished shapes on straight or spiral legs came out 4 to 84% too weak, and one that was cut halfway three times. A push beside the middle also twists the part on what holds it. So it stays on the safe side.
  - It leaves out a thin wall that is held along its sides, how easily a single thin wall or leg twists, and whether the material breaks. The stiffness and force of each material are rough values.
- **Small steps**: turns the part between the chosen sides, for round shapes that can't be reached from above. The table turns without a stop at these steps, except when no side was checked before the first one. A mill can do this if one of its axes takes the part around while it stays level.
- **Underside first** (off until someone asks, for each part again): for holes and hollows that are open at the bottom, such as the inside of a ring. A first program cuts them from below, with the blank upside down and still a solid block. The person turns the blank over front to back and seats it in the same place, and a second program does the normal job. The vise never holds a finished part.
  - `packages/toolpath/src/under.ts` finds the openings and makes the shape to cut. A hole that goes through is cut just past halfway. The blank gets taller, so that the jaws hold nothing that is cut from below.
  - Both programs use the same measurements from Setup, so a blank that isn't square, or that goes back in another place, makes the halves miss each other. Each program checks its position and looks over a corner of the blank first.
  - The simulator checks collisions and load of the second program against a whole blank, which is the safe side. What is left on the part counts the cuts of both. `packages/simulator/src/over.ts` turns the first one's cuts over.
  - Not tried on a real mill.
- **Angled sides** (off until someone asks, for each part again): the mill tilts the part square to a slanted flat face or a straight hole, stands still, and then cuts. They come after the square sides, and each found angle can be left out. The planner keeps the whole end of the holder `holderGap` above the jaws. The gcode says to use caution, checks its position, stops, and comes down slowly with the spindle off for every tool on every angled side. Curves are left out, and so is a tool with a round end, which cuts slopes from the square sides. `packages/advice/src/angles.ts` finds the faces and holes. Not tried on a real mill.
- **Turning while cutting** (off until someone asks, for each part again; needs the small steps): after all sides, the tool of the last side goes around the part in rows, from the top down, while the table turns once around and back again. It moves in and out with the part, never into the design, and takes `aroundLayer` of the pass depth at a time (`packages/toolpath/src/rules.json`). The table turns at `aroundRate` of its top speed at most, and the spindle slows down with it. The gcode says to use caution, stops, turns once around with the spindle off, stops again, and only then cuts. Its timing uses inverse time feed (G93), as `turnWhileCutting` in the mill's file says. Only an axis that turns the table about its own upright can do this. `packages/simulator/src/barrel.ts` keeps what such a pass cuts, and any turning cut that it can't follow counts as a problem. Not tried on a real mill.
- **Advice** and **warnings about details** (on at first): work on a coarse grid, so they miss leftovers under about half a millimetre.

**Ball end mills** have a round end (`round` in the code), and are planned as such:

- `packages/toolpath/src/round.ts` works out from the part's own triangles how low the round end can come at any spot, and so where its middle may not come at each depth.
- The finishing passes lie so close together that the ridges between them stay about 0.01 mm high (`ridge` in `packages/job/src/starting-values.json`). On a shallow slope the planner adds passes until they are no further apart than the sideways step.
- A round end cuts a wall to size only above its middle, so it goes half its diameter below the part. Plan warns when there is no room for that.
- Where a wall meets a floor it leaves a round corner. A flat tool first and a ball after it leaves less.
- The simulator cuts with the round end too, going by the tool's file and the gcode alone.
- Angled sides, turning while cutting and materials that take narrow cuts, such as aluminium, are for flat ends only. Not tried on a real mill.

**Aluminium is a beta.** Nothing has been cut in it on a real mill. Its tool never cuts wider than a thin strip, not even in corners or where it enters:

- `packages/toolpath/src/peel.ts` clears a layer in strips that follow each other, and makes them thinner where they bend. A closed pocket opens with a shallow spiral. `packages/toolpath/src/narrow.ts` turns the strips into moves.
- `packages/simulator/src/width.ts` works out from the gcode alone how wide every cut is. More than twice the advised width for longer than a moment, or three times at any moment, is a problem, so the gcode can't be saved.
- Angled sides and turning while cutting are off in aluminium.
- These programs are long. One that is over the mill's largest file size is saved as several files, split where the tool is clear of the blank. Each one checks the position again and stops for the person before it cuts.

A tool only cuts along part of its length. Deeper than that, the planner keeps the smooth shank `shankGap` off the walls (`packages/toolpath/src/rules.json`), and the simulator checks by itself whether it rubs. Plan warns when that leaves the walls too thick, and the simulator measures the walls on a finer grid than the rest and warns when too much of the surface isn't to size.

The spindle speed and the chip each tooth cuts come from the material's file, scaled to the tool and kept within the mill's limits. The suggested feed follows the spindle speed that is chosen, so a slower spindle doesn't make the teeth bite deeper. Plan says of each suggestion whether it comes from a published value or is an estimate, and warns when the spindle turns faster than suits the material or the feed is so slow that the teeth rub.

The wrench beside a setting lists what a person might notice during a cut and which way to change that setting. The words are in `plan.trouble` in `apps/web/src/config/text.json`.

Under each tool, Plan has settings for how much each rough and finishing pass cuts, and for the speeds. The post has a width and a height, and the small steps an angle. Each starts at a suggestion for the tool and material. A material's file can hold a careful depth and a finishing depth, which are then suggested instead of the deepest advised pass. Plan warns about values past the advice, and the simulator checks the gcode that follows from them: how much the tool removes, how far it moves per turn, and how fast it goes down.

**Drawings and range bars** help to choose the rough passes, the finishing passes and the post. They are folded away with their settings.

- Each setting has its own drawing with one sentence below it (`CutPictures.tsx` and `PostPictures.tsx` in `apps/web/src/screens`). It is made from the chosen tool and the values as they are now, to scale, and shows the setting that the person turns to. All are drawn the same way, from the shapes in `solid.tsx`: solid blocks seen a bit from above, names inside the drawing, and orange for what the setting changes. There is no legend. In the drawings of the post, the part and what holds the blank are simple blocks.
- A percentage always says what it is a percentage of, and the sentence gives it in millimetres too.
- A bar shows what is fine, what is past the advice, and what could make the simulator stop the job. Its limits come from `packages/job/src/limits.ts`, which also decides when Plan warns, so the two can't disagree.
- Where red starts is an estimate. For the depth of a pass it depends on the feed too, and it starts a little early, because the simulator can count a cut up to `overcounts` times too heavy (`packages/simulator/src/rules.json`). For the width of the post it is on the safe side. Only Simulate decides. A setting that never stops a job has no red.

Simulate can run the job again without the post and steps, and shows both results side by side.

## How the part lies

Under Part, the part can be turned by any angle, and a click on a face in the 3D view points that face straight up or down.

- The job keeps one turn (`turned`), and everything follows from the part as it then lies: the size check, the blank, the post, the path and the simulation. The code is in `packages/job/src/lie.ts`.
- After a turn, the app looks at the part again to choose the sides and small steps. A post that was on stays on. The blank's measurements are cleared.
- The app offers another way to lay the part when that should come out better. It never turns the part by itself. It tries each large flat face and each hole pointing up and down, and the way the part was drawn (`packages/advice/src/lies.ts`). A way must fit on the mill, stand firm on its post and leave no more on the part than now. Among those it takes the one that leaves least, with the fewest small stairs. Cutting time doesn't count. The weights are under `lie` in `packages/advice/src/rules.json`.
- How far a part moves on its post is an estimate here, set by comparing with the simulator. Simulate has the last word.

## When a job can't be planned

Every message under Plan says why, with the numbers behind it, then what to do, and links to the settings that can solve it. It also says which of those numbers are still guesses.

- The planner only gives a code, a `cause` and numbers (`Finding` in `packages/toolpath/src/types.ts`). The words are in `plan.findings` in `apps/web/src/config/text.json`, as `why` and `fix`, and `apps/web/src/screens/plan-words.ts` says which settings belong to each. `packages/toolpath/src/travel.ts` works out how far the blank has to move, and which way.
- When the app itself gets stuck, it says what it was doing and why: a part of the app didn't load (`load`, usually because a new version was published while the page was open), no internet, too little memory, or a fault in the code. `apps/web/src/job/run-worker.ts` tells them apart. A worker must say what it starts on before it does anything else.
- "Copy the details" puts the messages and the job's settings on the clipboard, without the design. Nothing is sent.

## Round bar

On Plan, the person chooses between a block in the vise and a round bar in a fixture that the mill can take, such as a collet that is let into the table.

- A fixture is a file in `catalog/fixtures/`, and a mill's file lists the ones that fit it. It holds the nut's size, the collets sold for it, the thinnest and thickest bar, how much of the bar has to be in the collet, how far a bar may reach below the table, and how to mount it.
- The app suggests the thinnest sold size that leaves `besideInBar` around the part (`packages/job/src/starting-values.json`), and a length that sticks out far enough and is still held.
- The collet puts the bar in the middle of the table, so Setup only asks for the bar's diameter and length, the top of the nut and the top of the bar.
- The planner stays clear of a bar that is `barRoom` thicker than measured (`packages/toolpath/src/rules.json`). The simulator has its own test for what is inside a bar.
- A bar that is too thin, too short to hold, or so long that it would stick out below the platform stops the job.
- The camera check and "Underside first" don't work with a bar.
- Not tried on a real mill.

## Setup, step by step

Setup asks for one small thing per screen, in the order it is done on the mill: the mill, the tools, the blank, the vise, and where the blank sits. The list of all steps shows what is still a guess, and lets the person go back to any number.

- Each screen has a drawing made from the job's own numbers, so a wrong one looks wrong. The table, the vise and the blank are solid shapes with their names on them (`Scene.tsx` in `apps/web/src/screens`), seen a little from above, and orange is what the step is about. Gaps are drawn straight on, from the front or from the right side, so that both ends of a gap can be seen.
- Every measurement goes from one real thing to another. The two points have letters in the drawing, with calipers or a ruler in place, and the same letters say in words what they are (`points` under `setup` in `text.json`). A number that can't be measured, such as the table offset, says which printed page it stands on.
- Beside the vise's numbers stands what the maker's own vise measures (`vise` in the mill's file), to compare with. It is never filled in: that vise is one box here, plate and jaws together, which is larger than the real thing.
- The drawings for touching off under Make use the same shapes.
- Numbers that are hard to measure, such as the middle of the blank, are worked out from gaps that calipers can reach. They follow when a number they depend on is corrected, and are never worked out from a guess.
- Every length can be entered in mm or inch. The job keeps millimetres. Setup warns when a number looks like the other unit, when the part doesn't fit in the blank and when the jaws don't hold it.
- The vise is one box. The last step at the vise asks for whatever sticks out further, such as clamps, screws and handles, each as a box of its own. The planner doesn't steer around those, but the simulator checks them and stops a job that hits one. The step has to be done again for every blank.
- What to do on a certain mill, such as mounting the vise or measuring a tool, comes from `guide` in the mill's file.

"Walk me through it" turns the walkthrough off for someone who knows the way. All numbers are then on one page, with the same warnings and a link to the instructions of each step.

The steps and the sums are in `packages/job/src/setup.ts`.

## At the mill, step by step

Make opens with a guide for the work at the mill, after Setup and Simulate: touch the blank, correct Setup, save the corrected gcode, do a run without cutting, and cut. `apps/web/src/screens/mill-steps.ts` holds the order. None of it has been tried on a real mill.

- **Touching off.** The person touches each face of the clamped blank with the tool, a strip of paper in between, and types in what the mill shows. The app says where to stand and what number to expect. All faces but the last are touched with the table square to the tool. The middle of the blank comes from two opposite sides, so the thickness of the tool and the paper drops out.
- **The mill's zero stays where it is.** The gcode counts from the centre of rotation and stops on a work offset. The touches correct the job's own numbers in Setup, and only when the person presses the button. For a bar only the height is corrected, because the collet decides where it stands.
- **The top is touched twice**, with the tip and, on edge, with the side of the tool. Only the first depends on the length of the tool. When they differ, the length is wrong, even if the mill and Setup have the same wrong number.
- Touches that can't be right, that don't agree with each other, or that Setup doesn't follow yet, stop the gcode from being saved. A blank that is clamped again has to be touched again. A job can still be saved without touching off.
- The mill may show Z with or without the length of the tool. The two are so far apart that the app can tell which it is.
- **The run without cutting** (`packages/gcode/src/practice.ts`) makes every stop, check, tool change and turn of the job with the spindle off. Each tool only goes once around above the blank, on every side. It doesn't go down beside the blank, and leaves out the pass where the table turns while cutting. The simulator checks this file too.
- The guide knows which gcode was saved and tried, and asks for both again when it changes (`apps/web/src/job/use-milled.ts`).

The sums are in `packages/job/src/touch.ts`, and the limits in `touch-rules.json`. `checks/touch.test.ts` has the simulator confirm where each touch lands. What to press on a certain mill comes from `touchReady`, `touch` and `run` under `guide` in the mill's file.

## Materials

The materials table (linked from Plan and the workshop) shows what the app suggests for each material with a chosen tool, where each value comes from, what others report, and the person's own cuts.

- A material's file has a `family`, such as wood. It can also hold `care`, what to look out for, and `reports`, settings that others say they used. Nothing is planned from the reports, because another mill, tool or spindle changes what works.
- Most speeds follow a row of Penta's V2-10 chart. Which row a material belongs to is our choice: the gentler one when in doubt.
- `references` in the file of a material or tool lists pages to read more: `properties`, `cutting`, `safety` or `maker`. The app shows them under References, with the pages its own values come from. Nothing is planned from them.
- Wood bends far more easily across its grain than along it. The files hold a twentieth of the published stiffness along the grain, so that a post isn't made too thin.
- Under Make, "How did the cut go?" keeps the answer with the job's settings in the browser. The table can use those settings again, or copy them all. The code is in `packages/job/src/cuts.ts`.

## Camera check

Under Setup, "Check with a camera" has a practice mode with a pretend camera and mill. The camera only says when to measure again. It never changes a number in the job. Under Make, the same camera keeps pictures during the cut and compares the finished part with its design, which is a rough check that can miss a millimetre. Pictures stay in the browser. It has been tested on simulated pictures, not yet with a real camera.

[js-aruco2](https://github.com/damianofalcioni/js-aruco2) (MIT) finds the printed markers.

## Add a mill, fixture, tool or material

Copy a file in `catalog/`, change its values and name it after its `id`. The app picks it up by itself, and `npm test` says what is missing or wrong. With more than one mill, the workshop lets you choose, and each mill keeps its own measurements. `apps/web/src/config/job.json` names the one a new visitor starts with.

**A mill's file holds** everything the app knows about that mill:

- `travel`, `maxFeed`, `spindle` and `maxTableLoad`: its limits.
- `turning`: the axes that turn the part, from the frame to the part. Each has its letter, its limits, its speed and the line it turns about. A positive angle turns counterclockwise when that line points at you. A mill that turns nothing has an empty list.
- `lies`: which way the part's X and Z point when every angle is zero. `centre` is the machine position over the point where the axes cross.
- `sides`: the angles that bring each side of the part to the tool.
- `carriedBy` and `shapes`: what each straight axis moves, and simple shapes for collisions and the picture.
- `guide`: how a person sets it up, in words, and the units its papers and screen use.
- `cameraAngles` and `probe`: `null` if the mill has no use for them.
- `controller`: the codes it knows, the file extension, and every line of gcode the app writes. `checkPosition` holds the lines that make the controller stop by itself when its position isn't what the program expects. Leave it empty if the controller can't work out sums. `maxLineLength` is the longest line it reads: the writer shortens longer comments and messages, and the simulator reports any line that is still too long. `firstPosition` is the number of the setting in which the controller keeps its position on the first axis.

**What a mill's file can't describe yet:** a spindle that tilts, turning axes that don't cross in one point, a cut from below, and a controller without tool length offsets (G43). The camera check needs two turning axes.

**A tool's file holds** its shape, diameter, cutting length, shank and flutes. It can also hold its part number, overall length, `reach` (for a tool with a thinner neck) and `cuts`, the families of materials it is made for. The workshop lists every tool that fits a collet of the mill's holders. Planning offers flat and ball end mills without a thin neck, the only ones that `packages/toolpath` and `packages/simulator` know. The advice leaves out tools made for another material. Feeds and speeds follow from the material's file, and so does how easily a post bends.

**A material's file can also hold**

- `narrow`: the material may only be cut in thin strips. `width` is the widest strip as a share of the tool, and cuts up to `shallow` deep may be wider. Such a material only takes tools whose `cuts` names its family.
- `beta`: why to be careful, for a material that nobody has cut with this app yet. Plan, Make and the top of the gcode show it.
- `notReady`: the material can be chosen, but no path is made for it.

**A holder's file holds** its length, its nut and its `collets`: their sizes, and how much thinner a shank each can still hold. `grip` is how much of a tool the collet must hold at least. With the tool's overall length, it tells how far the tool may stick out.

`checks/made-up-mills.ts` has two mills that don't exist, one with other turning axes and one with none. `checks/other-mills.test.ts` plans, writes and simulates the sample on both.

## STEP files

[occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1) reads them. It is a separate 3 MB download that starts only when a STEP file is opened. `src/config/import.json` sets how closely curves are followed.
