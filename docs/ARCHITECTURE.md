# How the code works

This is for someone who has run the game once and wants to change something. Set-up, checks and small recipes (signs, places, dialogue) are in [CONTRIBUTING.md](../CONTRIBUTING.md). The game is plain JavaScript modules and three.js. There is no framework. Many names are one or two letters long, so keep the [table of short names](#short-names) open while you read.

## How it runs

`index.html` holds the canvas, the title page and every panel. It loads `src/main.js`, which calls `boot()`:

1. Make the renderer and choose a graphics level, `Q`.
2. `loadMap()` reads `public/city.json` into `M`. The fonts load at the same time.
3. `makeEnv()` makes the sky, sun, fog and rain.
4. `buildLandmarks()` makes the famous places. This comes before the city, so that trees and lamps keep clear of their walls. `markBlocked()` then flags street sections that something solid stands in.
5. `buildCity()` makes the ground, buildings, kerbs, trees and lamps.
6. `startOuter()` in `outer.js` reads `public/outer.json`, the rest of the city. On a player's machine this waits until the game is on screen.
7. `new Game()` and `g.init()` make the player, traffic, crowd and speaking cast.
8. The effects are set up, the shaders are compiled, and the title buttons appear.

A title button calls `start()`, which calls `g.begin()`. That creates your taxi and sets the first job. The browser then calls `frame(dt)` many times a second. `dt` is the time since the last frame in seconds, at most 0.05. Each frame does this:

1. `g.update(dt)` moves everything: you, your cars, traffic and trams, the crowd, the mission `tick`, the waiting mission steps, fares and places. It is skipped while the game is paused or the map is open.
2. `g.camera(dt)` places the camera. Before you start, the title view does it.
3. `env.set()` sets the light for the hour and weather. `cityLights()`, `landLights()` and `vehLights()` turn lamps up at night.
4. `updateCity()` adds balconies, awnings and signs near you, removes far ones, and hides distant trees and lamps. Closer still, within `Q.fine` metres, it adds the small parts from `fine.js`. Small boxes on landmarks, made with `small()` and `bits()`, disappear at a distance that also follows `Q.fine`.
5. `g.hud()` and `g.sound()` update the screen panels and the sound.
6. `mirrors.update()` draws the mirror images that are in view: the floor, the water and a glass wall. Then `comp.render()` draws the picture and its effects.

If frames are slow, the loop lowers the drawing resolution by itself and raises it again later.

## Files

| In `src`       | What it does                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main.js`      | Start-up, graphics levels, screen effects, the frame loop                                                                                                     |
| `geo.js`       | Loads the map. Finds roads, walls, water and routes. Gives flyovers a height. Converts latitude and longitude                                                 |
| `env.js`       | Sky, sun, fog, rain, and the values shared by all shaders                                                                                                     |
| `mirror.js`    | Flat mirrors: wet streets and flyovers, metro platforms, pools, the river, glass walls                                                                        |
| `glow.js`      | The glow round lamps, signs and lit windows. A material says in its alpha how much of its colour is light of its own                                          |
| `weather.js`   | The six seasons, and how much fog there is at each hour, on each day and after rain                                                                           |
| `fog.js`       | Volumetric fog: shafts of sun, halos of street lamps, beams of headlights, mist on water and grass                                                            |
| `grade.js`     | Colour grading: a look for each hour, season, rain, the metro and the pandal, blended every frame                                                             |
| `city.js`      | Ground, road paint, kerbs, ordinary buildings, trees, lamps, wires                                                                                            |
| `landmarks.js` | `Kit`, `stone()`, Howrah Bridge, Victoria Memorial, Eden Gardens, the pandal, flyovers                                                                        |
| `historic.js`  | `raise()`, and landmarks built on their mapped outline, such as the GPO                                                                                       |
| `fine.js`      | Fine detail close to you: window frames, shutters, pipes, roof clutter, street furniture, railway sleepers. `Tpl` models are stamped into one mesh per square |
| `surface.js`   | PBR surfaces: plaster, brick, asphalt, wood, steel, cloth, skin… `surf()` gives any material one, `uvMaps()` makes maps for a picture                         |
| `textures.js`  | Every picture, drawn on a canvas at load: walls, shop signs, leaves, noise                                                                                    |
| `vehicles.js`  | Vehicle shapes, colours and driving numbers                                                                                                                   |
| `trim.js`      | Small parts of vehicles that only show close by: window frames, wipers, handles, ladders                                                                      |
| `outer.js`     | The city along the metro and Biswa Bangla Sarani, loaded in tiles of 1 km as you come near                                                                    |
| `newtown.js`   | Biswa Bangla Gate                                                                                                                                             |
| `rails.js`     | Shapes of the metro: track, tunnels, viaducts, stations, entrances, coaches                                                                                   |
| `metro.js`     | `Metro`: the timetable, stations, riding, changing lines                                                                                                      |
| `player.js`    | `Car` (how driving feels) and `Player` (walking and the camera)                                                                                               |
| `traffic.js`   | Other vehicles and the trams                                                                                                                                  |
| `people.js`    | Draws everybody: skin, silk, hair and the light on them, and the crowd                                                                                        |
| `body.js`      | The shapes of people: faces, hair, hands, clothes, in three levels of detail                                                                                  |
| `gait.js`      | How people move: a skeleton per person, steps with weight in them, springs for hair and cloth                                                                 |
| `game.js`      | Rules, keys, missions, fares, saving, the screen panels, and `Pilot`, which drives a car along a route                                                        |
| `story.js`     | Mission list, dialogue and day names                                                                                                                          |
| `new-game.js`  | The question before a new game replaces a saved one                                                                                                           |
| `ui.js`        | Places to find, the small map and the full map                                                                                                                |
| `audio.js`     | All sound                                                                                                                                                     |
| `style.css`    | The look of the page and panels                                                                                                                               |

| In `tools`                                                       | What it does                                                                                                                                                                        |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test.mjs`                                                       | `npm test`. Runs `walk` (keys, touch, speed, brakes), `feel` (kerbs, speed breakers), `fly` (flyovers), `side` (a fare and a tram ride) and `play` (an autopilot does the missions) |
| `browser.mjs`                                                    | Shared by the other tools: finds Chrome, starts the server, opens the game                                                                                                          |
| `shot.mjs`, `sheet.sh`                                           | Save pictures, and put several on one sheet (needs ffmpeg)                                                                                                                          |
| `perf.mjs`, `ab.mjs`, `roads.mjs`, `live.mjs`                    | Measure frame time, compare two builds, list walls that stand in a road, try a built or published copy on a desktop and a phone screen                                              |
| `film.mjs`, `shots.mjs`, `score.mjs`                             | The trailer: its frames, its list of shots, its music                                                                                                                               |
| `menu.mjs`                                                       | The menu part of `npm test`: the title page, the Esc key, travelling from the map                                                                                                   |
| `ride.mjs`                                                       | The metro part of `npm test`: rides every line, changes trains, drives Biswa Bangla Sarani. `node tools/ride.mjs green` does only one                                               |
| `fetch-outer.sh`, `build-outer.mjs`, `metro-data.mjs`, `osm.mjs` | The same for the outer city: `outer.json` and the tiles in `outer`. `metro-data.mjs` holds the list of lines                                                                        |
| `fetch-osm.sh`, `stat.mjs`, `build-data.mjs`                     | Download map data, count what is in it, turn it into `city.json`                                                                                                                    |

## Coordinates and units

One unit is one metre. `x` grows to the east, `z` grows to the south, `y` is up. Streets are at `y = 0`, the deck of a flyover is at up to `y = 7.4`, and the river is at `y = -3.6`. The zero point is latitude 22.5646, longitude 88.351.

`fromLL(lat, lon)` returns `[x, z]`, and `toLL(x, z)` goes back. They multiply by the metres in one degree: about 102,798 for longitude here, and 110,750 for latitude. Latitude grows to the north and `z` to the south, so its sign is flipped.

Angles are in radians. There are two conventions, and mixing them up is a common mistake:

| Thing        | Forward is                    | Angle 0 faces                |
| ------------ | ----------------------------- | ---------------------------- |
| Vehicle, `h` | `(cos h, -sin h)` in `(x, z)` | East. North is `Math.PI / 2` |
| Person, `r`  | `(sin r, cos r)` in `(x, z)`  | South. East is `Math.PI / 2` |

For a road going in direction `(dx, dz)`, the heading is `Math.atan2(-dz, dx)`. Traffic keeps left. The left side is `(+dz, -dx)`, so a point `o` metres left of the centre line is `(x + dz * o, z - dx * o)`. `Traffic.lane()` picks `o`.

## Short names

| Name                          | Meaning                                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `M`                           | The map: roads, buildings, water, walls. From `geo.js`                                                            |
| `L`                           | Landmarks and their shared materials. `L.pandal` holds the pandal's position. From `landmarks.js`                 |
| `U`                           | Values given to the shaders: `time`, `night`, `wet`, `rain` and more. Read them as `U.night.value`. From `env.js` |
| `BR`                          | Howrah Bridge: ends `a` and `b`, width `w`, length `len`, direction `d`, centre `c`                               |
| `G`                           | In `city.js`, shared city objects such as `ground`, `water`, `lamps`. In `Player`, `this.G` is the game           |
| `Q`                           | Numbers for the chosen graphics level                                                                             |
| `K`                           | In the browser console, everything useful. In landmark code, a `Kit`                                              |
| `g`                           | The `Game`. In drawing code, a canvas context or a geometry                                                       |
| `p`, `ppl`, `crowd`           | On the game: `Player`, all people, pedestrians                                                                    |
| `tr`, `cars`, `snd`, `env.st` | On the game: `Traffic`, cars you own or borrowed, the sound, the hour and weather                                 |
| `m`, `done`, `next`           | On the game: mission being played, number finished, next one waiting                                              |
| `r` or `E.r`                  | A road: class `c` (0 main to 5 service lane), width `w`, name `n`, one-way `o`, bridge `b`, nodes `nd`            |
| `E`                           | A street section from node `a` to node `b`, `l` metres long. `blk` means blocked                                  |
| `b` in `M.bl`                 | A building: floors `f`, style `s`, outline `p`, height `h`, centre `c`, radius `r`                                |
| `vf`, `vl`, `yr`              | On a car: speed forward, speed sideways, turning rate                                                             |
| `y`                           | On a car, a traffic vehicle and the player: the height of the road under it. 0 in the street, more on a flyover   |

The same letter can mean something else inside a small function. Look for the nearest `const` first. `cl` clamps a number, `ang` wraps an angle and `V` makes a `Vector3`.

## The map file

`public/city.json` is made by a script. Do not edit it by hand. Lengths are whole numbers of decimetres, except in `b` and `o` and the widths in `elev`, and `loadMap()` turns them into metres.

| Key                               | Holds                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| `o`                               | Zero latitude and longitude, then metres per degree of longitude and latitude               |
| `b`                               | Edges of the map in metres: `x0, z0, x1, z1`                                                |
| `nodes`                           | Street points as `x, z` pairs. After the first, each is the difference from the one before  |
| `names`                           | Street and building names. Other keys point to them by position                             |
| `roads`                           | `class, width, name, one-way, Howrah Bridge or not`, then node numbers                      |
| `bl`                              | Buildings: `floors, style, name`, then the outline, also as differences                     |
| `land`, `water`, `green`, `pitch` | Areas. The first ring is the outline, the rest are holes                                    |
| `tram`, `rail`, `elev`            | Track lines. Then flyovers: `width, name`, then points. `addFlyovers()` makes roads of them |
| `places`                          | Named places as `x, z, kind, name`. Loaded, but nothing uses them yet                       |
| `hist`                            | Outlines of the buildings that `historic.js` models                                         |

To rebuild it, run these steps from the repository. The first two download files from OpenStreetMap into `raw`, which git ignores:

```sh
# on Windows, in Git Bash
sh tools/fetch-osm.sh
sh tools/fetch-outer.sh
npm run data
```

`build-data.mjs` drops buildings that stand on roads, narrows roads that touch buildings, and invents a height and style where the map has none. New data can change many invented heights at once, because they come from one fixed run of random numbers.

## The outer city and the metro

`public/outer.json` continues `city.json`: its nodes and names are numbered on from there, so both become one network of streets in `M`. The top of `tools/build-outer.mjs` lists its keys. Buildings come separately, one file for each square kilometre. `updateOuter(x, z)` loads and drops them, and `await ready(x, z)` waits for the ones around a point. Use `g.travel(x, z)`, not `g.warp()`, to go somewhere far, because it waits for you.

A metro line `l` is a list of points ten metres apart with a height each, so a place on it is one number, `s`, in metres from its first station. `at(l, s, off, up)` in `rails.js` turns that into a position. Trains are not simulated: `where()` works out from the clock where each one is, so they keep running while you are away. Only pieces of line near you are built.

Things below ground are drawn on layer 1 and the city on layer 0. When `g.metro.under` is true the camera sees only layer 1, and near a ramp both.

To open a line that is unfinished today, change its entry in `tools/metro-data.mjs` and run `npm run data`.

## Buildings, roads and landmarks

**Roads.** `ground()` in `city.js` lays flat layers: earth, grass, footpath, road, manholes, paint, tram rails. `strip()` makes a ribbon along a line, and `fillets()` rounds the street corners. The look of each layer is a piece of shader code in `GF`.

**Flyovers.** The map files give a flyover only as lines. `addFlyovers()` in `geo.js` joins the lines that share a point, and gives every point a height: 0 where an end meets the street, rising over 110 m to 7.4 m. The result is a road with `e` set. It is in `M.adj`, so routes and traffic go over it, but not in `M.roads` or the road grid, so `nearRoad()` and `onRoad()` still mean the street below. `flyovers()` in `landmarks.js` draws the deck, the barriers, the solid foot of each ramp and the pillars.

Everything else is flat, so height is one number: `y`, the height of the road under a car or a person. `deckY(x, z, y)` gives it. A car at the foot of a ramp steps up on to the deck; a car in the street under a high deck stays down, because the deck is more than a step above it. Walls have a height too. `collide(p, radius, y)` and `ray()` skip a wall when `y` is not between its `lo` and `hi`: a barrier stops only what is on its deck, and a pillar or a low roof only what is in the street. `M.wall()` sets `hi` by itself for anything built under a high deck. If you compare the places of two vehicles, compare `y` as well, or the one on the flyover will stop for the one below.

**Surfaces.** `makeSurfaces()` in `surface.js` draws 18 surfaces once at load into two texture arrays, `U.pbA` (colour, metalness) and `U.pbB` (slope, roughness, occlusion), `Q.tex` pixels wide. Most shapes have no uv coordinates, so `surf(material, S.brick)` lays the surface on from the side it faces: in world space, or with `own: 1` in the object's own space for things that move. Call it after `patch()`, never before, because `patch()` replaces the shader code. At low and mid `Q.tex` is 0: no surfaces are drawn, and `surf()` leaves the shader alone, because reading them for every pixel is too much for a weak graphics chip. Colours in `fine.js` and `trim.js` name their surface, which travels as the fourth number of the vertex colour.

**Ordinary buildings.** `buildingGeo()` lifts each outline into walls and a flat roof. A floor is 3.3 m. Buildings are joined into tiles of 460 m. The style number, 0 to 7, picks a wall picture from the list `F` in `textures.js`. `detail()` adds shop signs, balconies and water tanks only near the camera.

**Landmarks** use `Kit`, a box of parts. You add simple shapes, and `build()` joins all shapes that share a material into one mesh. This goes in `src/landmarks.js`:

```js
function shrine(scene) {
  const [x, z] = fromLL(22.555, 88.346);
  const K = new Kit(),
    m = stone(0xf4f1e8, { g: 0.7 }); // colour, and g for grime: 1 is clean
  K.box(m, 0, 0, 0, 8, 1, 8); // material, x, bottom y, z, then width, height, depth
  K.cyl(m, 0, 1, 0, 3, 2.6, 6); // x, bottom y, z, bottom radius, top radius, height
  K.dome(m, 0, 7, 0, 2.6, 2); // x, bottom y, z, radius, height
  K.build(scene, x, 0, z, 0.2); // position, then turn
  block(x, z, 8, 8, 0.2); // solid walls: position, width, depth, turn
}
```

Call it from `buildLandmarks()`. `Kit` makes only what you see. Without `block()` or `M.wall()` people walk through it. Mapped buildings on the same spot stay unless `SKIP` or `DROP` in `build-data.mjs` removes them and the data is rebuilt.

**`raise(K, p, o)`** in `historic.js` builds a whole block from an outline `p`. It repeats a bay along every wall and adds the walls you bump into. So `p` must be in world metres, and the kit must be built at 0, 0, 0. The options in `o` are the materials `wall` and `trim`, the plinth height `y`, the rough bay width `bay`, `rail: 1` for a roof balustrade, `pil: [start height, width]` for pilasters, and `floors`. A floor is `F(storey height, opening height, opening width, arch, sill height, extras)`, where the arch is 0 for flat, 0.5 for round and above 0.6 for pointed. The function `writers` is a good one to copy. `raise()` returns the wall edges `E` and the height `H`. Use `front()` to pick the main wall and `place()` to put a porch or tower on it. To add a building this way, put its OpenStreetMap id in `HIST` in `build-data.mjs`, rebuild the data, and add a function with the same name to `jobs`.

## Writing a mission

A mission is one `async` method on `Game`. It reads from top to bottom, and `await` means "wait until this has happened".

| Call                                             | Does                                                                                                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `await this.inTaxi()`                            | Waits until you are in the taxi, and brings it closer if it is far                                                                                           |
| `await this.go(x, z, r, text, { stop: 1, car })` | Sets the goal and route, and waits until you are within `r` metres. `stop` means nearly still, `car` means in that car                                       |
| `await this.talk(LINES.m1b)`                     | Plays dialogue                                                                                                                                               |
| `this.pay(n, why)`                               | Adds money and saves                                                                                                                                         |
| `this.meter(label, value, colour)`               | Shows a bar from 0 to 1. With no arguments it hides it                                                                                                       |
| `this.giveUp(why)`                               | Ends the mission as failed                                                                                                                                   |
| `await this.sleep(s)`, `await this.fade(f)`      | Waits, or runs `f` behind a dark screen                                                                                                                      |
| `this.ll(lat, lon)`                              | The nearest street point, with a heading                                                                                                                     |
| `this.tick`, `this.cleanup`                      | Functions you set. `tick(dt)` runs every frame until you set it to `null`. `cleanup()` runs once at the end, won or lost: remove extra people and cars there |

Here is a seventh mission. First, in `src/story.js`:

```js
// at the end of DAYS
'Lakshmi Puja',
// in LINES. The key that matches the id is the opening talk
m7: [['Shefali-di', 'I need marigolds from the flower market. Quickly. They sulk.']],
m7b: [['Shefali-di', 'Still fresh. You may have tea.']],
// at the end of MISSIONS. h is the starting hour, who must be in the cast
{ id: 'm7', t: 'Marigolds', bn: 'গাঁদা ফুল', day: 6, h: 16, who: 'Shefali-di', sum: 'Fetch flowers for the tea stall' },
```

Then, in `src/game.js`, beside the other missions:

```js
async m7() {
  await this.inTaxi();
  const market = this.ll(22.5826, 88.3497);
  await this.go(market.x, market.z, 9, 'Drive to the flower market', { stop: 1, car: this.taxi });
  let fresh = 1;
  this.tick = dt => {
    fresh -= dt / 300;
    this.meter('Flowers', fresh);
    if (fresh <= 0) this.giveUp('The marigolds have wilted');
  };
  try {
    await this.go(this.spot.tea.x, this.spot.tea.z, 9, 'Back to Shefali-di', { stop: 1, car: this.taxi });
  } finally {
    this.tick = null; // also runs when the player gives up
  }
  this.meter();
  await this.talk(LINES.m7b);
  this.pay(300, 'From Shefali-di');
}
```

| Where to check                                    | What                                                                                                                                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story.js`                                        | `MISSIONS`, `LINES`, and `DAYS` if `day` is new. The `id` must match the method name. The title card shows "Part `day + 1`"                                                                               |
| `game.js`, `init()`                               | A new speaker needs an entry in `this.cast`. A place used often can go in `this.spot`                                                                                                                     |
| `game.js`, `m6()` and `immerse()`                 | The ending. A job after it must make sense there                                                                                                                                                          |
| Save file                                         | `localStorage`, under `kolkata-open-city`. It stores who you play, money, places seen, fares, and only the number of missions done. Add at the end: inserting one in the middle moves everyone's progress |
| `tools/play.mjs`                                  | Nothing to add: it plays every mission in `MISSIONS`. Set its speed there if 19 metres a second is too fast                                                                                               |
| `tools/shots.mjs`, `README.md`, `CONTRIBUTING.md` | The first uses missions by position. The others say "six"                                                                                                                                                 |

To test it, run `npm test -- missions`, or only yours with `node tools/play.mjs m7`. The tests fix the random numbers. Set `SEED=2` to try other traffic.

## Vehicles, people and sound

**Vehicles.** `DEF` in `vehicles.js` has one function per kind: `taxi`, `car`, `rival`, `auto`, `bus`, `tram`, `truck`, `rick`. Each returns its parts, size, top speed `max`, acceleration `acc`, `grip` and `steer`. `tram` and `rick` leave out `grip` and `steer`, because nobody drives them. `makeVehicle()` builds the model, and `lod()` swaps in a plain one far away. `Car.sub()` holds the driving, and `Car.body()` the springs. Traffic does not use `Car`. It slides along street sections, chooses a turn at each junction, and is removed 270 m from you. `KINDS` in `traffic.js` sets the mix. Trams follow `M.tram`.

**People.** There are three bodies (trousers, dhoti, saree), each in three levels of detail. `body.js` makes the shapes. `gait.js` works out 24 bones for each person on the processor every frame; they travel to the graphics card as a small picture, `ppl.bones`, one row per person, and the shader `VS` bends the bodies with it. All people of one body are drawn at once. `ppl.add({ k, top, bot, skin, x, z, r })` adds a person, and `mode` is 0 to walk or stand, 1 to talk or wave an arm, 2 to sit. Optional: `hair` ('open' or 'plait'), `wear` (names in `OPT`, such as `['specs', 'scarf']`), `grey` and `silk` from 0 to 1, `dance: true`. To walk, move `x` and `z` and turn `ph` on; the length of the step follows from the two, so feet do not slide. Eyes, brows and lips are painted by the shader (`PAINT`), in metres on the standing figure. `Crowd` walks people along footpaths near you.

**Sound.** `audio.js` makes every sound from oscillators and noise. `frame()` is called each frame with speed, rain and distance to the pandal. `dhak()` plays one step of the drum pattern. Browsers allow sound only after a click, so it starts with the title buttons.

## Graphics levels and address options

`LEVEL` in `main.js` sets the numbers for each level. With no choice made, touch screens get low, and other machines are judged by the name of their graphics chip.

|                                                      | low        | mid                                           | high                                          |
| ---------------------------------------------------- | ---------- | --------------------------------------------- | --------------------------------------------- |
| People, cars                                         | 46, 20     | 90, 32                                        | 150, 44                                       |
| Shadow picture, pixels                               | 1024       | 2048                                          | 4096                                          |
| Distance of street detail                            | 260 m      | 390 m                                         | 520 m                                         |
| Reflections                                          | None       | Floor and water, one image every second frame | Also glass walls, two images per frame, finer |
| PBR surfaces, window frames, pipes, street furniture | No         | No                                            | Yes                                           |
| Glow                                                 | Yes        | Yes, wider                                    | Yes, wider                                    |
| Fog                                                  | Plain haze | Plain haze                                    | Volumetric, 20 steps                          |
| Corner shading                                       | No         | Yes                                           | Yes, finer                                    |
| Lamps that light the street                          | 0          | 4                                             | 6                                             |

Low and mid have to run on Intel graphics. Before you add something that is drawn for every pixel or makes the scene be drawn again, compare `node tools/perf.mjs low` and `node tools/perf.mjs mid` with `main`.

| Address                       | Does                                                                                                                         |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `?q=low`, `?q=mid`, `?q=high` | Sets the level. Join it to another with `&`, as in `?test&q=low`                                                             |
| `?test`, `?film`              | Load the game but do not start the loop. A tool calls `K.frame()` or `K.g.update()` itself. `film` also fixes the resolution |

## Looking inside from the console

Press F12 and open the console. `K` holds the game. Start playing first.

```js
K.geo.toLL(K.g.me().x, K.g.me().z); // where am I, as latitude and longitude
K.g.warp(...K.geo.fromLL(22.5448, 88.3426)); // take the car to the road nearest a point
K.env.st.hour = 19; // evening. K.env.st.rainT = 1 brings rain, 0 stops it
K.g.done = 3;
K.g.setNext(); // make the fourth mission the next one
K.renderer.info.render; // how much the last frame drew
```

`K.g.warp(K.g.next.x, K.g.next.z)` takes you to the person with the next job. Do these between missions. Changing `done` also changes your save at the next payment.

## Known traps

- **Places are found by position.** `update()` gives places 7 and 11, Eden Gardens and Victoria Memorial, a larger finding distance. Saves also store positions. Add to the end of `PLACES`.
- **Shaders are text.** They sit in strings, and many are pasted into three.js shaders with `.replace('#include <...>')`. If the marker is missing, nothing happens and nothing warns you. Mistakes appear only in the browser console. Check the look after updating three.js.
- **Each patched material needs its own key.** The last argument of `patch()` names the shader. Two different shaders with one key will share the first one.
- **Ground layers share one height.** They do not hide each other by depth. In `ground()`, later calls to `add()` are on top, are drawn first, and claim their pixels with the stencil. Put a new layer in the right place in that list. Do not lift it or change its `renderOrder`.
- **The city is frozen.** `still()` makes a group that never rechecks positions. If you move an object in it, call `updateMatrixWorld(true)` on that object. Put moving things in `scene`.
- **A flyover has no layers.** The map does not say which of two flyovers is above the other, so all decks are 7.4 m high, and where one ramp rises under another deck it passes through it. `nearRoad()` never returns a flyover: use `nearDeck()` for something that is up there.
- **Some positions are typed in.** The bridge, Victoria Memorial, the boats and the test for "near the river" use fixed metres. Changing the zero point breaks them.
- **Missions can get stuck.** Giving up works during `go()` and `until()`, but does nothing during `talk()`, `sleep()` and `fade()`. If a mission method crashes, the mission stays open, so read the console and reload.
- **`historic.js` and `landmarks.js` import each other.** Use what they share inside functions, not at the top of the file.
