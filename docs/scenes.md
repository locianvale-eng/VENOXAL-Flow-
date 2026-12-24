# Ready-made scenes

Maps, charts, explainer scenes, overlays, backgrounds and whole-video recipes. You name a scene and fill in words and numbers.
They work in two places:

- **Story files**: a scene with `"use"` in `story.json`, or `{"recipe": ..., "data": {...}}` for a whole video. Then `node scripts/make.mjs story.json out/`.
- **The open editor (MCP)**: `list_scenes`, `add_scene`, `make_recipe_video`, and `"scene"` inside `script_to_video`.

`node scripts/scenes.mjs [name]` prints this list or the fields of one entry, always up to date.

Every order may also have: `say` (spoken words, story files and recipes), `look`, `background` (a name, or `{"image": "...", "dim": 0.4}`),
`overlay` (a list), `transition`, `duration`. Places are names ("India", "Kerala", "Paris") or `[longitude, latitude]`.
Unknown places and fields give an error that suggests the right name.

## Recipes
| Name | What it makes | Needs | Example data |
| --- | --- | --- | --- |
| `top5` | Top list, counts down to number 1 (any length). Each item: say, plus place, image or value for its picture. List the best first | title, intro, items | `{"title":"Longest *rivers* on Earth","intro":"These are the longest rivers on Earth.","unit":"km","items":[{"name":"Nile","place":"Egypt","value":6650,"say":"Number one, the Nile."},{"name":"Amazon","place":"Brazil","value":6400,"say":"Number two, the Amazon."}]}` |
| `history` | History story. Each event: year, text, say, plus place, from+to (journey), or image | title, intro, events | `{"title":"The *Titanic*","intro":"She was called unsinkable.","events":[{"year":"1912","text":"Sets sail","from":"Southampton","to":"New York","vehicle":"ship","say":"In April 1912 she left for New York."}]}` |
| `country` | Facts about a country: globe zoom, numbers, capital, states, neighbours, extra facts (any scene order with say) | country, intro | `{"country":"Japan","intro":"Japan is made of thousands of islands.","stats":{"say":"It is home to 124 million people.","items":[{"label":"People","value":124000000},{"label":"Prefectures","value":47}]},"capital":{"city":"Tokyo","say":"Its capital is Tokyo."},"facts":[{"use":"chart.counter","value":100,"label":"active volcanoes, about","say":"It has about 100 active volcanoes."}]}` |
| `compare` | A against B in rounds; each round has label, a, b (numbers) and say | a, b, intro, rounds | `{"a":"India","b":"China","intro":"India against China. Who is bigger?","rounds":[{"label":"People","a":1451,"b":1419,"unit":"M","say":"India has more people."}],"verdict":"So, who wins for you?"}` |
| `news` | News explained: headline, where, key points, number, quote | headline, say | `{"headline":"New bridge opens","say":"A new bridge has opened.","place":{"at":"Istanbul","say":"It stands in Istanbul."},"points":{"title":"What changes","items":["Shorter trips","Less traffic"],"say":"Trips get shorter and traffic drops."}}` |
| `data` | Story of one chart: title, the chart, what it means | title, intro, chart | `{"title":"How *fast* we grew","intro":"In 70 years the world tripled.","chart":{"use":"chart.line","say":"From 2.5 to almost 8 billion people.","unit":"B","labels":["1950","2020"],"series":[{"name":"World","values":[2.5,7.8]}]},"takeaway":{"text":"Three times more people","say":"That is three times more people."}}` |
| `quiz` | Quiz: questions with options, the answer is revealed | title, intro, questions | `{"title":"Can you get *all* right?","intro":"Only one in ten people gets all of these right.","questions":[{"text":"Largest ocean?","options":["Atlantic","Pacific"],"answer":1,"say":"Which ocean is the largest? It is the Pacific."}]}` |

## Scenes
| Name | What it shows | Example |
| --- | --- | --- |
| `map.country` | Fly from the globe to one country (or state/city) and make it glow | `{"use":"map.country","place":"India","value":"1.45 billion people"}` |
| `map.place` | Zoom to a city or point and drop a pin | `{"use":"map.place","place":"Istanbul","sub":"Turkey"}` |
| `map.route` | A line travels between places with a plane, ship, car, train, truck or walker. Ships stay on the sea (canals:false = no Suez or Panama) | `{"use":"map.route","from":"Mumbai","to":"Dubai","vehicle":"plane","label":"1,930 km"}` |
| `map.states` | A country with all its states; some can glow | `{"use":"map.states","country":"India","places":["Kerala","Goa"]}` |
| `map.state` | Zoom from a country into one of its states and lift it up | `{"use":"map.state","country":"India","state":"Kerala","value":"35 million people"}` |
| `map.values` | Colour countries or states by a number, with a legend | `{"use":"map.values","data":{"India":1451,"China":1419,"USA":345},"unit":"M","legend":"People, 2024"}` |
| `map.world` | Flat world map with some countries filled in, one after another | `{"use":"map.world","places":["India","Brazil","Egypt"]}` |
| `map.versus` | Two countries in two colours | `{"use":"map.versus","a":"India","b":"Pakistan"}` |
| `map.tour` | The camera visits several places in turn, a pin at each | `{"use":"map.tour","places":["Paris","Rome","Athens"]}` |
| `map.globe` | The Earth turning slowly, countries may glow | `{"use":"map.globe","places":["India"]}` |
| `chart.bars` | Bars lying down, biggest first (3 to 8 items, flags or pictures) | `{"use":"chart.bars","title":"Largest economies","unit":"T","prefix":"$","items":[{"label":"USA","value":29.2,"flag":"USA"},{"label":"China","value":18.7,"flag":"China"}]}` |
| `chart.columns` | Standing columns (2 to 6 items) | `{"use":"chart.columns","title":"Users","unit":"M","items":[{"label":"2023","value":12},{"label":"2024","value":31}],"highlight":"2024"}` |
| `chart.line` | A line that draws itself over time (1 to 4 lines) | `{"use":"chart.line","title":"World population","unit":"B","labels":["1950","1990","2020"],"series":[{"name":"World","values":[2.5,5.3,7.8]}]}` |
| `chart.race` | Ranking race: bars overtake each other as time runs | `{"use":"chart.race","title":"Most people","unit":"M","frames":["1950","2024"],"series":[{"name":"India","values":[357,1451],"flag":"India"},{"name":"China","values":[544,1419],"flag":"China"}]}` |
| `chart.donut` | Shares of a whole as a ring (2 to 5 parts) | `{"use":"chart.donut","title":"What is air made of?","unit":"%","items":[{"label":"Nitrogen","value":78},{"label":"Oxygen","value":21},{"label":"Other","value":1}]}` |
| `chart.counter` | One huge number that counts up | `{"use":"chart.counter","value":14400,"label":"blinks every day"}` |
| `chart.stats` | Cards with 2 to 6 numbers | `{"use":"chart.stats","title":"India in numbers","items":[{"label":"States","value":28},{"label":"Union territories","value":8}]}` |
| `chart.ranking` | Numbered top list, counts down to number 1 | `{"use":"chart.ranking","title":"Longest rivers","unit":"km","items":[{"label":"Nile","value":6650},{"label":"Amazon","value":6400}]}` |
| `chart.progress` | Percent rings (1 to 4) | `{"use":"chart.progress","items":[{"label":"Water on Earth","value":71}]}` |
| `chart.people` | "7 out of 10" drawn as people | `{"use":"chart.people","value":7,"of":10,"label":"7 out of 10 people"}` |
| `text.title` | Big opening title; *stars* colour a word | `{"use":"text.title","kicker":"History","text":"The *fall* of Rome","subtitle":"In 60 seconds"}` |
| `text.chapter` | Chapter card with a big number | `{"use":"text.chapter","number":2,"text":"The escape"}` |
| `text.list` | List, items appear one by one (marks: check, cross, dot) | `{"use":"text.list","title":"Three reasons","items":["Water","Soil","Trade"]}` |
| `text.steps` | Steps joined by a line | `{"use":"text.steps","title":"How it works","items":[{"text":"Melt sand","note":"1,414 °C"},{"text":"Slice it"}]}` |
| `text.timeline` | Years on a line (2 to 7 events) | `{"use":"text.timeline","title":"Road to freedom","events":[{"at":"1857","text":"First uprising"},{"at":"1947","text":"Independence"}]}` |
| `text.compare` | A against B: points, or rows with a winner | `{"use":"text.compare","left":{"title":"India","flag":"India"},"right":{"title":"China","flag":"China"},"rows":[{"label":"People","left":"1.45B","right":"1.42B","winner":"left"}]}` |
| `text.quote` | Quote with name and photo | `{"use":"text.quote","text":"I think, therefore I *am*.","by":"René Descartes","role":"Philosopher"}` |
| `text.headline` | Newspaper cutting, a marker runs over key words. Only for real headlines or clearly invented examples | `{"use":"text.headline","text":"Water found under the surface of Mars","mark":"under the surface"}` |
| `text.definition` | A word and its meaning | `{"use":"text.definition","word":"Inflation","text":"When the same money buys less."}` |
| `text.question` | Question, with 2 to 4 options and the answer revealed (answer = 0 for the first) | `{"use":"text.question","text":"Which country has the most time zones?","options":["Russia","France"],"answer":1}` |
| `text.myth` | Myth struck out, then the fact | `{"use":"text.myth","myth":"Bats are blind.","fact":"Bats can see."}` |
| `text.profile` | A person or thing: photo, name, facts | `{"use":"text.profile","name":"Marie Curie","role":"Physicist","facts":[{"label":"Born","value":"1867"}]}` |
| `text.picture` | Full-screen photo with slow zoom and a caption | `{"use":"text.picture","image":"/path/photo.jpg","caption":"Cairo, 1920"}` |
| `text.outro` | Ending with a subscribe button that gets clicked | `{"use":"text.outro","text":"Follow for *more*","handle":"@yourchannel"}` |
| `background` | Only a moving background | `{"use":"background","background":"waves"}` |

## Overlays
`name`, `subscribe`, `location`, `source`, `handle`, `progress`, `stamp`, `breaking`, `number`. Example: `{"use": "map.country", "place": "India", "overlay": [{"type": "name", "text": "Asha Rao", "sub": "Historian"}]}`

## Looks, map styles, backgrounds
- `midnight`: navy and amber (default): facts, tech, money
- `earth`: satellite maps: countries, nature, travel
- `daylight`: bright and clean: education, health
- `vintage`: old paper: history
- `neon`: loud: gaming, space, future
- `news`: red newsroom: current events

Map styles: `satellite`, `terrain`, `dark`, `night`, `vintage`, `light`, `neon`, `political`. Backgrounds: `gradient`, `grid`, `particles`, `bokeh`, `paper`, `rays`, `waves`, `stars`, `dots`, `plain`.

## Good to know
- India's borders follow Natural Earth's India point of view: all of Jammu and Kashmir, Ladakh with Aksai Chin, and Arunachal Pradesh are inside India.
- Maps are part of the repository (`public/maps`, 16 MB) and need no internet. They are sharp for the world, countries and states. For streets and harbours use the satellite tiles in [job-files.md](job-files.md).
- Ships look for a way over water. `"canals": false` keeps them out of Suez and Panama; the history recipe does that for years before 1869.
- Sources: borders, rivers, cities and relief from Natural Earth (public domain); small towns and English town names from GeoNames (CC BY 4.0); Earth pictures from NASA. `scripts/credits.mjs` prints both lines.
- To rebuild the map data: `sh scripts/maps/build.sh`.

## Where the code is
`src/engine/scenes/`: `presets.ts` (catalogue, short orders, recipes), `mapScene.ts` with `mapGround.ts`, `charts.ts`, `explainers.ts`, `overlays.ts`,
`backgrounds.ts`, `kit.ts` (looks). A new scene: draw it in its file, then add one line with a working example to `SCENES`; the tests run every example.
