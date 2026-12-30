<div align="center">

# কলকাতা · Kolkata, an open city

**An open-world story game set in Kolkata during Durga Puja.**
It runs in the browser, with no install and no account.

[![Play the game](https://img.shields.io/badge/▶_Play_it_now-f6b91a?style=for-the-badge&labelColor=a3172d)](https://kolkata-open-city.vercel.app)

[![Live on Vercel](https://img.shields.io/website?url=https%3A%2F%2Fkolkata-open-city.vercel.app&label=Vercel&logo=vercel&up_message=live&down_message=down)](https://kolkata-open-city.vercel.app)
[![Check](https://github.com/debojyoti10CC/kolkata-open-city/actions/workflows/check.yml/badge.svg)](https://github.com/debojyoti10CC/kolkata-open-city/actions/workflows/check.yml)
[![Views of this page](https://hits.sh/github.com/debojyoti10CC/kolkata-open-city.svg?label=views&color=a3172d)](https://hits.sh/github.com/debojyoti10CC/kolkata-open-city/)
[![Stars](https://img.shields.io/github/stars/debojyoti10CC/kolkata-open-city?color=f6b91a)](https://github.com/debojyoti10CC/kolkata-open-city/stargazers)
[![Forks](https://img.shields.io/github/forks/debojyoti10CC/kolkata-open-city?color=f6b91a)](https://github.com/debojyoti10CC/kolkata-open-city/forks)
[![Contributors](https://img.shields.io/github/contributors/debojyoti10CC/kolkata-open-city)](https://github.com/debojyoti10CC/kolkata-open-city/graphs/contributors)
[![MIT licence](https://img.shields.io/github/license/debojyoti10CC/kolkata-open-city)](LICENSE)

[Play](https://kolkata-open-city.vercel.app) · [Contribute](CONTRIBUTING.md) · [How it works](docs/ARCHITECTURE.md) · [Report something](https://github.com/debojyoti10CC/kolkata-open-city/issues/new/choose)

<a href="https://kolkata-open-city.vercel.app"><img src="docs/trailer.webp" width="760" alt="Scenes from the game: Howrah Bridge, Park Street, the Maidan, Victoria Memorial, rain at night and the immersion"></a>

</div>

## The story

Haru Kaku's 1962 yellow taxi goes to the scrapyard after this Puja unless someone finds the money. You have five hundred rupees, his keys and six jobs, from Mahalaya morning to the immersion on Dashami.

![Haru Kaku says: You drive like your father. That is not praise.](docs/haru-kaku.jpg)

## Look around

|                                                                                 |                                                                              |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Victoria Memorial](docs/victoria.jpg) Victoria Memorial                       | ![Howrah Bridge](docs/bridge.jpg) Howrah Bridge                              |
| ![Dalhousie Square](docs/dalhousie.jpg) Dalhousie Square                        | ![Park Street](docs/park-street.jpg) Park Street                             |
| ![A metro platform with a train](docs/metro.jpg) The metro at Howrah Maidan     | ![Biswa Bangla Gate](docs/biswa-bangla-gate.jpg) Biswa Bangla Gate, New Town |
| ![The taxi on a flyover at dusk](docs/flyover.jpg) Over the Park Street flyover | ![The taxi on a wet street at night](docs/rain.jpg) Park Street in the rain  |
| ![A tram beside a bus](docs/tram.jpg) A tram on its way to Shyambazar           | ![The pandal](docs/pandal.jpg) The pandal                                    |

![The city map with a route, streets and metro lines](docs/map.jpg)

## What is in it

- About 28,000 buildings and 5,300 streets, on their real footprints, from Kumortuli to Bhowanipore and across the river to Howrah
- The Kolkata Metro: ride the Blue, Green, Purple, Orange and Yellow lines from end to end, under the river and over the streets. Stretches that are not open yet are there too, without trains
- Biswa Bangla Sarani, from the airport side to New Town and Sector V, with Biswa Bangla Gate, Eco Park and about 50,000 more buildings along it and the metro
- Victoria Memorial, Howrah Bridge and Station, the GPO, Writers' Building, the High Court, Raj Bhavan, the Town Hall, the Indian Museum, St Paul's, St John's, St Andrew's, Nakhoda Mosque, New Market, Shaheed Minar, Princep Ghat, the Oberoi Grand and more. Each is modelled in code on its mapped footprint, and the best known were checked against photographs
- Six story missions, taxi fares, and places to find
- Trams that run on the mapped tracks, which you can ride
- Lane markings, rounded kerbs, crossings, manholes and speed breakers. The car leans, dips and slides, and it feels a kerb
- Traffic that keeps left, crowds, a clock, rain and wet streets
- Flyovers you can drive over, with the street still open below
- A city map where any point opens in Google Maps or Street View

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

## Thank you

The game went online on 28 December 2026. By 30 December, [the post about it on X](https://x.com/debojyotidm/status/2137846855686103508) had:

| Views | Likes | Bookmarks | Replies | Reposts |
| ----- | ----- | --------- | ------- | ------- |
| 10.8K | 185   | 69        | 34      | 12      |

<a href="https://x.com/debojyotidm/status/2137846855686103508"><img src="docs/x-post.jpg" width="420" alt="The post on X: GTA, but it's Kolkata edition. 10.8K views"></a>

And people started to build it. The first pull requests from the community:

- [@SamimNaser](https://github.com/SamimNaser) made Esc close the pause menu ([#13](https://github.com/debojyoti10CC/kolkata-open-city/pull/13))
- [@ame-ml-ai](https://github.com/ame-ml-ai) stopped a new game from replacing a saved one without asking ([#14](https://github.com/debojyoti10CC/kolkata-open-city/pull/14))
- [@A2-37](https://github.com/A2-37) turned the street lamps over the road ([#15](https://github.com/debojyoti10CC/kolkata-open-city/pull/15)) and added gentler steering ([#16](https://github.com/debojyoti10CC/kolkata-open-city/pull/16))
- [@dipansrimany2006](https://github.com/dipansrimany2006) made the flyovers real roads ([#17](https://github.com/debojyoti10CC/kolkata-open-city/pull/17))

[![Everyone who has contributed](https://contrib.rocks/image?repo=debojyoti10CC/kolkata-open-city)](https://github.com/debojyoti10CC/kolkata-open-city/graphs/contributors)

## Credits and licence

The code is under the [MIT licence](LICENSE). The map data has its own licence, below.

- Streets, buildings, water, parks and tram and metro lines © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. `public/city.json`, `public/outer.json` and `public/outer` are derived from that data and are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
- The game does not contain Google map data. It links out to Google Maps and Street View.
- Inspired by [Jaipur, an open city](https://playjaipur.vercel.app/). This is a separate project with its own code, art and story, and has no connection to its makers.
- Built with [three.js](https://threejs.org), [postprocessing](https://github.com/pmndrs/postprocessing) and [N8AO](https://github.com/N8python/n8ao). Fonts: Galada, Baloo Da 2 and Hind Siliguri.
- All models, textures, sound and music are generated in code.

Most heights, all shopfronts and all people are invented. Do not use it to find your way around.
