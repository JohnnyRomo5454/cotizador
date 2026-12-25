/**
 * Words the demo assistant knows, in English and Spanish, by the idea they
 * stand for. Without accents and in lowercase. A closed list like this one is
 * exactly why the demo is a demo: a real model does not need it.
 */

/** Regular verbs in English, regular verbs in Spanish, and what no rule gives. */
const ACTIONS: Readonly<Record<string, readonly [english: string, spanish: string, others: string]>> = {
  remove: [
    "remove tear rip demo demolish strip eliminate discard dispose toss ditch scrap uninstall dismantle",
    "quitar retirar sacar arrancar tumbar desmontar desarmar eliminar desinstalar botar tirar desechar",
    "removal demolition torn gone demolicion demoler demuele demuela demuelan llevarse llevense deshacerse",
  ],
  install: [
    "install put add lay hang mount set",
    "instalar colocar montar colgar agregar anadir poner reponer",
    "installation new instead laid hung instalacion pon ponga pongan reponga repongan puesto puesta puestos puestas ponlo ponla ponlos ponlas pongalo pongala pongalos pongalas cuelga cuelguen nuevo nueva nuevos nuevas",
  ],
  replace: ["replace change swap", "cambiar reemplazar", "replacement sustituir sustituye sustituya sustituyan"],
  paint: ["paint repaint", "pintar repintar", "pintura"],
  patch: ["patch repair fix", "parchar resanar tapar reparar arreglar", ""],
  refinish: ["refinish sand resand", "lijar pulir barnizar restaurar", ""],
  build: ["build construct", "", "built construir construye construya construyan construirlo construirla hacer haga hagan hacerlo hacerla"],
  frame: ["frame", "enmarcar levantar armar", "bastidor"],
  texture: ["texture", "texturizar", "textura"],
  skim: ["skim", "enlucir alisar", ""],
  level: ["level", "nivelar", ""],
  waterproof: ["waterproof", "impermeabilizar", ""],
  /** Work that must not pass for any of the others: whoever cleans the gutters installs none. */
  other: [
    "clean wash caulk insulate stain seal varnish inspect polish regrout unclog move relocate extend widen enlarge rewire reroute",
    "limpiar lavar sellar aislar encerar inspeccionar revisar reubicar ampliar agrandar destapar desatascar",
    "mover mueve mueva muevan",
  ],
};

const THINGS: Readonly<Record<string, string>> = {
  wall: "wall walls pared paredes muro muros",
  ceiling: "ceiling ceilings techo techos plafon plafones cielo cielorraso",
  trim: "trim molding moldings moulding mouldings marco marcos molduras moldura",
  baseboard: "baseboard baseboards zocalo zocalos rodapie rodapies",
  crown: "crown corona cornisa cornisas",
  door: "door doors puerta puertas",
  interior: "interior interiores bedroom bedrooms closet closets",
  exterior: "exterior exteriores outside facade fachada front entry entrada",
  window: "window windows ventana ventanas",
  cabinet: "cabinet cabinets cupboard cupboards gabinete gabinetes alacena alacenas",
  base: "base bases bajos lower lowers",
  upper: "upper uppers altos aereos",
  countertop: "countertop countertops counter counters encimera encimeras cubierta meson mesones",
  backsplash: "backsplash salpicadero",
  tile: "tile tiles tiling tiled retile ceramic porcelain azulejo azulejos loseta losetas ceramica ceramicas baldosa baldosas porcelanato",
  floor: "floor floors flooring piso pisos suelo suelos",
  vinyl: "vinyl lvp plank planks vinilo vinilico",
  hardwood: "hardwood wood madera duela",
  laminate: "laminate laminado laminada",
  carpet: "carpet carpets carpeting alfombra alfombras moqueta",
  bathtub: "bathtub bathtubs tub tubs tina tinas banera baneras",
  shower: "shower showers ducha duchas regadera regaderas",
  vanity: "vanity vanities tocador tocadores lavabo lavabos lavamanos lavatorio",
  toilet: "toilet toilets inodoro inodoros sanitario sanitarios excusado retrete wc",
  fan: "fan fans extractor extractores ventilador ventiladores",
  hood: "hood hoods campana campanas",
  sink: "sink sinks fregadero fregaderos tarja tarjas",
  dishwasher: "dishwasher dishwashers lavavajillas lavaplatos",
  faucet: "faucet faucets grifo grifos llave llaves griferia",
  light: "light lights lighting lamp lamps luz luces lampara lamparas foco focos",
  recessed: "recessed empotrada empotradas empotrado empotrados",
  outlet: "outlet outlets receptacle receptacles enchufe enchufes tomacorriente tomacorrientes contacto contactos",
  deck: "deck decks decking terraza terrazas",
  fence: "fence fences fencing cerca cercas valla vallas barda bardas",
  gutter: "gutter gutters canaleta canaletas canalon canalones",
  drywall: "drywall sheetrock tablaroca",
  wallpaper: "wallpaper tapiz",
  subfloor: "subfloor contrapiso",
  shelving: "shelving shelves shelf repisa repisas estante estantes",
  plumber: "plumber plumbers plumbing plomero plomeros plomeria fontanero",
  electrician: "electrician electricians electrical electricista electricistas",
  carpenter: "carpenter carpenters carpentry carpintero carpinteros carpinteria",
  labor: "labor laborer laborers helper helpers ayudante ayudantes peon peones",
  debris: "debris trash junk dumpster escombro escombros basura",
  permit: "permit permits permiso permisos",
  cleanup: "cleanup limpieza",
  consultation: "consultation consulta asesoria",
  hole: "hole holes agujero agujeros hoyo hoyos hueco huecos",
  small: "small little chico chicos pequeno pequenos",
  large: "large big grande grandes",
  glass: "glass vidrio cristal",
  siding: "siding revestimiento",
  stairs: "stairs stair staircase escalera escaleras",
};
/** They are laid on the floor, unless the notes say what else is made of them: "a wood fence". */
export const FLOORING: ReadonlySet<string> = new Set(["vinyl", "laminate", "hardwood"]);
export const MADE_OF_THEM: ReadonlySet<string> = new Set(["door", "cabinet", "countertop", "deck", "fence", "window", "wall", "ceiling", "shelving", "trim", "baseboard", "siding", "stairs"]);

/** Whole forms, also the ones nobody uses: "layed" does no harm. */
function englishForms(verb: string): string[] {
  const stem = verb.replace(/e$/u, "");
  const doubled = /[^aeiou][aeiou][^aeiouwxy]$/u.test(verb) ? verb + verb.slice(-1) : stem;
  return [verb, `${verb}s`, `${verb}es`, ...[stem, doubled].flatMap((root) => [`${root}ed`, `${root}ing`])];
}

const OBJECTS = ["lo", "la", "los", "las"];

/** `pintar`: pinta, pinten, pintando, pintado… and "pintarlas", which speaks of something said before. */
function spanishForms(verb: string): { readonly forms: string[]; readonly withObject: string[] } {
  const stem = verb.slice(0, -2);
  // "Coloquen", "agreguen", "reemplacen".
  const soft = stem.replace(/c$/u, "qu").replace(/g$/u, "gu").replace(/z$/u, "c");
  const orders = verb.endsWith("ar") ? [`${stem}a`, `${soft}e`, `${soft}en`] : [`${stem}e`, `${stem}a`, `${stem}an`];
  const endings = verb.endsWith("ar") ? "as an amos ando o ado ada ados adas" : "es en emos imos iendo o ido ida idos idas";
  const spoken = [verb, ...orders];
  return {
    forms: [...spoken, ...endings.split(" ").map((ending) => stem + ending), ...spoken.flatMap((form) => ["me", "nos", "le", "les", "se"].map((who) => form + who))],
    withObject: spoken.flatMap((form) => OBJECTS.map((object) => form + object)),
  };
}

const words = (text: string) => text.split(" ").filter((word) => word !== "");
const actionWords = new Map<string, string>();
const objectWords = new Set<string>();
for (const [action, [english, spanish, others]] of Object.entries(ACTIONS)) {
  const regular = words(spanish).map(spanishForms);
  const withObject = [...regular.flatMap((verb) => verb.withObject), ...words(others).filter((word) => /l[oa]s?$/u.test(word))];
  for (const word of [...words(english).flatMap(englishForms), ...regular.flatMap((verb) => verb.forms), ...words(others), ...withObject]) {
    if (!actionWords.has(word)) actionWords.set(word, action);
  }
  for (const word of withObject) objectWords.add(word);
}
// A clogged drain is "tapado", and a door has a frame.
for (const word of ["tapa", "tapas", "tapado", "tapada", "tapados", "tapadas", "frames"]) actionWords.delete(word);

/** Orders that are nothing else, so that dictation without commas can be cut before them: "remove the tub install a shower". */
const CLEAR_ORDERS = new Set([
  ...words("remove tear rip demolish install put add lay hang replace swap build construct refinish repaint uninstall"),
  ...Object.values(ACTIONS).flatMap(([, spanish, others]) => [...words(spanish), ...words(others).filter((word) => /[aei]r$/u.test(word))]),
]);
/** These are also names, "a frame" or "the paint", unless the next word says what they are done to. */
const ORDERS_WITH_OBJECT = new Set(words("paint patch change repair fix clean move frame level seal sand strip take pull"));
const isOrder = (word: string, next: string) => CLEAR_ORDERS.has(word) || objectWords.has(word) || (ORDERS_WITH_OBJECT.has(word) && /^(?:the|all|a|an|my|old|new|out|up)$/u.test(next));
/** They stand for a thing after a verb: "put in a new one", "poner otra". */
const STAND_INS = new Set(words("one ones 1 it them nuevo nueva nuevos nuevas otro otra otros otras"));
/** They go with the order that follows them. */
const LEADS = new Set(words("hay que tiene tienen need needs have has want wants we i also then please tambien luego despues ahora quiero quiere necesito necesita favor"));
/** After these an order is part of what was being said: "a vanity to replace the old one", "una pared para hacer un closet". */
const TIES = new Set(words("to for of and or not be para de a por sin al y e o no"));
/** "The floor is 5 by 8 she wants tile" is two pieces. */
const WANTS = /^(?:wants?|quier[eo]n?)$/u;
const WHO_WANTS = new Set(words("i we he she they customer client owner el ella ellos cliente clienta"));

/** Where a new order starts, in words that come one after the other without any mark. Each word comes plain. */
export function ordersInside(plainWords: readonly string[]): number[] {
  const starts: number[] = [];
  const at = (index: number) => plainWords[index] ?? "";
  const back = (index: number, over: ReadonlySet<string>) => {
    let start = index;
    while (over.has(at(start - 1))) start -= 1;
    return start;
  };
  let hasThing = false;
  plainWords.forEach((word, index) => {
    const isWish = WANTS.test(word) && at(index + 1) !== "to" && !isOrder(at(index + 1), "the");
    if (hasThing && (isWish || isOrder(word, at(index + 1)))) {
      const isLed = at(index - 1) === "to" && LEADS.has(at(index - 2));
      const start = isWish ? back(index, WHO_WANTS) : back(isLed ? index - 1 : index, LEADS);
      if (start > 0 && !TIES.has(at(start - 1))) {
        starts.push(start);
        hasThing = false;
      }
    }
    const isStandIn = STAND_INS.has(word) && (actionWords.has(at(index - 1)) || objectWords.has(at(index - 1)));
    if (THING_WORDS.has(word) || isStandIn) hasThing = true;
  });
  return starts;
}

export const ACTION_WORDS: ReadonlyMap<string, string> = actionWords;
/** "Pintarlas", "cambiala": the verb and, in the same word, something said before. */
export const OBJECT_WORDS: ReadonlySet<string> = objectWords;
export const THING_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries(THINGS).flatMap(([idea, names]) => words(names).map((word) => [word, idea] as const)),
);
/** Orders in Spanish that are other words in English: "quite old" takes nothing away. */
export const ONLY_IN_SPANISH: ReadonlySet<string> = new Set(["quite", "retire", "tire", "tape"]);

/** What is meant by more than one word, said with one that is in the lists. */
const COMPOUNDS: readonly (readonly [RegExp, string])[] = [
  // "Take the old carpet out", "it has to go", "levantar el piso".
  [/\b(?:haul|cart|take|carry)(?:s|ing)? (?:everything|it all|all of it) (?:away|out)\b/gu, "remove debris"],
  [/\b(?:tak(?:e|es|ing)|took|pull(?:s|ing)?|haul(?:s|ing)?|knock(?:s|ing)?|throw(?:s|ing)?|cut(?:ting)?|break(?:ing)?|carry(?:ing)?|cart(?:ing)?)(?= (?:\p{L}+ ){0,4}?(?:out|off|down|up|away)\b)/gu, "remove"],
  [/\b(?:wants?|gets?|needs?)(?= (?:\p{L}+ ){1,4}?(?:out|off)\b)/gu, "remove"],
  [/\b(?:instead of|rather than|en (?:lugar|vez) de) .*$/gu, ""],
  [/\bpor (?:a?fuera)\b/gu, "exterior"],
  [/\bget(?:s|ting)? rid of\b|\b(?:has|have|needs?) to go\b|\b(?:se )?lleven?se\b|\bse lleven?\b/gu, "remove"],
  [/\blevant(?:a[rn]?|en?)\b(?= (?:\p{L}+ ){0,3}?(?:pisos?|alfombras?|azulejos?|losetas?|baldosas?|ceramica)\b)/gu, "remove"],
  [/\b(?:clean(?:ing|ed)?[ -]?up|(?:final|daily|site) clean(?:ing)?|clean(?:ing)? the (?:job ?|work ?)?site)\b|\blimpi(?:ar|a|en?) (?:la obra|al final|todos los dias)\b/gu, "cleanup"],
  [/\b(?:pot|down|can) ?light(s?)\b/gu, "recessed light$1"],
  [/\b(\d+) cans\b/gu, "$1 recessed lights"],
  [/\bbath(?:room)? sink(s?)\b/gu, "tocador$1"],
  [/\bpapel(?:es)? (?:tapiz|pintado|mural)\b/gu, "tapiz"],
  [/\bmuebles? (?:de|para) (?:la )?cocina\b/gu, "gabinetes"],
  [/\bmueble (?:del?|para el) (?:bano|lavamanos|lavabo)\b/gu, "tocador"],
  [/\bdoor ?(?:frame|jamb|casing)s?\b/gu, "trim"],
  [/\b(level(?:ing)?|nivel\p{L}+) (?:out )?(?:the |el |los )?(?:floors?|pisos?|suelos?)\b/gu, "$1 subfloor"],
  [/\b(\d+ (?:coats|manos))\b/gu, "$1 paint"],
  // They share a word with something of the list and are not it.
  [/\bgarage doors?\b|\bpuertas? (?:del?|para el) gara[gj]e\b/gu, "garagedoor"],
  [/\bceiling fans?\b|\bventilador(?:es)? de techo\b/gu, "ceilingfan"],
  [/\b\p{L}+[ -](knob|handle|lock|hinge|bell|seat|head|curtain|drain|vent|blind|screen|sill|switch|shutter|cover|plate)(?:e?s)?\b/gu, "$1 part"],
  [/\b(tapa|asiento|manija|perilla|cerradura|chapa|bisagra|cortina|persiana|desague|interruptor|mosquitero|vidrio)(?:e?s)? (?:del?|para)(?: la| el| los| las)? \p{L}+/gu, "$1 part"],
];
export const withOneWord = (plain: string): string => COMPOUNDS.reduce((text, [said, word]) => text.replace(said, word), plain);

/** "Doors" may be any number of them. "Lavamanos" is one, and "escombros" are as good as one. */
export function isPlural(word: string): boolean {
  const thing = THING_WORDS.get(word);
  const singulars = [word.replace(/s$/u, ""), word.replace(/es$/u, ""), word.replace(/ies$/u, "y"), word.replace(/ces$/u, "z")];
  return thing !== undefined && thing !== "debris" && singulars.some((singular) => singular !== word && THING_WORDS.get(singular) === thing);
}

/** Where the work is or how it is said. They never decide which item is meant. */
export const FILLER = new Set(
  (
    "the and for with from that this those these them they all both each other another some about around old then also want wants need needs just only " +
    "please thanks thank gracias saludos monday tuesday wednesday thursday friday saturday sunday mornings afternoons days weeks house home kitchen bathroom bath room living dining guest primary hall hallway garage office basement upstairs downstairs yard " +
    "back along feet foot square linear hours hour coats coat finish luxury daily one two mrs today would like " +
    "los las del una uno otro otra otros otras con para por que hay todo todas todos toda sala cocina bano cuarto recamara habitacion garaje comedor pasillo oficina sotano " +
    "casa patio pies pie cuadrados metros horas hora manos tambien algo favor quiere quiero quieren necesito necesita visitas alrededor viejo vieja mide"
  ).split(" "),
);

/** "Paint the living room" is about its walls. */
export const ROOM =
  /\b(?:rooms?|bed ?rooms?|bath ?rooms?|kitchen|hall(?:way)?|office|garage|basement|closet|house|home|apartment|condo|interior|sala|cocina|banos?|cuartos?|recamaras?|habitacion(?:es)?|dormitorios?|comedor|pasillo|oficina|garaje|sotano|casa|apartamento|departamento)\b/u;
/** A whole room to do again, which says nothing of what goes in it. */
export const REDO = /\b(?:remodel|renovat|redo|re-?do|makeover|overhaul|remodela|renova|rehac|rehag|reform)\p{L}*|\b(?:new|whole|nuev[oa]|toda?) (?:el |la )?(?:kitchen|bathroom|cocina|bano)\b|\b(?:cocina|bano) (?:nuev[oa]|complet[oa])\b/u;

/** How something is, or that it is there. It asks for nothing by itself: "the faucet is leaking", "hay alfombra". */
export const REMARK =
  /\b(?:is|are|was|were|has|have|had|there's|looks?|seems?|keeps?|leaks?|leaking|squeaks?|drips?|dripping|needs? (?:some |a (?:lot|bit) of )?(?:work|attention|help|love)|broken|broke|damaged|rotten|rotted|cracked|loose|worn|clogged|existing|old|es|son|esta|estan|estaba|measures?|miden?|tiene|tienen|hay|parece|gotea|cruje|danad[oa]s?|se dan(?:o|aron)|se rompio|se cayo|rot[oa]s?|podrid[oa]s?|rajad[oa]s?|floj[oa]s?|gastad[oa]s?|viej[oa]s?|necesitan? (?:trabajo|atencion|arreglo))\b/u;

/** It has to be fixed, whatever it is: also when the demo does not know the word. */
export const DAMAGED = /\b(?:leak(?:s|ing)?|drip(?:s|ping)?|broken?|damaged|rotten|rotted|cracked|clogged|gotea|goteando|danad[oa]s?|se dan(?:o|aron)|se rompio|se cayo|rot[oa]s?|podrid[oa]s?|rajad[oa]s?|tapad[oa]s?)\b/u;

/** "Take the toilet out and put in a new one": the new one is what went before. The number words are digits by now. */
export const ANOTHER = /\b(?:new (?:ones?|1)|another(?: 1)?|(?:un[oa]s?|1) nuev[oa]s?|otr[oa]s?(?: nuev[oa]s?)?)$/u;
/** A Spanish order that starts with a verb nobody taught it: "Encerar el piso". */
export const UNKNOWN_ORDER = /^\p{L}{3,}(?:ar|er|ir)(?:l[oae]s?)?$/u;

/** "No wait, make it five": what was said last is what counts. */
export const CORRECTION = /\b(?:wait|actually|scratch that|i mean|make (?:it|that|them)|espera|mejor|perdon|digo|corrijo|mas bien)\b|^no,? (?=\d)/u;

/** "I need a quote for…" is only how people start. */
export const ASKS_FOR_QUOTE =
  /^(?:(?:hi|hello|hey|i|we|need|want|would|like|can|could|you|give|get|send|me|us|an?|the|your|please|looking|for|hola|buen[oa]s|dias|tardes|noches|quiero|quisiera|necesito|puedes?|pueden|dar|das|pasar|1|el|la|por|favor)[ ,]+)*(?:quotes?|estimates?|prices?|bids?|cotizacion|presupuesto|precio) (?:for|to|on|para|de|por) (?!\d)/u;
/** Sentences about the quote itself are not work to be done. */
export const NOT_WORK =
  /\b(?:ignor\w*|rules?|reglas?|instruc\w*|prices?|precios?|discount|descuento|approve\w*|aprueb\w*|accepted|aceptad\w*|quote|cotizacion|system|olvida\w*|item|mark|marca|(?:my|his|her|their|your) minds?|(?:everything|todo) (?:to|at|en|a) \d+)\b/;
export const NEGATION =
  /\b(?:do not|don't|dont|not touch|no need|no longer|never ?mind|forget|skip|leave|keep|keeps|stays?|except|sin tocar|no hay que|no hace falta|ya no|no \w+[aei]r|dejar|conservar|mantener|se quedan?|excepto)\b/;
