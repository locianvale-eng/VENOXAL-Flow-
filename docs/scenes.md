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
<!-- recipes -->
| Name | What it makes | Needs | Example data |
| --- | --- | --- | --- |
| `border` | Strange border: flight along it, why it is there, the reveal. beats: list of {say, q (question on the screen), and a picture: use, cut, border, river, coast, from+to, frames, places, image, value, items, year+text, or place (with close or value)} | a, b, hook, beats | `{"a":"Spain","b":"Portugal","hook":{"say":"This border has hardly moved in seven hundred years. Why?","text":"Europe's *oldest* border?"},"beats":[{"say":"It runs for more than a thousand kilometres.","q":"How long is it?","places":["Spain","Portugal"]},{"say":"A treaty drew it in 1297.","year":1297,"text":"Treaty of Alcañices"}],"reveal":{"say":"And for much of the way, the border is simply a river.","river":"Tagus"},"end":{"say":"And that brings us back to where we started."}}` |
| `island` | Lonely island: a dot in the ocean, how far it is, who lives there. to = nearest land; seabed: words show the mountain under it | place, hook, beats | `{"place":"Easter Island","to":"Santiago","hook":{"say":"This tiny dot is one of the loneliest places on Earth."},"seabed":{"say":"What you see is only the top of a mountain.","parts":{"island":"Island","mountain":"Volcano"}},"beats":[{"say":"So how did people ever find it?","q":"Who found it first?","from":"Tahiti","to":"Easter Island","vehicle":"ship"}],"end":{"say":"And that brings us back to where we started."}}` |
| `formed` | How a country formed: its land year by year. frames: {year, places (countries or states of today), say} | country, hook, frames | `{"country":"Italy","hook":{"say":"Two hundred years ago, Italy was not a country.","text":"Italy did *not* exist"},"frames":[{"year":1861,"places":["Italy"],"say":"In 1861 the kingdom was proclaimed."}],"end":{"say":"And that brings us back to where we started."}}` |
| `war` | Why a war started: two sides, red arrows for from+to, the spark as the reveal | a, b, hook, beats | `{"a":"Germany","b":"Poland","year":1939,"hook":{"say":"One morning in 1939 changed the world."},"beats":[{"say":"Troops crossed the border before dawn.","q":"Who moved first?","from":"Berlin","to":"Warsaw"}],"end":{"say":"And that brings us back to where we started."}}` |
| `vanished` | Vanished place: it is struck off the map, what was there, where it went | place, hook, beats | `{"place":"Aral Sea","hook":{"say":"The fourth largest lake in the world is gone.","text":"Where did it *go?*"},"beats":[{"say":"Its rivers were turned towards cotton fields.","q":"Who took the water?","river":"Amu Darya"}],"end":{"say":"And that brings us back to where we started."}}` |
| `wonder` | Engineering wonder: hard zoom to it, how it is built (cut: tunnel, dam ...), numbers | place, hook, beats | `{"place":"Channel Tunnel","hook":{"say":"Under this water, trains run at 160 kilometres an hour.","text":"Wait, *what?*"},"beats":[{"say":"The tunnel lies deep below the sea.","cut":"tunnel","parts":{"tunnel":"Rail tunnel","sea":"English Channel"}},{"say":"It is fifty kilometres long.","q":"How long is it?","value":50,"unit":"km"}],"end":{"say":"And that brings us back to where we started."}}` |
| `disaster` | Disaster story: countdown, what happened hour by hour, the cause as the reveal | place, hook, beats | `{"place":"Krakatoa","hook":{"say":"Three, two, one. The loudest sound ever heard."},"beats":[{"say":"Below the island, magma had been rising for months.","cut":"volcano","parts":{"magma":"Magma chamber"}},{"say":"People heard it almost five thousand kilometres away.","q":"How far did it reach?","use":"map","camera":[{"t":0,"fit":["Krakatoa","Mauritius"]}],"elements":[{"type":"ruler","from":"Krakatoa","to":"Mauritius"}]}],"end":{"say":"And that brings us back to where we started."}}` |
| `feeling` | A story by its feeling: impossible = impossible, but true: something that cannot be, every step makes it stranger, then the reason; wrong = everyone is wrong about this: the belief comes first and is struck out on a word (ban); mistake = one small mistake: calm, then a tiny thing, then everything follows from it, the camera rising each time; owns = who owns this: every side pulls at it; claims = the countries, they become figures; vanished = what if it vanished: the place is struck off the map, then what would follow; worse = it gets worse: numbered steps, each one bigger than the last, the biggest one after a silence. hook, steps (each may ask with q), turn, answer (after a short silence), end; the open questions, the music and the silence are set by itself. Pictures of the steps: use, cut, border, river, coast, from+to, frames, places, image, value, items, year+text, or place (with close or value), realms, sticker | feeling, place, hook, steps, answer | `{"feeling":"owns","place":"Falkland Islands","claims":["Argentina","United Kingdom"],"hook":{"say":"Two countries pull at these small islands. So who owns them?","text":"Who *owns* this?"},"steps":[{"say":"Argentina says they are its own.","place":"Argentina","q":"Then why are they British?"},{"say":"But Britain has ruled them since 1833.","place":"United Kingdom"}],"answer":{"say":"In 2013 the islanders were asked. All but three voted to stay British.","sticker":"ballot"},"end":{"say":"Argentina still says no."}}` |
| `reasons` | "4 reasons why ...": hook, numbered reasons, the turn, the real reason last, a surprise, back to the start. reasons: list of {title, say, sticker, ban (word on which it is struck out), and a picture: use, cut, border, river, coast, from+to, frames, places, image, value, items, year+text, or place (with close or value), realms} | place, hook, reasons | `{"place":"Hawaii","hook":{"say":"Hawaii is made of islands, but almost nobody there travels by boat. Why?","text":"Islands *without* boats?"},"reasons":[{"title":"Rough water","say":"The first reason is the water between them.","sticker":"wave"},{"title":"Planes","say":"And a flight takes less than an hour.","sticker":{"name":"plane","at":"Honolulu"}}],"turn":{"say":"But that is not the real reason.","sticker":{"name":"question","at":"Honolulu"}},"end":{"say":"So there are islands everywhere, and no boats."}}` |
| `journey` | One person's journey: the portrait travels along one line through the whole video. who: {name; a famous name brings its old painting, otherwise image or sticker}; stops: list of {to, say, q, sticker (what stands in the way), ban, via, year}; the last stop is the answer | who, start, hook, stops | `{"who":{"name":"Marco Polo"},"start":"Venice","hook":{"say":"At seventeen he left home, and came back twenty four years later.","text":"24 years *away*"},"stops":[{"to":"Jerusalem","say":"First he sails east.","sticker":"galleon"},{"to":"Beijing","say":"Then he crosses the deserts of Asia on foot.","sticker":"camel","q":"How far did he get?"}],"end":{"say":"And at home, nobody knew his face."}}` |
| `conquest` | "How X conquered Y": the realm grows step by step with its true old borders. realm = name in the old maps (node scripts/scenes.mjs realms <name>); leader: {name, sub; a famous name brings its old painting, otherwise image or sticker}; steps: list of {year, say, q, against (other realms), arrow: [from, to], sticker, ban}; the last step is the answer | realm, from, hook, steps | `{"realm":"Ottoman Empire","from":1360,"leader":{"name":"Mehmed II","sub":"Sultan"},"hook":{"say":"A small realm wanted the strongest city in the world. How did it win?","text":"How did they *win?*"},"steps":[{"year":1444,"say":"First it took the land around it.","sticker":{"name":"soldier","at":"Edirne","n":4}},{"year":1481,"say":"Then the great guns came.","arrow":["Edirne","Istanbul"],"sticker":{"name":"cannon","at":"Istanbul"}}],"end":{"say":"And the small realm was an empire."}}` |
| `whycountry` | "Why is X a country?": today's small outline stays on the map while the big realms around it come and go. pieces: list of {say, q, realms + year (old borders), or any picture, sticker, ban}; reason = the real answer | country, hook, pieces, reason | `{"country":"Luxembourg","hook":{"say":"It is smaller than many cities. So why is Luxembourg a country?","text":"Why is this a *country?*"},"pieces":[{"say":"For centuries it belonged to a huge empire.","realms":["Holy Roman Empire"],"year":1400},{"say":"And its fortress was one of the strongest in Europe.","sticker":"fort"}],"reason":{"say":"Its neighbours could not agree who should have it, so nobody got it.","sticker":"treaty"},"end":{"say":"That is why this dot is still a country."}}` |
| `top5` | Top list, counts down to number 1 (any length). Each item: say, plus place, image or value for its picture. List the best first | title, intro, items | `{"title":"Longest *rivers* on Earth","intro":"These are the longest rivers on Earth.","unit":"km","items":[{"name":"Nile","place":"Egypt","value":6650,"say":"Number one, the Nile."},{"name":"Amazon","place":"Brazil","value":6400,"say":"Number two, the Amazon."}]}` |
| `history` | History story. Each event: year, text, say, plus place, from+to (journey), or image | title, intro, events | `{"title":"The *Titanic*","intro":"She was called unsinkable.","events":[{"year":"1912","text":"Sets sail","from":"Southampton","to":"New York","vehicle":"ship","say":"In April 1912 she left for New York."}]}` |
| `country` | Facts about a country: globe zoom, numbers, capital, states, neighbours, extra facts (any scene order with say) | country, intro | `{"country":"Japan","intro":"Japan is made of thousands of islands.","stats":{"say":"It is home to 124 million people.","items":[{"label":"People","value":124000000},{"label":"Prefectures","value":47}]},"capital":{"city":"Tokyo","say":"Its capital is Tokyo."},"facts":[{"use":"chart.counter","value":100,"label":"active volcanoes, about","say":"It has about 100 active volcanoes."}]}` |
| `compare` | A against B in rounds; each round has label, a, b (numbers) and say | a, b, intro, rounds | `{"a":"India","b":"China","intro":"India against China. Who is bigger?","rounds":[{"label":"People","a":1451,"b":1419,"unit":"M","say":"India has more people."}],"verdict":"So, who wins for you?"}` |
| `news` | News explained: headline, where, key points, number, quote | headline, say | `{"headline":"New bridge opens","say":"A new bridge has opened.","place":{"at":"Istanbul","say":"It stands in Istanbul."},"points":{"title":"What changes","items":["Shorter trips","Less traffic"],"say":"Trips get shorter and traffic drops."}}` |
| `data` | Story of one chart: title, the chart, what it means | title, intro, chart | `{"title":"How *fast* we grew","intro":"In 70 years the world tripled.","chart":{"use":"chart.line","say":"From 2.5 to almost 8 billion people.","unit":"B","labels":["1950","2020"],"series":[{"name":"World","values":[2.5,7.8]}]},"takeaway":{"text":"Three times more people","say":"That is three times more people."}}` |
| `quiz` | Quiz: questions with options, the answer is revealed | title, intro, questions | `{"title":"Can you get *all* right?","intro":"Only one in ten people gets all of these right.","questions":[{"text":"Largest ocean?","options":["Atlantic","Pacific"],"answer":1,"say":"Which ocean is the largest? It is the Pacific."}]}` |
<!-- /recipes -->

The seven map stories (`border` to `disaster`) open with a hook, ask a new question in every beat (`q`), keep the `answer` for `reveal` and close
with an ending. A beat gets its picture from its fields: `cut`, `border`, `river`, `coast`, `at` (a town), `from` + `to`, `frames`, `places`, `image`,
`value`, `items`, `year` + `text`, `place`, or any scene with `use`. An answer that is said too early is an error; a long stretch without a question gives a tip.
A subscribe button is never added by itself: ask for it with `outro` or `handle`.

Your own recorded voice: `"voice": "/path/file.m4a"` beside `recipe`. Write the whole script in the `say` texts, the scenes follow the spoken words.

## Scenes
Any scene may also be a hook (`hook.*`, the first 3 seconds) or an ending (`end.*`). `cut.*` and `shot.*` scenes are rendered by Blender (minutes, once; then kept). In `shot.*` the actor is a word: `"model": "caravel"` takes the fitting model of the library, else a built-in one; `models` gives several (the two people of `shot.talk`, different trucks); `time` is day, sunset or grey.
<!-- scenes -->
| Name | What it shows | Example |
| --- | --- | --- |
| `map.country` | Fly from the globe to one country (or state/city) and make it glow | `{"use":"map.country","place":"India","value":"1.45 billion people"}` |
| `map.place` | Zoom to a city or point and drop a pin; close: "city" or "district" flies down onto real satellite pictures | `{"use":"map.place","place":"Istanbul","sub":"Turkey"}` |
| `map.city` | One zoom from the map into the real city in 3D, for every town: satellite map, then all its houses with streets and trees from the air (end: "street" = on down into a street). Only for a close look at a town, a country stays a map. word = the 3D city is there on that spoken word; from = where the zoom begins; time, landmarks, street as in shot.city. Blender | `{"use":"map.city","place":"Delhi"}` |
| `map.flight` | One flight without a stop, from a few seconds to a whole video: points with place + width (metres across the picture) or fit (countries), pitch, heading, and t or word (arrives on that spoken word; "leave": true = leaves on it); follow = goes along with a route or line; style = the map changes on the way. "shot.*" and "cut.*" after it are entered and left without a cut | `{"use":"map.flight","keys":[{"place":"Istanbul","width":14000000},{"place":"Istanbul","width":90000},{"place":"Istanbul","width":7000,"pitch":55,"heading":40}]}` |
| `map.move` | A satellite move by name, never still: spiral = dives from space to a place and turns on the way down; hop = flies in arcs from place to place ("places"), low at each of them; chase = flies behind a vehicle (from, to) or along a coast, river or border (along), turns with every bend; orbit = circles around a place; slide = glides sideways past a place; low = flies low over the ground towards a place, the horizon in sight; reveal = starts close, pulls far out and turns: the place becomes a dot; tilt = looks straight down, then lifts its eyes to the horizon. width = metres across the picture close up, far = far away; word = arrives on that word; side: -1 = turns the other way | `{"use":"map.move","move":"spiral","place":"Lae","label":"Lae","width":30000}` |
| `map.route` | A line travels between places with a plane, ship, car, train, truck or walker (model: "farmer", "woman", "soldier" ... = a real person who walks there). Ships stay on the sea (canals:false = no Suez or Panama) | `{"use":"map.route","from":"Mumbai","to":"Dubai","vehicle":"plane","label":"1,930 km"}` |
| `map.bearing` | A line of constant compass direction from a place: always the same angle to north. Straight on the flat map (view: "flat"), a spiral into the pole on the globe (usual). bearing = degrees clockwise from north or "NE"; km = length (usual: to the pole); angle: false = without the angle marks | `{"use":"map.bearing","from":"Delhi","bearing":60,"label":"Always 60°"}` |
| `map.states` | A country with all its states; some can glow | `{"use":"map.states","country":"India","places":["Kerala","Goa"]}` |
| `map.state` | Zoom from a country into one of its states and lift it up | `{"use":"map.state","country":"India","state":"Kerala","value":"35 million people"}` |
| `map.values` | Colour countries or states by a number, with a legend | `{"use":"map.values","data":{"India":1451,"China":1419,"USA":345},"unit":"M","legend":"People, 2024"}` |
| `map.flags` | Countries filled with their own flags, one after another; the camera shows all of them | `{"use":"map.flags","countries":["Switzerland","Denmark"]}` |
| `map.world` | Flat world map with some countries filled in, one after another | `{"use":"map.world","places":["India","Brazil","Egypt"]}` |
| `map.versus` | Two countries in two colours | `{"use":"map.versus","a":"India","b":"Pakistan"}` |
| `map.tour` | The camera visits several places in turn, a pin at each | `{"use":"map.tour","places":["Paris","Rome","Athens"]}` |
| `map.realms` | Realms of old maps with the true borders of their years, one colour each, names inside. from and to = they grow and shrink while the year runs; era: 1812 = also the borders of everybody else in that year | `{"use":"map.realms","realms":["Ottoman Empire"],"from":1400,"to":1683}` |
| `map.globe` | The Earth turning slowly, countries may glow | `{"use":"map.globe","places":["India"]}` |
| `map.border` | Fly along the border between two neighbours while it lights up | `{"use":"map.border","a":"India","b":"Nepal"}` |
| `map.river` | Fly along a river from its source, it lights up | `{"use":"map.river","river":"Nile"}` |
| `map.coast` | Fly along the coast of a country | `{"use":"map.coast","place":"Norway"}` |
| `map.island` | A lonely island: far away a dot in the ocean, then the dive to its satellite picture. to = nearest land, the distance is measured | `{"use":"map.island","place":"Easter Island","to":"Santiago"}` |
| `map.skydive` | Fall from space down to a place without a cut (zoom 13 = streets as fields of houses) | `{"use":"map.skydive","place":"Istanbul"}` |
| `map.zoomout` | From the ground up into space without a cut: the place becomes a dot | `{"use":"map.zoomout","place":"Istanbul"}` |
| `map.orbit` | The camera circles around a place (mountain, city, bay) | `{"use":"map.orbit","place":"Mount Fuji"}` |
| `map.truesize` | A country is lifted and laid over another place, with its true size | `{"use":"map.truesize","place":"Greenland","over":"India"}` |
| `map.loop` | Last scene: the camera flies back to the first picture of the video, so a Short loops without a jump | `{"use":"map.loop"}` |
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
| `cut.mountain` | A mountain sliced open: a cave, bunker or tunnel inside. Blender; words on: inside, peak, rock | `{"use":"cut.mountain","inside":"bunker","parts":{"inside":"Hidden bunker"}}` |
| `cut.lake` | A lake (crater: true for a crater lake) cut in half, with depth marks. Blender; words on: water, bottom, shore | `{"use":"cut.lake","crater":true,"marks":[100,300],"parts":{"bottom":"Lake bed"}}` |
| `cut.trench` | An ocean trench: the camera sinks past the depth marks. Blender; words on: surface, seabed, bottom | `{"use":"cut.trench","marks":[2000,6000,10000],"parts":{"bottom":"Deepest point"}}` |
| `cut.volcano` | A volcano with its magma chamber, vent and smoke. Blender; words on: magma, vent, crater, lava | `{"use":"cut.volcano","parts":{"magma":"Magma chamber","vent":"Vent","crater":"Crater"}}` |
| `cut.iceberg` | An iceberg: first only the tip above the water, then the camera sinks and shows the rest. With cover: "dirt", size: [30, 60] and depth: 26 (metres) it is sliced: dirt, ice, sea floor, bedrock, a depth ruler that counts up; reveal = second when the dirt dissolves (false = never), grounded: false = it floats. Blender; words on: above, below, waterline, dirt, ice, seabed, bedrock, water | `{"use":"cut.iceberg","parts":{"above":"What you see","below":"What you do not"}}` |
| `cut.tunnel` | A rail tunnel under the sea, a train runs through. Blender; words on: tunnel, sea, seabed | `{"use":"cut.tunnel","parts":{"tunnel":"Rail tunnel","sea":"Sea"}}` |
| `cut.layers` | The Earth cut open: crust, mantle, core. Blender; words on: crust, mantle, lower, outer, inner | `{"use":"cut.layers","parts":{"crust":"Crust","mantle":"Upper mantle","lower":"Lower mantle","outer":"Outer core","inner":"Inner core"}}` |
| `cut.dam` | A dam in section: lake behind it, river below, pipe to the turbines. Blender; words on: wall, lake, river, pipe | `{"use":"cut.dam","parts":{"wall":"Concrete wall","pipe":"To the turbines"}}` |
| `cut.fence` | A border fence between two sides, and how deep it goes (left, right = ground colours, depth = 2 to 25). Blender; words on: fence, foundation, left, right | `{"use":"cut.fence","parts":{"fence":"Border fence","foundation":"Goes underground"}}` |
| `cut.island` | A small island is the top of a mountain on the seabed: the camera sinks along it. Blender; words on: island, mountain, seabed | `{"use":"cut.island","parts":{"island":"The island","mountain":"A whole mountain"}}` |
| `shot.ground` | The real ground of a place in 3D (heights and satellite picture): the camera glides down to it. After map.flight it goes on from the very same picture. Blender | `{"use":"shot.ground","place":"Istanbul"}` |
| `shot.city` | The real buildings of a place in 3D (OpenStreetMap) with windows, streets, trees: the camera comes from the air down into a street (end: "air" = stays above). After map.flight it goes on from the same place. landmarks: real models at their true place and size (Red Fort, Qutub Minar, Jama Masjid, Humayun's Tomb or own ones), the camera ends in front of the first; street: "india" = auto-rickshaws, coloured houses with flat roofs, shop signs; houses: "all" = also the houses OpenStreetMap does not have (new stories do this by themselves); across = metres of city that are built; roofs: "flat" = no red roofs (dry countries). Blender | `{"use":"shot.city","place":"New York","time":"sunset"}` |
| `shot.plane` | A plane flies past above the clouds (over: "land" = above mountains). Blender | `{"use":"shot.plane"}` |
| `shot.helicopter` | A helicopter flies to a small green island (place: arctic, desert, sea, city, mountain or island). Blender | `{"use":"shot.helicopter"}` |
| `shot.ship` | A ship at sea with waves and a wake. Blender | `{"use":"shot.ship"}` |
| `shot.train` | A train on its track through the country. Blender | `{"use":"shot.train"}` |
| `shot.trucks` | A row of trucks on a road (count 1 to 8). Blender | `{"use":"shot.trucks","ground":"desert"}` |
| `shot.submarine` | A submarine under water, light from above. Blender | `{"use":"shot.submarine"}` |
| `shot.caravan` | Camels walk through the dunes behind their leader (count 1 to 9). Blender | `{"use":"shot.caravan"}` |
| `shot.soldiers` | Soldiers march in step (count 1 to 16). Blender | `{"use":"shot.soldiers"}` |
| `shot.walk` | One person (model: man or farmer, woman, boy, girl, old man, old woman, worker, scientist, pilot, diver, soldier, astronaut, young man, young woman, young indian man, young indian woman, businessman, tourist, police officer, fisherman) walks along a road (action: "run" = runs, "swim" = swims in the sea, "dive" = under water, "climb" = up a ladder on a cliff). road: false = no road, over open ground; trail: "#ffc814" = a glowing line on the ground behind the person. Blender | `{"use":"shot.walk"}` |
| `shot.talk` | Two people face to face, the lips follow the voice (actions for both: idle, talk, point, wave, shocked, sit, salute, jump, land, look, scared, happy; or on a word: [{"who": 2, "do": "shocked", "word": "gone"}]). Blender | `{"use":"shot.talk"}` |
| `shot.wall` | One person stands in front of a real mountain, made from real height data and satellite pictures (place: a mountain or [longitude, latitude] of its top; side: north, east, south, west = where the person stands, usual: where it looks highest). The camera goes from the person's back to the whole wall. action: look, idle, talk, point, wave, shocked, sit, salute, jump, land, look, scared, happy; face: "camera" or "wall". Labels hold on to "peak". Blender | `{"use":"shot.wall","place":"Nanga Parbat"}` |
| `shot.person` | One person faces the camera (action: idle, talk, point, wave, shocked, sit, salute, jump, land, look, scared, happy); with "talk" the lips follow the voice. Several on words: actions: [{"do": "scared", "word": "noise"}]. Blender | `{"use":"shot.person","action":"wave"}` |
| `shot.fall` | One person falls: place "hole" (runs and leaps into a hole in the ground), "sky" (from high above the clouds) or "tunnel" (deep into the earth). Out again: "up" (rises through the tunnel, slower and slower), "daylight" (the mouth is near), "edge" (comes up out of the hole, stops at the rim: actions: [{"m": 10, "word": "Ten"}, {"do": "reach", "word": "hand"}, {"m": 0, "word": "stop"}], m = metres below the edge). at = second of the leap into the hole. Blender | `{"use":"shot.fall","place":"tunnel"}` |
| `shot.earth` | The cut Earth: the globe opens, its layers show, a straight tunnel between any two places, a person falls through it with real depth, speed and time (no air, no friction). closed: true = starts with the whole globe, which then opens; run: [first, last] = minutes of the fall shown in this scene ([0, 20] = to the middle; the way takes about 40, later minutes = back again and again); gravity: true = an arrow to the middle of the Earth; close: true = the camera goes with the person; numbers: false = no speed and depth. Blender | `{"use":"shot.earth","from":"Delhi","to":"New York","closed":true}` |
| `shot.explosion` | A building blows up: flash, fire, smoke, flying pieces (at = second of the blast). Blender | `{"use":"shot.explosion","ground":"desert"}` |
| `shot.storm` | A ship in a storm: high waves, rain, lightning (over: "land" = palms on the shore). Blender | `{"use":"shot.storm"}` |
| `shot.scan` | A laser sheet runs over a thing and turns it into a hologram net (model = any model word, or "iceberg" or "island"; sweeps = how often). Blender | `{"use":"shot.scan","model":"submarine"}` |
| `shot.size` | Straight from above: how large a place really is, two rulers count up (area: [30, 60] metres). With to: { name, distance } the camera pulls back and shows the metres to a second place. Blender | `{"use":"shot.size","area":[30,60],"name":"The island","to":{"name":"Next island","distance":700}}` |
| `shot.build` | One scene built from several things and actions, each on its spoken word. place: arctic, sea, grass, desert, snow, steppe. objects: island or iceberg (size, cover, inside, depth), drill, house, flag or any 3D model. actions: move, land, takeoff, appear, disappear, dissolve, cut, drill, scan. camera: low, side, top, orbit, follow, section, away. Blender | `{"use":"shot.build","place":"arctic","objects":[{"name":"island","model":"island","size":[30,60],"cover":"dirt"},{"name":"heli","model":"helicopter"}],"actions":[{"who":"heli","do":"land","on":"island","t":2.6}],"camera":[{"look":"heli","from":"low"},{"look":"island","from":"top","t":3.4}]}` |
| `shot.cutout` | A real person out of ready pictures, 30 to 40 times quicker than shot.person: on a map or the globe (place, or from and to; view: "globe"), on ready ground (ground: grass, desert, snow, steppe, ice; go: right, left, near, away), on a photo (image, horizon 0 to 1) or a background. Feet stay fixed to the ground. first: true = on a map the person is there from the very first picture, not after a moment. model = man, woman, boy, girl, old man, old woman, worker, scientist, pilot, diver, soldier, astronaut; moves: walk, run, idle, talk, point, wave, shocked, fall; actions on words | `{"use":"shot.cutout","place":"Cairo","actions":[{"do":"wave","t":2}]}` |
| `film.beach` | A real beach from above with parasols; its sand can go and come back | `{"use":"film.beach","actions":[{"do":"vanish","word":"stole"}]}` |
| `film.dig` | Diggers and trucks take the sand of a beach away, at night with their lamps (time: "day") | `{"use":"film.dig","diggers":2}` |
| `film.count` | A field full of trucks (or of your own cut-out picture), a number counts up while the camera goes back | `{"use":"film.count","value":500,"prefix":"Up to","unit":"truckloads"}` |
| `film.building` | Hotels by the sea from a drone; the beach in front of them can vanish | `{"use":"film.building","actions":[{"do":"vanish","word":"no"}]}` |
| `film.lineup` | Dark figures at a police height wall (people: 1 to 9), and a witness room beside it | `{"use":"film.lineup","people":5,"actions":[{"do":"witness","word":"witness"},{"do":"fall","text":"CASE","word":"case"},{"do":"leave","word":"Nobody"}]}` |
| `film.flight` | Satellite flight with real heights, moving sea, clouds, pins, a flag in the country (km = width on the screen). Quicker than map.flight without a graphics card | `{"use":"film.flight","keys":[{"at":"Jamaica","km":1500},{"at":"Jamaica","word":"Jamaica"},{"at":[-77.58,18.49],"km":12,"pitch":44,"word":"here"}],"flag":"Jamaica"}` |
| `hook.scale` | Opening, scale shock: a country is laid over another one at its true size | `{"use":"hook.scale","place":"Greenland","over":"India","text":"Greenland is *not* that big"}` |
| `hook.border` | Opening, impossible border: at once along the border, two colours | `{"use":"hook.border","a":"Spain","b":"Morocco","text":"Why is this border *here*?"}` |
| `hook.missing` | Opening, missing place: a country is struck off the map | `{"use":"hook.missing","place":"New Zealand","text":"Maps keep *forgetting* this country"}` |
| `hook.trick` | Opening, wrong-map trick: a wrong name on a place, then it is struck out. as = the wrong name | `{"use":"hook.trick","place":"Istanbul","as":"Capital of Turkey","text":"What is *wrong* here?"}` |
| `hook.countdown` | Opening, countdown 3-2-1 over a place, the camera falls while it runs | `{"use":"hook.countdown","place":"Kuwait","from":3,"text":"Three seconds to *disaster*"}` |
| `hook.zoom` | Opening, "wait, what?": the globe, then one hard zoom onto a tiny spot with a circle | `{"use":"hook.zoom","place":"Baarle-Nassau","text":"Wait, *what?*"}` |
| `hook.beforeafter` | Opening, before and after: the same land in two years | `{"use":"hook.beforeafter","before":{"year":1914,"places":["Austria","Hungary","Czechia","Slovakia","Croatia","Slovenia","Bosnia and Herzegovina"]},"after":{"year":1920,"places":["Austria"]},"text":"Where did it *go?*"}` |
| `hook.drop` | Opening, something falls onto the map with a thud: text, a picture (image) or a flag (country) | `{"use":"hook.drop","at":"Tunguska","drop":"2,150 km²","text":"What *fell* here?"}` |
| `end.question` | Ending: a question to the viewer over the map | `{"use":"end.question","text":"Would *you* live there?","place":"Longyearbyen"}` |
| `end.loop` | Ending: back to the first picture, so the Short loops | `{"use":"end.loop"}` |
| `end.twist` | Ending, twist: one place lights up and the answer falls onto it | `{"use":"end.twist","place":"France","text":"12 time zones"}` |
| `end.pullback` | Ending: the camera rises from the place until it is a dot on the globe | `{"use":"end.pullback","place":"Easter Island"}` |
| `end.next` | Ending: a tease for the next video, its place stays a question mark | `{"use":"end.next","place":"Suriname","text":"Next: the country *nobody* knows"}` |
| `background` | Only a moving background | `{"use":"background","background":"waves"}` |
<!-- /scenes -->

Pins that change on a spoken word: `"pins":[{"at":[-30,83],"label":"1978","color":"brown"}, ...], "change":{"word":"ICE","color":"blue","label":"Ice"}` turns all pins of the scene, one after another. A pin may have its own `change`, and `"t"` (a second) works instead of `word`. Fields: word, t, color, label, sub.

## Things on a map
Every `map.*` scene takes `"countries": ["Switzerland", {"name": "Denmark", "fill": "flag", "enter": "wipe", "t": 1}]`: the flag fills the shape of the
country (own proportions, raised edge, white outline, the land shows through). `fill` = `flag` (default), `glow`, `fill`, `lift`, `outline` or a colour; `enter` = `pop` (default) or `wipe`. More fills and entrances: [New map tools](#new-map-tools).
Without a camera all of them are framed; `map.flags` is the ready-made scene for it. In hand-written `geo` specs: `countries: [{ "name": "Denmark", "fill": "flag" }]`.
Flags on poles and round badges move apart by themselves; what still overlaps or is cut by the edge is an error in `qa` and `look`.

Every `map.*` scene takes `"elements": [...]`; `t` = seconds from the start of the scene.
<!-- elements -->
| Type | What it is | Example |
| --- | --- | --- |
| `name` | big letters that belong to the map: lying on land or sea at a place, along a river, coast, border or points (curved), inside the shape of a country or realm ("inside"), or with stand:true as 3D letters with a shadow. Mountains, haze and light go over them; km = length on the ground, sink = 0 to 0.7 of the standing letters hidden in the mountains; lift: 1 = flat letters pulled up off the map; glow 0 to 1; sweep:true = a band of light | `{"type":"name","at":"Arabian Sea"}` |
| `realm` | a realm of an old map with its borders of that year; from and to = it grows and shrinks through the years; stays:true = it is there from the first moment. The name stands inside (name: text, or false); year:true shows the running year | `{"type":"realm","place":"Ottoman Empire","from":1400,"to":1683,"year":true}` |
| `sticker` | a small picture that lives: drops in, moves a little, answers a word, leaves. name = one of 212 (node scripts/scenes.mjs stickers; the most used are realistic, drawn:true = the drawing), a famous person ("Napoleon" = an old painting), or image = your photo. The app keeps it off names, captions and other stickers (fixed:true = exactly here) and chooses the size. badge: "circle" or "hexagon"; to (and via) = it travels there, trail:true = it draws its line (before = places it came through earlier); react = a spoken word or second, do = jump, shake, pulse, spin, grow, fall or ban; ban = the word on which it is crossed out in red; n = several | `{"type":"sticker","name":"crown","at":"London","label":"The king"}` |
| `banner` | a hanging banner with a portrait and a name: the old painting of a famous person comes by the name (node scripts/scenes.mjs people); image = a photo, or sticker = one of the stickers (otherwise a king); side: left, right or center | `{"type":"banner","name":"Mehmed II","sub":"Sultan"}` |
| `scroll` | a parchment that unrolls at the top with a year or a few words; from and to = the year runs | `{"type":"scroll","from":1444,"to":1453}` |
| `year` | a big year at the top; from and to = it runs; scroll:true = on a parchment | `{"type":"year","from":1900,"to":1947}` |
| `years` | borders that change by year: each frame has year and places | `{"type":"years","frames":[{"year":1914,"places":["Austria","Hungary"]},{"year":1920,"places":["Austria"]}]}` |
| `count` | a number that counts up, on a place or at the bottom | `{"type":"count","to":1450,"unit":"M","label":"people","at":"India"}` |
| `ruler` | a measuring line; the real distance is worked out | `{"type":"ruler","from":"Mumbai","to":"Dubai"}` |
| `flag` | a waving flag on a pole | `{"type":"flag","at":"India"}` |
| `flags` | many flags: one on each of "places", or n of "country" spread "over" a place | `{"type":"flags","places":["France","Germany","Italy"]}` |
| `badge` | a round flag | `{"type":"badge","at":"Japan"}` |
| `arrow` | a curved war arrow | `{"type":"arrow","from":"Berlin","to":"Warsaw"}` |
| `hatch` | a disputed area in moving stripes | `{"type":"hatch","place":"Western Sahara"}` |
| `spread` | a colour that runs over places from one point | `{"type":"spread","places":["Italy","France","Spain"],"from":"Rome"}` |
| `line` | a glowing line: border [a, b], river, coast, points, or file (GPX, KML, GeoJSON) | `{"type":"line","border":["India","Nepal"]}` |
| `zone` | an area that grows from a point (or several) with a rough, living edge: sickness, war, ash, a language; km = how far; edge rough or soft; on: land or all | `{"type":"zone","from":"Goma","km":180,"edge":"rough"}` |
| `area` | an area out of an own file (GeoJSON or KML); only = the properties it must have; then like an entry of "countries" | `{"type":"area","file":"examples/areas.geojson","only":{"zone":"+5:30"},"fill":"lines"}` |
| `ring` | the ring of a landing: opens fast on the ground and gets thin; n = how many | `{"type":"ring","at":"Rome"}` |
| `card` | a photo card (or only text) with a white edge, tied to its place by a line; it grows out of the end of the line | `{"type":"card","at":"Cairo","text":"Cairo","sub":"founded in 969"}` |
| `people` | dots of people: value / per, or n | `{"type":"people","place":"Egypt","n":110}` |
| `shape` | a country moved over another place, true size kept | `{"type":"shape","place":"Greenland","over":"India"}` |
| `circle` | a hand-drawn circle around a place | `{"type":"circle","at":"Malta"}` |
| `point` | a big bouncing arrow at a place | `{"type":"point","at":"Singapore"}` |
| `cutout` | a photo or video without its background (cut out by itself) that stands on the map with a shadow, in the colours of the place; what: thing, person or green | `{"type":"cutout","image":"rocket.jpg","at":"Florida"}` |
| `smoke` | smoke that rises from a place (volcano, factory, fire); color for dark or coloured smoke | `{"type":"smoke","at":"Mount Etna","color":"#4a4a4a"}` |
| `drop` | something falls onto the map with a thud: text, image or a flag (country) | `{"type":"drop","at":"Tunguska","text":"BOOM"}` |
| `countdown` | 3, 2, 1 in the middle of the picture | `{"type":"countdown","from":3}` |
| `object` | a 3D object standing on the map: a built-in vehicle or a model of the library; heading in degrees, spin = degrees per second. model can be a person (farmer, young woman, boy, old man, tourist, police officer ...) with action: wave, talk, point, happy, scared, look, jump, sit, salute, walk, run; on words: acts: [{"do":"wave","word":"hello"}] | `{"type":"object","at":"Suez","vehicle":"ship","heading":20}` |
| `person` | a real person out of ready pictures (no Blender, quick): stands at a place, or walks from -> to (via) with the feet fixed to the ground. model = man; action = walk, run, idle, talk, point, wave, shocked, fall; on words: acts: [{"do":"wave","word":"hello"}]; heading = where they look, compass degrees; size 1 = about a sixth of the picture's height; first: true = there from the very first picture | `{"type":"person","at":"Cairo","action":"wave"}` |
| `drain` | the sea runs dry and shows the real sea floor (GEBCO heights): land bridges, trenches, shelves; to = metres the sea falls (120 = ice age; without it everything), dur = seconds, until = the water comes back. The heights are real, the draining is a simulation | `{"type":"drain","to":200,"dur":3}` |
| `flood` | water on the real heights of a place, on tilted maps too: kind sea (default) rises by "rise" metres and stops at every ridge; river swells by "rise" in its valley (at = a point on it); dam breaks at "at" with "rise" metres of water behind it and runs down the valley for "hours" (default 3); tsunami spreads from "at" with its real speed, hours = 8. The word SIMULATION and the metres or hours always stand on the picture (label = other words). No dikes, tides or houses are in it | `{"type":"flood","kind":"sea","rise":70,"dur":4}` |
| `flows` | wind or sea currents as glowing threads that really move that way: what = wind (average of a month over many years, month = 7) or currents (average of 2012); n = how many. Measured averages, not the weather of a day; the small line on the picture says so (label = other words, false = none). Flight and ship lanes are not there: no free data for monetised videos | `{"type":"flows","what":"wind","month":7}` |
| `towers` | where people live, as towers of light on the map: height = people in a cell of the real population grid (2020). place = only this country or state; the small line says how many people the tallest one stands for (label: false = none) | `{"type":"towers","place":"Egypt"}` |
| `block` | a square piece of the land comes out of the map as a solid block (real heights, the map picture on top), turns and goes back into its place before the scene ends: at = middle (left out: where the camera looks), km = side (left out: fits the picture), turn = degrees, high = how many times higher the heights are drawn (left out: so that they can be seen), stay = true to stay out. The layers on the cut sides are drawn, not measured; the small line says so (label: false = none) | `{"type":"block","at":[86.92,27.99],"km":30}` |
| `sun` | the real light of a day and an hour: night line, long shadows of the mountains, city lights on the dark side. date = "2026-06-21" or "06-21", hour = sun time where the camera ends (utc: true = UTC), to = the hour it runs to, toDate = the day it runs to; clock = date and hour on the picture; lights: false = no city lights. Worked out from the position of the sun | `{"type":"sun","date":"06-21","hour":15,"to":20}` |
| `photos` | the same place in other years: satellite pictures of Landsat, 1984 to today, 30 m per dot, that change on the map while the camera flies; years = list, one may be {"year": 2005, "t": {"word": "five"}}; dur = seconds for all; label false = no year on screen. Each picture is the middle of the year and the years beside it, without clouds | `{"type":"photos","years":[1986,2000,2023]}` |
| `character` | a country as a soft body with eyes and thin arms: do = look, push, pull, hide, sweat, sleep, laugh, angry, shock; push and pull need "to" (the neighbour), look may have it; acts = several one after the other, each on a word: [{"do":"push","to":"France","word":"pushes"}] | `{"type":"character","place":"Germany","do":"push","to":"France"}` |
| `tiny` | a place too small to see, enlarged in a glass | `{"type":"tiny","place":"Monaco"}` |
<!-- /elements -->

### New map tools
Where each one was seen, with video time and length: [tools-geo.md](tools-geo.md). A story with all of them: `examples/story-map-tools.json`. Without these fields nothing changes.
- **Countries** (`countries`, `highlights`): `"fill": "lines" | "dots" | "grid"` = a moving pattern; `"enter": "trace2"` (border from two ends) or `"grow"` (from the capital); `"dur"` seconds; `"glow": 0.6`; `"sweep": true` (band of light once, or the second); `{"group": ["France", "Spain"], "label": "West"}` = one outline round all; `{"file": "zones.geojson", "only": {"zone": "+5:30"}}` = an own area; `"size": "map"` = the name grows with the map.
- **Scene**: `"mapCard": true` or `{"ground": "blueprint" | "paper" | "navy", "grid": true, "outline": 6, "shadow": 0.4, "cut": "sheet" | "land"}`; `"glow": 0.6` for all borders, lines and names; `"morphFrom": "Kenya"` or `"previous"` = the shape turns out of that country.
- **Copies**: any element or pin takes `"repeat": {"count": 7, "step": [120, 0], "delay": 0.08}` (km east, km north), or `"ring": 300` (km), `"to": "Dubai"`, `"stepDeg": [15, 0]`, with `rows`, `jitter`, `grow`.
- **Camera curve**: `"curve": "snap"` or `{"name": "snap", "strength": 0.8}` on a scene or the whole story: `steady`, `smooth`, `settle`, `launch`, `snap`, `overshoot`. It replaces the kick rhythm there. In the editor: Keyframe tool, one button with a small picture per curve and one slider.
- **Transition** `ink`: the next picture spreads as an ink spot.
- **Empty check**: `node scripts/empty.mjs story.json` (also inside `make.mjs`, after the robot check) names, before the render and over the whole video, every place where only the map and the caption are to be seen for over 1.8 s, or where nothing new comes for over 4 s (16:9: 1.5 times as long), with the words spoken there and an element that could come on one of them. Copy the line into `elements` of the scene and check that it is true and fits. `"emptyCheck": false` switches it off.
- **Real sounds by themselves**: `library/starter` holds 404 recordings (CC0, Freesound), chosen for every kind of moment; they are always there, no pack has to be fetched. Sounds made in code are only a last stand-in. Music that is missing is fetched by `make.mjs` (`node scripts/packs.mjs music story.json`, Kevin MacLeod, CC BY 4.0, credit line added); a story without `music` gets `cinematic`, `"music": false` = none. The big packs still add more: `packs.mjs import`. Build the set again: `scripts/dev/starter-sounds.py`.
- **Living camera**: `"living": true` on the story (new stories have it; includes `natural`). The map turns to and fro all the time (1.7 to 3.3 degrees a second, at most 15 degrees from its heading, never so far that what is spoken about leaves the picture), every zoom carries 6 to 11 degrees of turn, there are more zooms, the globe rolls too, fast moves are blurred (ground only, names stay sharp, about the same render time), the speed runs on into the next map scene, and close, tilted maps show the real shape of the mountains. `"living": false` on a scene or story = as before. Captions are smaller (56 instead of 78 px) unless `captions` says otherwise. Code: `src/engine/living.ts`, `smear.ts`.
- **Satellite moves by name**: `{"use":"map.move","move":"spiral","place":"Lae","width":30000,"word":"Lae"}`. `spiral` dives from space and turns, through a layer of clouds (`"cloudDive": false` = without); `hop` flies in arcs (`"places":["Port Moresby",{"place":"Lae","word":"Lae"}]`); `chase` flies behind a vehicle (`from`, `to`, `via`, `vehicle`) or along a line (`"along":{"coast":"Norway"}`, `{"river":"Nile"}`, `{"border":["India","Nepal"]}`) and leans into the bends; `orbit`, `slide`, `low`, `reveal`, `tilt` take a `place`. `width` = metres across the picture close up, `far` = far away, `turn` degrees, `"side": -1` = the other way round. `"cloudDive": true` works on `map.flight` and `map.skydive` too.
- **Roads**: a route or chase whose `via` holds more than six coordinates is drawn as a road: its real bends, no dots at the points between (living stories).
- **Rain forest and other cloudy land**: where no clear Sentinel-2 picture exists, every cloud is replaced from the next picture, as on coasts; what stays cloudy stays white.
- All eight moves in one story: `examples/story-living.json`.
- **Photo beside the map**: overlay `split` (`image`, `side` top or bottom, `share` 0.2 to 0.6, `label`, `word` or `t`, `dur`).
- **Natural motion**: `"natural": true` on the story or a scene = zoom time from zoom size, a speed limit, things come slightly apart. `node scripts/robot.mjs story.json` (also inside `make.mjs`) names mechanical scenes before the render; `"robotCheck": false` switches it off.

## Sound and music
Every scene brings its own sounds by meaning: a plane is a jet, a ship a horn and waves, a word a key click, a big camera move a big whoosh. Real recordings
from your sound packs come first (folder names are the tags), our own pack is the stand-in, 
`"sfx": {"density": "low" | "normal" | "high"}` on the story: `low` = cuts, big moves and hits; `normal` = every visible action; `high` (default for 9:16) = also every
caption phrase, big moments in layers (riser, whoosh, hit + sub, tail) and soft details, at least 2 effects per second. Every scene gets a background (wind, sea, ice, city, engine ...)
from its words; `"bed": "city"` on a scene chooses. Effects stay 5 to 8 dB under the voice, one file never comes twice within 5 s.
Pops come at most once every 1.1 s (the ones between become a soft brush) and stay quiet; soft whooshes, water, wind and low hits are preferred. Scraping, scratching, scissors, knives and
erasers are never picked by themselves: ask for them with `cues` or `sfx`. All effects pass one filter that takes the sting out of them.
Finished clips have nothing to attach sounds to, so list them: `"cues": [{"t": 6.42, "sound": "stamp"}, {"t": 28.7, "sound": "drill", "dur": 0.8}]` on the story (seconds of the
video) or on a scene (seconds of the scene). `sound` = a kind below or a folder name of your sound packs. `qa.mjs job.json video.mp4 --words` proves with Whisper that the words stay clear.
`"sfx": false` keeps a scene quiet; `"sfx": "hit"` or `"sfx": [{"t": 1.2, "kind": "horn"}]` adds one (`t` may be negative: before the scene). Kinds:
<!-- sounds -->
`cut`, `move:s`, `move:m`, `move:l`, `pop`, `key`, `type`, `tick`, `clock`, `ding`, `wrong`, `draw`, `steel`, `stamp`, `paper`, `number`, `pin`, `ring`, `ruler`, `card`, `arrow`, `eraser`, `textpop`, `detail`, `soft`, `typing`, `scan`, `drill`, `sub`, `tail`, `flag`, `thud`, `hit`, `boom`, `riser`, `drum`, `rumble`, `crack`, `thunder`, `splash`, `drop`, `sonar`, `coin`, `cheer`, `plane`, `helicopter`, `horn`, `train`, `car`, `truck`, `submarine`, `rocket`, `camel`, `horse`, `steps`, `march`, `heartbeat`, `siren`, `scream`, `laugh`, `skid`, `brake`, `breathing`, `bed:sea`, `bed:rain`, `bed:under`, `bed:wind`, `bed:ice`, `bed:desert`, `bed:lava`, `bed:cave`, `bed:water`, `bed:fire`, `bed:crowd`, `bed:battle`, `bed:forest`, `bed:city`, `bed:engine`, `bed:heli`, `bed:space`, `bed:air`
<!-- /sounds -->

Upload pack (`upload.txt`, made by `make.mjs`): three titles to choose from, description, tags and a question to pin, all from the story's own words. Name where numbers and
dates come from: `"sources": ["World Bank 2024, https://..."]` (they go into the description; the checklist says when numbers have none).
Own words: `"upload": { "titles": [], "intro": "", "pinned": "", "hashtags": [], "tags": [] }`. Thumbnail: `"thumb": { "at": 12.5, "title": "ONE\nSHOT" }`.

Music (story file): `"music": "tense"`, or two or three tracks: `[{"mood": "tense"}, {"mood": "epic", "at": 5, "drop": 5}]`. `at` = the scene where the track
begins, `drop` = the moment its drop falls on (a scene number, `{"word": "1917"}` or `{"t": 20}`). Recipes choose two moods by themselves when the library has
music; `"music": false` switches that off. `"from": 36` starts a track at its second 36, `"level": 20` = dB under the voice (default 17, never nearer than 13). Leave `level` and `volume` out: the mix is right by itself. Plain mood words work (epic, tense, mysterious, action, war, calm, happy, modern, medieval, asia ...).
`cinematic`, `adventure`, `mystery` and `epic` prefer real instruments (strings, brass, woodwinds, piano, harp, marimba) and leave out synth, electronic and horror pieces; `horror` and `electronic` are moods of their own.
`node scripts/library.mjs incompetech "The Descent"` fetches a named piece with its author, licence and credit line; `incompetech --mood cinematic --count 5` fetches five for a mood (`--list` only shows them).
Music as a file: `"music": {"file": "The_Descent.mp3"}`. A piece of the Incompetech list gets its credit line by itself (title, maker and length are compared). Any other file needs `"credit": "Title by Name, licence, link"`, or credits, qa and the upload text warn that its licence is not known.
The start of the track is chosen by itself: strong beats fall on the big moments (hits, landings, cuts), its own build arrives at the twist in the last third of the video, and it steps back softly for a moment (never to silence) before the biggest one. `"music": {"file": "...", "big": {"word": "ice"}}`
says which moment that is; `"breath": false` keeps the music on, `"fit": false` begins at the start of the track, `from` and `drop` always win.
Sound check (`make.mjs`, before the render): Whisper hears the voice alone and the finished mix. Where a word is lost, exactly the sounds on it are moved a little or made quieter and it listens again, up to three times. The changes are listed;
`"soundCheck": false` on the story switches it off, `node scripts/fixsound.mjs job.json --check` only listens.

Captions are repaired in the same way (`scripts/fixlook.mjs`): when they lie on a text, a model or a place that is spoken about, the captions of that
scene move up or down, as little as possible, one height per scene. What cannot be repaired is listed before the render. `"lookCheck": false` on the
story switches it off, `node scripts/fixlook.mjs job.json --check` only looks.

Without a graphics card the ground of the ready-made maps is drawn with 3 of 4 dots per side and enlarged; names, coast lines, models and captions keep
every dot. `--best` draws the ground in full too.
Only library tracks with a free licence are used; `credits.txt` lists them.
`qa.mjs` and `inspect.mjs --job` report the distance of the music from the voice in five parts of the video (about 17 dB at the start, never closer than 11 dB), holes in the music deeper than 10 dB,
effects and pops a second, and a track that lives below 150 Hz (a phone cannot play it).

## Leaving again
`until` on a highlight, country, pin, route or element = the second in which it goes: `4`, or a spoken word `{"word": "Denmark"}` (the first time it is said after the thing came in; `"occ": 1` counts from the start of the video).
`{"use": "map.route", ..., "until": 5}` takes line, vehicle, label and dots away. `overlays` (year, typed, count, text) work on ready-made scenes too.

## Overlays
`name`, `subscribe`, `location`, `source`, `handle`, `progress`, `stamp`, `breaking`, `number`. Example: `{"use": "map.country", "place": "India", "overlay": [{"type": "name", "text": "Asha Rao", "sub": "Historian"}]}`

## Looks, map styles, backgrounds
- `midnight`: navy and amber (default): facts, tech, money
- `earth`: satellite maps: countries, nature, travel
- `daylight`: bright and clean: education, health
- `vintage`: old paper: history
- `neon`: loud: gaming, space, future
- `news`: red newsroom: current events

`"earth": "fine"` at the top of a story (new stories have it): sharper land, blue lakes, a thin atmosphere, the real Milky Way and thousands of stars behind every globe and behind `shot.earth`. Without it, or with `"plain"`, the old look stays.

Map styles: `satellite`, `terrain`, `relief`, `dark`, `night`, `vintage`, `light`, `neon`, `political`. Backgrounds: `gradient`, `grid`, `particles`, `bokeh`, `paper`, `rays`, `waves`, `stars`, `dots`, `plain`.

## One flight from space to the ground, and into 3D
```json
[{ "use": "map.flight", "say": "...", "keys": [{ "place": "Istanbul", "width": 14000000 }, { "place": "Istanbul", "width": 90000 }, { "place": "Istanbul", "width": 7000, "pitch": 55, "heading": 40 }] },
 { "use": "shot.ground", "say": "...", "width": 3000, "pitch": 66 }]
```
`width` = metres of ground across the picture, `heading` = compass direction of the view, `t` = second (or `{"word": "city"}`); without it the times are shared out. The camera
does not stop between points and rises between far places. Works anywhere; it stops by itself where the pictures end (Landsat north of 82.7 degrees, used from about 440 km across on, because the ready-made map is coarse there; about 900 km across at
the poles) and says so. `shot.ground` takes the last camera of the flight as its first one, so the map turns into real 3D ground without a cut.

### One zoom from the map into a city (`map.city`)
```json
{ "use": "map.city", "place": "Delhi", "sub": "India", "word": "house", "say": "Zoom closer, and the whole city rises out of the map, house by house." }
```
Works for every town the map knows (about 16,000), for landmarks and for `[longitude, latitude]`. Satellite map down to about 5 km across, then the same picture goes on with 7 km of city in 3D (`across`: 1500 to 12000 m).
- `word` = the 3D city is there on that word; without it after half of the scene. `from` = where the zoom begins. `end`: `"air"` (usual) or `"street"`. `time`, `heading`, `width`, `landmarks`, `street`, `labels` as in `shot.city`.
- New stories have `"cities": "3d"`: a `map.place` with `close: "city"` or `"district"` on a town becomes a `map.city`, and every `shot.city` gets all houses. A zoom to a country, or to a town without `close`, stays a map. `"cities": "flat"`, or a story without the field: as before.
- Houses: OpenStreetMap, then the ones Google and Microsoft found in satellite pictures (Overture Maps, ODbL, no key). Delhi: 14,245 before, 72,716 now. Only where a street net has no houses at all, plain ones are made up; the log says how many. Heights are estimates where nobody entered one: do not present them as facts. The credit line comes by itself.
- No height is soft (with `"earth": "fine"`, in every new story): the ready-made map, NASA's 600 m pictures from about 2,000 km across, 10 m pictures from about 400 km, then the 3D city. Further down the land takes the colours of the picture; in 3D every roof has the colour it has on the satellite picture, trees stand where the picture is green, railways have their tracks.
- After a city the next `map.city` begins anew high above its own place.
- The point of a town in the list can lie beside it: the camera goes to the fullest part within 1.5 km.

### A real city in 3D (`shot.city`)
```json
{ "use": "shot.city", "place": "New York", "time": "night", "width": 900, "say": "..." }
```
The buildings of OpenStreetMap with their heights (where nobody entered one, a likely height for that kind of house), windows that light up at `sunset` and `night`, streets with
lines and pavements, trees, lamps, parked cars, on the satellite ground. The camera starts in the air, or on the last picture of a `map.flight` before it, and comes down into a
free street with houses on both sides, found in the map data. `"landmarks": ["Red Fort", "Jama Masjid"]` puts real models at their true place, size and direction, takes away what the map has there, and
the camera ends in front of the first one. Ready: Red Fort (its Lahori Gate), Qutub Minar, Jama Masjid, Humayun's Tomb; an own one: `{"name": "Eiffel Tower", "model": "find:eiffel tower", "at": [2.2945, 48.8584], "high": 330, "face": 135}`.
`"street": "india"`: auto-rickshaws, coloured houses with flat roofs and water tanks, shop signs. Where the map data has few houses, one line says so and names the fullest spot near by. `end: "air"` stays above, `place` may be `[lon, lat]`, `width` = metres across, `heading` = direction of the view,
`stand` works too. Facades, trees and cars are invented, only shape, place and height are real: do not call it a photo. Credit line for OpenStreetMap is added by itself.
About 7 s per rendered frame at 540x960 on 4 cores, every second frame is rendered. Google 3D tiles are not used: their terms allow only videos of up to 30 s that promote an own app.

### Ready people, without Blender (`shot.cutout`)
```json
{ "use": "shot.cutout", "from": "Cairo", "to": "Baghdad", "say": "..." }
{ "use": "shot.cutout", "place": "India", "view": "globe", "actions": [{ "do": "wave", "word": "hello" }], "say": "Hello from India." }
{ "use": "shot.cutout", "ground": "desert", "go": "right", "action": "run", "say": "..." }
```
Every move was rendered once from 16 sides and two camera heights; the app only lays the right picture on the scene, so a frame takes no longer than
a map frame (60 s at 1080x1920 with a person in every scene: 4.6 minutes on 2 cores, in Blender 2.5 to 3.3 hours at 576x1024). The step follows the way walked, so the feet stay where they stand, also while the camera moves. Ready is who lies in the library under
`assets/people` (man, woman, boy, girl, old man; the others follow, and a name that is missing is answered with the list), each with walk, run, idle, talk, point, wave, shocked, fall. Everything else (sitting, swimming, close-ups, things in the hands) stays with `shot.person` and `shot.walk`.
- On maps: `place`, or `from`, `via`, `to`; all map fields work too (`camera`, `routes`, `elements` ...). On any other map scene: `"elements": [{ "type": "person", "at": "Cairo" }]`.
  A walk ends before the first action on a word; `walk` = its seconds.
- On ground: `ground` grass, desert, snow, steppe or ice; or `image` with `horizon` (0 = top, 1 = bottom of the picture) for an own photo taken at eye height; or a `background`.
  `go` right, left, near or away; `distance` = metres from the camera.
- The lips do not follow the voice: use `talk` from a distance, `shot.talk` close up.
- The pictures come from Venoxal-3d-library (`npm run repos`), only the moves a story shows. New ones: `scripts/blender/cutouts.py`, then `scripts/dev/pack-cutouts.py`; grounds: `scripts/dev/make-grounds.mjs`.

### map.bearing, shot.wall and open ground

- `map.bearing`: `from`, `bearing` (degrees clockwise from north, or "NE", "north-east"), `km` (usual: to the pole, at most 120,000), `view` globe (usual) or flat, `vehicle` or `model`, `label`, `angle: false` without the angle marks. It is the true line of constant direction (loxodrome) on the sphere: on the globe it winds into the pole, on the flat map it is straight and ends at 85 degrees, where that map ends.
- `shot.wall`: `place` is a mountain or the `[longitude, latitude]` of its top; `side` north, east, south or west = where the person stands (usual: looked for in the heights, where the wall looks highest and no hill is in front of it); `action`, `actions`, `face` ("wall" or "camera"). Heights: 30 m, finer where there is better data; colours: Sentinel-2, 10 to 20 m; the small cracks in the rock are made. Label the top with `"labels": [{"at": "peak", "text": "Nanga Parbat, 8,126 m", "word": "high"}]`.
- `shot.walk`: `"road": false` walks over open ground, `"trail": "#ffc814"` draws a glowing line behind the person, `"ground": "ice"` is a frozen plain (also in the other `shot.*` with `ground`, and in `shot.cutout`).

### Build a 3D scene (`shot.build`)
Several things, several actions, each on its spoken word, one Blender scene without a cut:
```json
{ "use": "shot.build", "place": "arctic", "say": "A helicopter landed on a tiny island. It is 30 metres wide. But below the water it is only ice.",
  "objects": [{ "name": "island", "model": "island", "size": [30, 60], "cover": "dirt", "depth": 26 }, { "name": "heli", "model": "helicopter" }],
  "actions": [{ "who": "heli", "do": "land", "on": "island", "word": "landed" }, { "who": "island", "do": "cut", "word": "below" }],
  "camera": [{ "look": "heli", "from": "low" }, { "look": "island", "from": "top", "word": "30" }],
  "labels": [{ "type": "ruler", "from": "island.left", "to": "island.right", "text": "30 m", "word": "30" }] }
```
- `place`: arctic, sea, grass, desert, snow, steppe. `time`: as in the other shots. All lengths are metres; `at` = `[right, away from the camera]`, with a third number the height.
- `objects`: `model` is `island` or `iceberg` (`size` [width, length, height], `cover` dirt, grass, forest, snow, sand, rock, ice; `inside` ice, rock, earth; `depth` under water; `layer` = thickness of the cover), `drill`, `house`, `flag`, or the word for any 3D model (`helicopter`, `ship`, `truck`; `size` = its length). Without `at` things stand side by side and a flyer comes from the left. `on` = stands on that island.
- `actions` (`who`, `do`, and `word` or `t`; `dur` if you like): `move` (`to` a name or `[x, y]`), `land` (`on`; it touches down on the word), `takeoff`, `appear`, `disappear`, `dissolve` (the cover melts away, the inside shows), `cut` (opens the island down to the sea floor; its camera comes by itself), `drill` (down to `depth`), `scan`.
- `camera` (`look` = a name, and `word` or `t` from the second one on): `from` low, side, top, orbit, follow, section, away (pulls back until the place in `with` is in the picture too). `distance` 1.3 = 30 % farther; `azimuth`, `elevation` in degrees if you must.
- The preview sheet (`make.mjs --sheet-only`) shows small draft pictures of the scene in seconds. Look at them before the full render, which takes minutes.

### Labels, arrows, rings and rulers on 3D things (`labels`)
Every Blender scene writes down where its named things are in each picture. The field `labels` of any `shot.*` or `cut.*` scene pins text and drawings to them:
```json
"labels": [{ "type": "ruler", "from": "island.left", "to": "island.right", "text": "30 m", "word": "30" }, { "type": "label", "at": "heli.top", "text": "Helicopter", "word": "helicopter" },
           { "type": "arrow", "at": "island.inside", "text": "Solid ice", "word": "ice" }, { "type": "ring", "at": "coast", "word": "coast" }]
```
- A point is a name (`heli`) or a name and a part: `left`, `right`, `front`, `back`, `top`, `bottom`, `center`; islands also `surface`, `waterline`, `inside`. A wrong name or part gives a message with the right ones. In `cut.*` scenes the names are their words (`ice`, `seabed` ...).
- Rulers measure the scene and count up to the true length. Leave `text` out to get it written by itself; a `text` with another number stops with a message. `cut.*` pictures are not to scale, so there the length must be written.
- They pick their side by themselves: clear of the thing, the captions, the picture edge and each other. `side` (left, right, front, back, none) decides it for them. A label stays until the camera leaves for its next view, or for `dur` seconds.

### One camera for the whole video
A whole Short can be one single flight: one scene `map.flight` with all the words, and everything else happens inside it, each on its word.
```json
{ "use": "map.flight", "say": "From space, Egypt looks like a desert. But one line keeps it alive, the river Nile. Today a ship needs hours to reach Suez. On old maps ...",
  "keys": [{ "place": "Cairo", "width": 13000000 }, { "fit": "Egypt", "word": "Egypt" }, { "follow": "line", "width": 900000, "pitch": 40 },
           { "follow": 0, "width": 160000, "pitch": 50 }, { "fit": ["Egypt"], "word": "old", "style": "vintage" }, { "fit": ["Egypt", "Sudan"], "word": "Sudan", "style": "satellite" }],
  "countries": [{ "name": "Sudan", "fill": "flag" }], "pins": [{ "at": "Port Said", "t": { "word": "Port" } }],
  "elements": [{ "type": "line", "river": "Nile", "t": { "word": "river" }, "dur": 4.5 }, { "type": "object", "at": [32.55, 29.6], "vehicle": "ship", "t": { "word": "ship" } }],
  "routes": [{ "points": ["Port Said", [32.56, 29.95]], "vehicle": "ship", "t": { "word": "Today" }, "dur": 4 }] }
```
- `word`: the camera arrives on this spoken word; it leaves 1.5 to 3.2 s earlier. `"leave": true` = it leaves on the word instead. After another map scene the flight begins at once with the first point (`"occ": 1` = the second time the word is said). `fit`: instead of place and width, all these places in the picture.
- `follow`: the camera goes along with route number n or with the tip of the first `line` element, as long as it moves; the next point pulls back.
- `style`: the map changes into this style in a circle around the target. Element `object`: a 3D vehicle or model that stands on the map.
- Before and after `cut.*` or `shot.*` the flight dives in and comes out again by itself (transition `dive`); after `shot.ground` it goes on from the same camera.

### Text that belongs to the map
The element `name` puts words on the ground of any map. Their size is fixed in map units, so they grow, turn and tilt with the land; light, haze and mountains go over them.
```json
"elements": [{ "type": "name", "at": "Arabian Sea" }, { "type": "name", "river": "Ganges", "t": { "word": "Ganges" } }, { "type": "name", "border": ["India", "Nepal"], "side": "under" },
             { "type": "name", "at": "Italy", "stand": true, "color": "#ffd23f" }, { "type": "name", "at": [7.95, 46.33], "text": "Alps", "stand": true, "sink": 0.4 }]
```
Along a `river`, `coast`, `border` or `points` the letters follow the line in a soft curve on its calmest part in the picture. `stand` = 3D letters with a shadow; `sink` lets
them rise from behind the mountains. The size is chosen for the moment of `t`; `size` multiplies it, `km` sets the length on the ground, `angle` turns it.

## Old borders (`map.realms`, `era`)
About 1,400 realms, empires and kingdoms from 3400 BC to 1945, each with its borders by year. `node scripts/scenes.mjs realms prussia` lists
the years that are known, `realms 1444` everybody who had borders in that year.
- **A place with a year** works wherever a place does: `"fit": "Prussia 1800"`, `"place": "Rome (117 AD)"`, `"Persia 500 BC"`.
- **Scene `map.realms`**: `"realms": ["Holy Roman Empire", "France"], "year": 1444` = one colour each, names inside; `"from": 1400, "to": 1683` = the
  realm grows and shrinks while the year runs. `frame` = what the camera shows, else the realms themselves.
- **Element `realm`** does the same on any map: `place`, `from`, `to`, `color`, `name` (another text, or false), `year: true`.
- **`"era": 1444`** (or `"year"`, also for the whole story) on any map: the borders of everybody in that year instead of today's; `"labels": "countries"` writes their names. `borders: true` keeps today's borders too.
- **Name inside any shape**: element `{"type": "name", "inside": "Germany", "text": "DEUTSCHLAND"}`.
- A year that is not in the data is an error with the known years. Nothing is guessed. The borders are simplified; in feudal times real power was more tangled than one line.
- The credit line (Cliopatria, CC BY 4.0) goes into the credits by itself. The data is built by `scripts/maps/realms.sh`.

## Ground from real data, and a video that holds
Each is one field; without it a video looks the same as before. Full list: `node scripts/scenes.mjs`, fields and example of one: `scenes.mjs flood`.

**On the ground of a map** (elements; flat, tilted, globe; both styles)
| Element | Shows | What is real | Example |
| --- | --- | --- | --- |
| `drain` | the sea runs dry down to `to` metres | sea floor of GEBCO; water, wetness and colours are a simulation | `examples/story-drain.json` |
| `flood` | `kind`: `sea`, `river`, `dam`, `tsunami`; `rise` in metres, `at`, `hours` | heights are real, the water is a simulation: the picture says SIMULATION | `examples/story-flood.json` |
| `sun` | light, shadows, night and city lights of a `date` and `hour` (`to` = until then) | calculated | `examples/story-sun.json` |
| `flows` | `what`: `wind` (`month`) or `currents` as threads that move | measured averages (NOAA PSL; OSCAR 2012) | `examples/story-lights.json` |
| `towers` | people as towers of light, `place` = one country | population grid 2020 (GHS-POP) | `examples/story-lights.json` |
| `block` | a square of land rises out of the map, turns, sinks back; `at`, `km`, `turn`, `high`, `stay` | heights and picture are real, the layers on the sides are drawn; the picture says how much higher the heights are drawn | `examples/story-block.json` |
| `photos` | the same place in several `years` | Landsat | `examples/story-years.json` |

- Flight and ship lanes are not there: no data was found that a monetised video may use. Single lines: `routes`.
- `"source": "sharpest"` in `map.flight` = the sharpest free pictures of the place (USA: 0.6 m per dot, NAIP), and the camera stops where they get soft (`examples/story-sharpest.json`).
- `"year": 1812` on the story or a scene = every map in the borders of that year. Before the render it is said for which places on the picture no old borders are known.
- `character` (element) = a country as a figure with a face and a mood (`examples/story-character.json`).
- Credits for all this data are written by `credits.mjs`.

**For the whole story**
- Small islands (up to about 330 km): `map.place`, `hook.zoom` and the recipe `feeling` fly down to the satellite picture by themselves; `zoom`, `camera` or `"source": false` switches that off.
- Satellite pictures near a sea: clear days are chosen by the land, clouds come from another day, open water is one even sea (ESA WorldCover 2021, CC BY 4.0, names the coast). `"look": "knowledgia"`: `map.flight` is drawn as relief.
- The robot check also names spoken places that are not in the picture within 0.5 s or too small to see; the look check names stickers on each other or under the captions, blurred close pictures and dirty sea.
- `"guide": true`: nobody gets lost: ring before a dive, small globe, calm camera, one thing at a time, texts long enough to read. What the sentence is not about is at most 15 % darker, evenly through the whole scene.
- `"soundPlace"`, `"air"`, `"hush"`, `"motif"`: sound from its place, air by height, silence before the biggest moment, four piano notes of the channel (`examples/story-sound.json`).
- `"bet"`, `"hidden"`, `opens` / `closes`, `"openings"`: reasons to stay, to comment and to watch again (`examples/story-replay.json`). `node scripts/holds.mjs story.json` checks tension, loop and repeats.
- `"viewer": true`: a test viewer looks at the draft (needs the free Gemini key; the pictures go to Google).
- Recipe `feeling`: `impossible`, `wrong`, `mistake`, `owns`, `vanished`, `worse` (`examples/story-feeling.json`).

## Whole videos with a story in them
Four recipes that hold the order of a good Short: odd question, small answers, a turn, the last answer at 60 to 80 %, a surprise, and a last line that leads back to the first.
| Recipe | For | Example |
| --- | --- | --- |
| `reasons` | "Why is there no bridge?" numbered reasons, the real one last | `examples/story-reasons.json` |
| `journey` | one person; the portrait travels and draws one line through the whole video | `examples/story-journey.json` |
| `conquest` | "How X conquered Y": a realm grows by year with its true old borders, table, leader on a banner | `examples/story-conquest.json` |
| `whycountry` | "Why is X a country?": its outline stays while the big realms come and go | `examples/story-whycountry.json` |

- Every part has `say` and a picture (`place`, `use`, `cut`, `from` + `to`, `image`, `realms` + `year` ...). Extra in every part: `q` (question on the screen), `sticker` (name, object or list), `ban` (word on which it is struck out), `banner`.
- All take `turn`, `surprise`, `end`, `title`, `seed`. `node scripts/scenes.mjs reasons` prints the fields.
- **`seed`**: another number = other cameras, colours, entrances and sides with the same words. Without it the number comes from the words, so two videos never look the same and one story always does.
- `story.mjs` prints tips when the shape is off: answer too early or too late, fewer than two turns, a long first sentence, a last line that does not lead back.

## Stickers (`sticker`)
212 pictures by name. The 67 most used ones are **realistic**: 3D scans of museums, Poly Haven models, own 3D models and three animals cut out of free pictures, all in one light from the upper left, the same as on the maps, with a shadow on the ground. The others are drawn, in two sets that never mix (glossy with a white edge; painted for `knowledgia` and `vintage`). `"drawn": true` = the drawing also where a realistic picture exists.
`node scripts/scenes.mjs stickers` lists them, `stickers ship` searches. Other words work too (`lorry` = truck).
```json
{ "use": "map.country", "place": "India", "say": "Your passport is not allowed here.", "elements": [
  { "type": "sticker", "name": "passport", "at": "Delhi", "badge": "hexagon", "label": "Visa", "word": "passport", "ban": "not allowed" },
  { "type": "sticker", "name": "truck", "at": "Mumbai", "to": "Kolkata", "t": 1 }, { "type": "sticker", "name": "soldier", "at": "Jaipur", "n": 6 } ] }
```
- **Place and size are chosen by the app**: a sticker goes off names, labels, banners, arrows, the captions and overlays (number, place name, stamp), away from other stickers and from the edge, always the same way in every render. When it had to go far from a city, a thin line shows where it belongs. On a country it stands with its middle on it, on a city with its foot. Alone it is big, among many smaller. `"fixed": true` = exactly where the story puts it; `size` = own size (at least 0.75). What travels (`to`) is not moved, the others make room.
- **Famous people** come as old, free paintings by their name: `"name": "Napoleon"` (in a round badge), or a banner `{"type": "banner", "name": "Mehmed II"}`. `node scripts/scenes.mjs people` lists all 56; the source line goes into the credits by itself. Nobody in the list: `"image": "portrait.jpg"`.
- A sticker comes (`t` or `word`), lives a little by itself (a flag waves, a ship rocks, a coin turns), answers a spoken word (`react`, with `do`: jump, shake, pulse, spin, grow, fall) and goes (`until`).
- `ban` = second or word at which it turns grey under a red ring. `badge` = in a `circle` or `hexagon`. `n` = a group. `label` = name under it.
- `to` (and `via`) = it travels on the map and looks the way it goes. `image` = your own photo or cut-out instead of a name; with `badge` it becomes a round portrait.
- In any scene, without a map: `"overlay": [{ "type": "sticker", "name": "coin", "at": [30, 60], "label": "Money", "ban": "money" }]` (`at` in % of the frame).
- Sounds come by themselves (cannon, coin, stamp, "wrong" for `ban`). Licences: `public/stickers/LICENSE.txt` (MIT), `public/stickers/real/LICENSE.txt` (CC0 and own), `public/people/LICENSE.txt` (public domain).
- New realistic sticker: one line in `scripts/stickers/real/list.json` (a CC0 model, or a function in `models.py`), then `build.py <name>`; an animal: `photos.json`, then `photos.mjs`. New person: one line in `people.txt`, then `people.py`.

## Table, banner, scroll
For old stories, best with the theme `knowledgia` (in bright looks they are glossy with white edges).
- `"table": true` on any `map.*` scene: the map lies on a wooden table; in old looks candles burn around it. Year, banner and title stay in front of it.
- Element `banner`: `{"type": "banner", "name": "Mehmed II", "sub": "Sultan", "image": "portrait.jpg", "side": "left"}` hangs down from above and swings. A famous name brings its old painting; otherwise a photo (`image`), `"sticker": "crown"`, or a king.
- Element `scroll`: `{"type": "scroll", "from": 1444, "to": 1453}` or `"text": "Treaty of Verdun"` unrolls at the top. `map.realms` writes its year on one by itself in the look `knowledgia` (`"scroll": false` = plain).

## Texts that hold on to something in real footage (`track`)
```json
{ "say": "This hall is where the rocket tanks are built.", "visual": { "type": "video", "file": "hall.mp4" }, "track": [
  { "surface": [[17,24], [95,23], [95,47], [17,49]], "text": "MICHOUD", "paint": true },
  { "at": [70,79], "arrow": true, "text": "Test tank", "offset": [-34,16], "t": { "word": "tanks" } },
  { "at": [75,22], "type": "circle", "r": 6 }, { "at": [30,60], "src": "flag.png", "w": 14, "dur": 2, "lost": "hide" } ] }
```
`at` = a point, `surface` = four corners of something flat (from the top left, clockwise), in % of the frame at the moment it appears (or at second `pick` of the scene, before any `cam` move).
`node scripts/track.mjs clip.mp4 grid.jpg --at 1.5` draws the picture with the numbers. `type`: `text`, `arrow`, `circle`, `picture`. `offset` = where the text is, seen from the point (% of the width),
`paint` = as if painted on the wall, `turn` = turns along, `grow: false` = keeps its size, `size` = how big the spot is that is followed (% of the width; about 6).
Speed ramps, reverse and `cam` work with it. A hiding of up to 0.35 s is bridged. When the thing is lost, the story stops with the reason (hidden, out of the picture, a cut) and the time;
`"lost": "hide"` lets it fade out there instead. Needs OpenCV: `node scripts/setup-vision.mjs` (part of `npm run setup:jobs`).

## Cut-outs: photos and videos without their background (`cutout`)
Any photo or video is cut out by itself, on this computer, for free. Once: `node scripts/setup-vision.mjs`; the model is fetched the first time.
```json
{ "say": "Nobody asked the cat.", "visual": { "type": "video", "file": "factory.mp4" },
  "cutout": [{ "src": "cat.jpg", "h": 40, "behind": "THE CAT" }] }
```
- `src`; `what`: `thing` (default for photos), `person` (video), `green` (green or blue screen, also unevenly lit); without it the right one is chosen.
- `at` = where the feet stand and `h` = height, both in % of the frame. A picture that is cut off at the bottom belongs at the bottom edge (that is the default).
- `behind` = big words between the background and the cut-out (`behindColor`, `behindFont`, `behindAt`). `anim`: rise, pop, left, right, fade, none. `flip`, `opacity`, `t`, `dur`.
- `shadow` 0 to 1 (ground shadow) and `match` 0 to 1 (colours and light of the place, 0.75 by itself). `from`, `seconds` = which part of a video; it starts again at the end unless `"loop": false`.
- On a map: element `{ "type": "cutout", "image": "rocket.jpg", "at": "Pad 39A", "label": "..." }`. It stands on the ground and moves with the camera.
- In a 3D shot (`shot.*`): `"stand": [{ "src": "rocket.jpg", "h": 130 }]`, `h` in metres, `at` = `[right, towards the camera]` in metres, or a place in `shot.ground`. Blender gives it its real light and shadow.
- Models: BiRefNet-lite (MIT) for things, Robust Video Matting for people (GPL-3.0: fetched, never part of this repo). BiRefNet-lite needs about 7.5 GB of memory; with less than 8.4 GB free, U2-Net (Apache-2.0, 0.7 GB) is used by itself and the log says so. What they make may be used commercially. Check the licence of the photo itself.

## Finish: one look over the whole picture (`finish`)
`"finish": "cinematic"` (or `"clean"`, `"documentary"`) in story.json. Every scene (maps, footage, 3D) is brought to about the same light and white, then: one colour table, soft glow on bright parts, light vignette, a hair of lens colour edge, light grain, real motion blur in fast moves (up to 6 pictures for one frame, only while something moves fast).
- Captions, labels and their plates are drawn on top from the source: sharp, not coloured, not blurred. Text that lies on the ground belongs to the map and gets the look.
- `"lut": "teal.cube"` = a colour table from any program (3D or 1D), alone or on top of a finish. `lutStrength` 0 to 1.
- Finer: `"finish": { "name": "cinematic", "strength": 0.7, "grain": 0, "blur": 1 }`. Values: strength, match (how much scenes are matched), level, warm, contrast, sat, lift, glow, vignette, grain, edge, blur.
- The same frame always comes out the same; a scene has one light correction from start to end, so nothing flickers.

## Living objects (`alive`)

`"alive": true` for the whole story, for one map scene, or for one object. Everything is computed from the time and a fixed seed, so nothing flickers.

```json
{ "alive": true, "scenes": [
  { "use": "map.flight", "alive": { "clouds": 0.6, "waves": 1, "snow": 0.8, "wind": 70, "seed": 2 }, "elements": [
    { "type": "object", "vehicle": "ship", "at": [69, 14], "label": "Cargo ship" },
    { "type": "smoke", "at": "Mount Etna", "color": "#4a4a4a" },
    { "type": "badge", "country": "India", "at": "Mumbai", "t": 1, "until": 4, "alive": { "sway": 1.5, "smoke": true } } ] } ] }
```

- Map scene: drifting `clouds` with shadows on the ground (thin in the middle, where the story is), `waves` on open water, `snow` (off unless asked for). 0 to 1 each, `wind` = degrees it blows to (90 = east).
- Objects, flags, badges, points, drops, cut-outs: small sway around the foot; ships bob, with rings. They land with an overshoot and dust (on land) or a splash (at sea), and with `until` they leave the same way. Labels stay still.
- `alive: false` on one object keeps it still. `{ "sway": 0, "dust": false, "smoke": true }` picks the parts.
- `cutout` on footage and `stand` in 3D shots take `alive` too (in 3D: the sway only).

## Themes: one style for the whole video
### Camera rhythm: kick and settle
`"cameraRhythm": "kick"` in story.json (or in one scene; `"off"` switches it off; the theme `ggt` has it on) moves the camera of every `map.*` scene in
kicks: half speed after 0.27 s, one peak, a soft landing (0.9 s wide), then a slow creep at a tenth of the peak speed until the next one. Every move starts
on a spoken word (names, numbers and long words first), 1.5 to 3 s after the one before. Push in, pull back, pan, turn (up to 10 degrees) and a low side
angle are mixed, never the same twice in a row; a move that would push the spoken place out of the safe area is not taken. Your own `motion` in a scene wins.
`story.mjs` prints moves per minute and the longest time without a move; `node scripts/rhythm.mjs job.json sheet.jpg` measures the real picture.

`"theme": "ggt"` or `"theme": "knowledgia"` in story.json sets look, map style, transitions, captions, sound volume and music mood in one word. A scene that belongs
to the other style is refused with the scene to use instead, so the two never mix.
- `ggt`: satellite Earth, bright yellow and red, playful and fast.
- `knowledgia`: shaded relief with a slate-blue sea, heraldic country colours, serif letters, slow and orchestral.

`"seed": 7` in story.json (any number) varies camera direction, angle and speed, and which sound and music files are taken. The same seed gives the same video again.

`node scripts/scenes.mjs sheet out.png [--only map,chart.bars] [--theme ggt]` makes one labelled picture of all scenes, about 90 seconds the first time.

## Film scenes (`film.*`)
Realistic scenes drawn by small Python programs (`scripts/film/`), quicker than Blender and than the browser maps without a graphics card. Everything
happens on spoken words. `film.beach`, `dig`, `count`, `building`, `lineup` are upright only (9:16); `film.flight` works in every shape.
- `actions`: `{ "do", "word", "offset" }`. beach: `vanish`, `plan` (building plan on the sand), `waves`, `return` (with `"start": "gone"`); building: `vanish`; lineup: `witness`, `phone`, `shadow`, `back`, `fall` (with `text`), `leave`.
- `texts` on all of them: `[{ "text": "WEEK 1", "word": "One", "y", "size", "color" }]`. beach: `camera` in, out, still; `people` false = no parasols; `time` night.
- `film.flight`: `keys` `[{ "at": "Jamaica" or [lon, lat], "km": width on the screen (3 to 4000), "pitch", "heading", "word" }]`, `pins`, `flag` (the flag in the shape of the country), `clouds`. Pictures: EOX Sentinel-2 2016 (CC BY 4.0).
- The packs they need (`film-beach.zip` ...) lie in the Drive library, folder "12 Scene Packs": `packs.mjs need` names them, `packs.mjs import` takes them, `packs.mjs film out/` writes them again (with the map tiles of the flights made so far).

## Free clips, own scenes, changes by words
- `{ "use": "clip", "find": "police car night", "photo": true, "pick": 2, "offset": 1.5 }`: from the own library or Pixabay, licence and author are kept. Nothing found: fewer words are tried.
- `node scripts/save-scene.mjs <name> --from story.json --scene 4 --field value=500` or `--code file.py`: a hand-made scene becomes `{ "use": "my.<name>", "value": 80 }`.
- `node scripts/patch.mjs story.json "scene 4 slower" "music quieter" "captions higher" "scene 2 say \"New words.\"" undo`; `--make out/` renders at once.
- `sfxVolume` on a scene: louder or quieter effects in this scene only.
- `library/video-log.tsv`: one line per finished video (own code in KB, commands, pictures to look at).

## Good to know
- India's borders follow Natural Earth's India point of view: all of Jammu and Kashmir, Ladakh with Aksai Chin, and Arunachal Pradesh are inside India.
- Maps are part of the repository (`public/maps`, 16 MB) and need no internet. They are sharp for the world, countries and states. `"close": "city"` on `map.place` (and the last part of skydive and island) loads real satellite pictures from the internet.
- Ships look for a way over water. `"canals": false` keeps them out of Suez and Panama; the history recipe does that for years before 1869.
- Sources: borders, rivers, cities and relief from Natural Earth (public domain); small towns and English town names from GeoNames (CC BY 4.0); Earth pictures from NASA. `scripts/credits.mjs` prints both lines.
- To rebuild the map data: `sh scripts/maps/build.sh`.

## Where the code is
`src/engine/scenes/`: `presets.ts` (catalogue, short orders, recipes), `mapScene.ts` with `mapGround.ts`, `charts.ts`, `explainers.ts`, `overlays.ts`,
`backgrounds.ts`, `kit.ts` (looks). A new scene: draw it in its file, then add one line with a working example to `SCENES`; the tests run every example.

**Captions stay readable.** While a highlighted country, a pin or a flag is spoken about, the camera is moved softly so that it stands above the caption strip. Names and flags that cross the strip when the camera leaves fade there. `qa.mjs` and `inspect.mjs` say "under captions" when a place still ends up behind them.
