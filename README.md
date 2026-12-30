# কলকাতা · Kolkata, an open city

**[Play it](https://kolkata-open-city.vercel.app)** · [Contribute](CONTRIBUTING.md) · [How it works](docs/ARCHITECTURE.md)

[![Check](https://github.com/debojyoti10CC/kolkata-open-city/actions/workflows/check.yml/badge.svg)](https://github.com/debojyoti10CC/kolkata-open-city/actions/workflows/check.yml)

An open-world story game set in Kolkata during Durga Puja. It runs in the browser, with no install and no account.

![Victoria Memorial](docs/victoria.jpg)

Haru Kaku's 1962 yellow taxi goes to the scrapyard after this Puja unless someone finds the money. You have five hundred rupees, his keys and six jobs, from Mahalaya morning to the immersion on Dashami.

## What is in it

- About 28,000 buildings and 5,300 streets, on their real footprints, from Kumortuli to Bhowanipore and across the river to Howrah
- The Kolkata Metro: ride the Blue, Green, Purple, Orange and Yellow lines from end to end, under the river and over the streets. Stretches that are not open yet are there too, without trains
- Biswa Bangla Sarani, from the airport side to New Town and Sector V, with Biswa Bangla Gate, Eco Park and about 50,000 more buildings along it and the metro
- Victoria Memorial, Howrah Bridge and Station, the GPO, Writers' Building, the High Court, Raj Bhavan, the Town Hall, the Indian Museum, St Paul's, St John's, St Andrew's, Nakhoda Mosque, New Market, Shaheed Minar, Princep Ghat, the Oberoi Grand and more. Each is modelled in code on its mapped footprint, and the best known were checked against photographs
- Six story missions, taxi fares, and places to find
- Trams that run on the mapped tracks, which you can ride
- Lane markings, rounded kerbs, crossings, manholes and speed breakers. The car leans, dips and slides, and it feels a kerb
- Traffic that keeps left, crowds, a clock, rain and wet streets
- A city map where any point opens in Google Maps or Street View

|                                         |                                   |
| --------------------------------------- | --------------------------------- |
| ![Dalhousie Square](docs/dalhousie.jpg) | ![Howrah Bridge](docs/bridge.jpg) |
| ![Park Street](docs/park-street.jpg)    | ![The pandal](docs/pandal.jpg)    |

## Controls

| Key               |                                                                   |
| ----------------- | ----------------------------------------------------------------- |
| W A S D or arrows | Move and drive                                                    |
| F                 | Get in or out, ride a tram or the metro                           |
| E                 | Talk, go into a metro station and out                             |
| Space             | Handbrake. In the metro: change line, or skip to the next station |
| Shift             | Run                                                               |
| H, C, R           | Horn, camera, back to the road                                    |
| M                 | Map                                                               |
| Esc               | Pause, time of day, rain, sound, gentler steering                 |

On a phone, use the stick on the left and the buttons on the right. A laptop or desktop with its own graphics chip looks best. Add `?q=low`, `?q=mid` or `?q=high` to the address to choose the detail level yourself.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer (but not 23).

```sh
git clone https://github.com/debojyoti10CC/kolkata-open-city.git
cd kolkata-open-city
npm install
npm run dev
```

Then open http://localhost:5178. There are no keys or accounts to set up.

| Command         |                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev`   | The game, reloading as you edit                                                                                                |
| `npm run build` | The finished site, in `dist`. Any static host can serve it                                                                     |
| `npm test`      | Plays the controls, a fare, a tram ride, every metro line and all six missions in a hidden Chrome                              |
| `npm run lint`  | Checks the code style. `npm run format` fixes it                                                                               |
| `npm run data`  | Rebuilds the city from newer map data. Run `sh tools/fetch-osm.sh` and `sh tools/fetch-outer.sh` first, on Windows in Git Bash |

## Help build it

Know a corner of Kolkata that is wrong or missing? You are who this needs, whether or not you write code.

- [Report a place, a bug or an idea](https://github.com/debojyoti10CC/kolkata-open-city/issues/new/choose)
- [Good first issues](https://github.com/debojyoti10CC/kolkata-open-city/labels/good%20first%20issue)
- [How to contribute](CONTRIBUTING.md), with recipes for shop signs, places and dialogue
- [How the code works](docs/ARCHITECTURE.md)

## Credits and licence

The code is under the [MIT licence](LICENSE). The map data has its own licence, below.

- Streets, buildings, water, parks and tram and metro lines © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. `public/city.json`, `public/outer.json` and `public/outer` are derived from that data and are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
- The game does not contain Google map data. It links out to Google Maps and Street View.
- Inspired by [Jaipur, an open city](https://playjaipur.vercel.app/). This is a separate project with its own code, art and story, and has no connection to its makers.
- Built with [three.js](https://threejs.org), [postprocessing](https://github.com/pmndrs/postprocessing) and [N8AO](https://github.com/N8python/n8ao). Fonts: Galada, Baloo Da 2 and Hind Siliguri.
- All models, textures, sound and music are generated in code.

Most heights, all shopfronts and all people are invented. Do not use it to find your way around.
