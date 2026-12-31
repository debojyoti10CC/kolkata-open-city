# Contributing

Thanks for wanting to make this Kolkata better. You do not need to know three.js to help. Knowing the city counts for as much: a wrong shop name, a missing landmark or a clumsy Bengali line is worth fixing.

## Ways to help

| You know            | Try                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| Kolkata             | Report a wrong or missing place, suggest shop names, check the Bengali                                 |
| A little JavaScript | Add a place to find, a shop sign or a line of dialogue. See [recipes](#recipes)                        |
| three.js            | Model a landmark, a vehicle or a food stall                                                            |
| Games               | Controls, missions, driving feel, phone play                                                           |
| Nothing technical   | Play it and [tell us what broke](https://github.com/debojyoti10CC/kolkata-open-city/issues/new/choose) |

Issues marked [good first issue](https://github.com/debojyoti10CC/kolkata-open-city/labels/good%20first%20issue) are small and explained. Comment on one before you start, so two people do not do the same work. For anything big, such as a new district or mission, open an issue first and agree on the idea.

## Set up

You need [Node.js](https://nodejs.org) 22.13 or newer (but not 23), and Chrome, Chromium or Edge for the tests.

```sh
git clone https://github.com/debojyoti10CC/kolkata-open-city.git
cd kolkata-open-city
npm install
npm run dev
```

Open http://localhost:5178. The page reloads when you save. On a slow computer, use http://localhost:5178/?q=low.

There are no keys, accounts or downloads to set up. The map is already in the repository.

## Make a change

1. Fork the repository and make a branch.
2. Change something. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says which file does what.
3. Run the checks:

   ```sh
   npm run format
   npm run lint
   npm test
   ```

4. Open a pull request. Add a screenshot if it changes how something looks.

`npm test` opens the game in a hidden Chrome. It checks the controls, the menus, the driving, the flyovers, traffic giving way to people, a taxi fare, a tram ride, every metro line and all six missions. To run one part, name it: `npm test -- walk`, or `feel`, `flyover`, `people`, `rides`, `metro`, `missions`, `menu`. If it cannot find your browser, set `CHROME` to the browser's path.

The same checks run on every pull request.

## Recipes

### Add a shop sign

Add a line to `SIGNS` in `src/textures.js`: the Bengali name, then the small line in English. Invent the name. Please do not use real businesses. The picture that holds the signs has room for 64.

### Add a place to find

Add a line at the **end** of `PLACES` in `src/ui.js`:

```js
['Name in English', 'বাংলা নাম', 22.5726, 88.3639, 'One true and interesting sentence.'],
```

To get the numbers, right-click the spot in Google Maps and copy them. It must be where you can walk: latitude 22.538 to 22.603 and longitude 88.325 to 88.373, or within about 250 metres of a metro line or Biswa Bangla Sarani. Put it at the end because saved games remember places by their position in the list.

### Change what people say

Dialogue is in `LINES` in `src/story.js`. Keep lines short, dry and kind.

### Look at your change without playing to it

```sh
npm run shot -- out "play();run(200);fly(-864,25,1960,-864,22,2190);run(30)"
```

This saves `out-0.jpg`, a picture of Victoria Memorial with the game panels over it. `fly` takes the position of the camera, then the point it looks at, both as `x, y, z` in metres.

## House rules

- **Draw it in code.** Models, textures, sound and music are all made in code. Do not add downloaded models, images, fonts or audio.
- **Facts must be true.** Give a source in the pull request for a date, height or name.
- **No Google data.** Use Google Maps to look at a place, not to copy its data. Shapes and streets come from OpenStreetMap. If a street is wrong there, [fix it there](https://www.openstreetmap.org), and it will help everyone.
- **Keep it fast.** It must still run on an ordinary laptop. Try your change at `?q=low`.
- **Keep it respectful.** This is a real city in a real festival. No real people, and care with religious places.
- **AI tools are fine.** Much of this was written with one. You must still understand, run and check what you send.

Be kind to each other. Insults and harassment are removed, and so are people who keep it up.

## Licence

By contributing you agree that your work is shared under the [MIT licence](LICENSE).
